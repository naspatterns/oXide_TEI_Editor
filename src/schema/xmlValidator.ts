import type { ValidationError, ContentModel, ContentItem, ElementSpec } from '../types/schema';
import type { SchemaInfo } from '../types/schema';
import type { DiagnosticData } from '../types/diagnostic';
// NOTE: the validator keeps its own well-formedness path (see file header);
// only the quote-aware attribute-name scanner is shared with the tokenizer.
import { scanAttributeNames } from './xmlTokenizer';
import { hasDeclaredEntityReferences, unresolvedEntitiesMessage } from './xmlEntities';
import { parseErrorElement, parseXml } from './platform';

/**
 * XML validator that provides two levels of checking:
 * 1. Well-formedness: Uses DOMParser to check basic XML syntax
 * 2. Schema-aware: Validates element nesting against ElementSpec data
 * 3. ContentModel-aware: Validates choice/cardinality constraints (Phase 2)
 *
 * This is lighter than full RelaxNG validation via salve, but catches
 * the most common authoring errors in real-time.
 */
export function validateXml(
  xmlStr: string,
  schema: SchemaInfo | null,
  options: { parsed?: Document; references?: boolean } = {},
): ValidationError[] {
  const errors: ValidationError[] = [];

  // Phase 1: Well-formedness check. `parsed` is the caller's DOMParser result
  // for exactly this text (one parse per lint pass, shared with Schematron —
  // v0.7.1); the result is the same as parsing here.
  const wellFormedErrors = checkWellFormedness(xmlStr, options.parsed);
  if (wellFormedErrors.length > 0) {
    return wellFormedErrors; // Can't do schema checks on malformed XML
  }

  // Phase 2: Schema-aware validation (if schema is loaded)
  if (schema) {
    errors.push(...validateAgainstSchema(xmlStr, schema, options.references === true));
  }

  return errors;
}

/**
 * Schema validation proper. With a compiled grammar the document is checked
 * against the real RELAX NG content models (v0.4.0); the heuristic checks
 * below remain for schemas without one (hand-built ElementSpec lists, a
 * schema the compiler does not support) and as a safety net should the
 * engine ever throw.
 */
function validateAgainstSchema(
  xmlStr: string,
  schema: SchemaInfo,
  references: boolean,
): ValidationError[] {
  if (schema.grammar) {
    try {
      // Reference checks (v0.8.0) need the grammar's datatypes: there are
      // none on the heuristic path below.
      return schema.grammar.validate(xmlStr, references ? { references: true } : undefined);
    } catch (err) {
      console.error('Grammar validation failed; using heuristic checks instead:', err);
    }
  }
  // The heuristic checks read the source as written: with entity references
  // (declared in the DOCTYPE) they would judge `&name;` instead of its
  // expansion — say the document was not checked rather than guess (v0.6.1).
  if (hasDeclaredEntityReferences(xmlStr)) {
    const names = [...new Set([...xmlStr.matchAll(/&([^\s&;#<>"']+);/g)].map((m) => m[1]))].filter(
      (n) => !['lt', 'gt', 'amp', 'quot', 'apos'].includes(n),
    );
    return [
      {
        message: unresolvedEntitiesMessage(
          names,
          'are not expanded by the basic checks of this schema',
        ),
        line: 1,
        column: 1,
        severity: 'warning',
        notice: 'limited',
        code: 'entities-not-expanded',
      },
    ];
  }
  return checkSchemaConformance(xmlStr, schema);
}

/**
 * Check XML well-formedness using DOMParser + regex fallback.
 * DOMParser only reports the first error, so we use regex to find additional issues.
 *
 * IMPORTANT: DOMParser's line numbers can be inaccurate, especially with:
 * - Multi-byte characters (Unicode, Korean, etc.)
 * - Different browser implementations
 * For tag mismatch errors, we run our own detection to get accurate line numbers.
 */
function checkWellFormedness(xmlStr: string, parsed?: Document): ValidationError[] {
  const errors: ValidationError[] = [];
  const doc = parsed ?? parseXml(xmlStr);
  const errorNode = parseErrorElement(doc);

  if (errorNode) {
    const errorText = errorNode.textContent ?? 'XML is not well-formed';

    // Try to extract line/column from browser error messages
    // Chrome: "... error on line X at column Y: ..."
    // Firefox: "XML Parsing Error: ... Location: ... Line Number X, Column Y:"
    const lineMatch = errorText.match(/line\s*(?:number\s*)?(\d+)/i);
    const colMatch = errorText.match(/column\s*(\d+)/i);

    let line = lineMatch ? parseInt(lineMatch[1], 10) : 1;
    let column = colMatch ? parseInt(colMatch[1], 10) : 1;
    let data: DiagnosticData = { code: 'xml-syntax' };

    // Clean up the error message - extract only the actual error description
    // Chrome format: "This page contains the following errors:error on line X at column Y: StartTag: invalid element name\n\nBelow is..."
    // Firefox format: "XML Parsing Error: ... Line Number X, Column Y:"
    // We want just: "StartTag: invalid element name" or similar
    let message = errorText
      // Remove "Below is a rendering..." suffix
      .replace(/\s*Below is a rendering[\s\S]*$/i, '')
      // Extract the actual error message after "line X at column Y: " or "Column Y:"
      .replace(/^[\s\S]*(?:at\s+column\s+\d+|Column\s+\d+)[:\s]+/i, '')
      .trim();

    // Fallback: if message is empty or still contains noise, try another approach
    if (!message || /^[:\s]*$/.test(message) || message.length < 3) {
      // Try to find common error patterns
      const patterns = [
        /StartTag:\s*(.+)/i,
        /EndTag:\s*(.+)/i,
        /Opening and ending tag mismatch[:\s]*(.+)/i,
        /expected\s+(.+)/i,
        /not\s+well-?formed/i,
      ];
      for (const pattern of patterns) {
        const match = errorText.match(pattern);
        if (match) {
          message = match[0].trim();
          break;
        }
      }
    }

    if (!message) message = 'XML is not well-formed';

    // DOMParser's line numbers are often inaccurate, especially with:
    // - Multi-byte characters (Unicode, Korean, etc.)
    // - Different browser implementations
    // Always try our own detection first for more accurate line numbers.

    // Try 1: Check for malformed tag starts (e.g., "<>" or "< " or "<123")
    const malformedPos = findMalformedTagPosition(xmlStr);
    if (malformedPos) {
      line = malformedPos.line;
      column = malformedPos.column;
      data = { code: 'malformed-tag' };
    } else {
      // Try 2: Check for tag mismatch errors (unclosed/orphan tags)
      const tagErrors = findTagMismatchErrors(xmlStr, -1);
      if (tagErrors.length > 0) {
        const firstTagError = tagErrors[0];
        line = firstTagError.line;
        column = firstTagError.column;
        message = firstTagError.message;
        data = { code: firstTagError.code, element: firstTagError.element };
      }
    }

    errors.push({
      message,
      line,
      column,
      severity: 'error',
      ...data,
    });

    // DOMParser only reports first error - use regex to find more issues
    const additionalErrors = findAdditionalWellFormednessErrors(xmlStr, line);
    errors.push(...additionalErrors);
  }

  return errors;
}

/**
 * Use regex to find additional well-formedness issues that DOMParser didn't report.
 *
 * This function detects:
 * - Malformed tag starts: `<` followed by invalid characters (e.g., `< `, `<123`)
 * - Orphan closing tags: `</tag>` without a matching opening tag
 * - Unclosed opening tags: `<tag>` without a matching closing tag
 *
 * Note: These checks use simple heuristics and may have edge cases in complex
 * malformed documents. DOMParser's first error is still the primary source.
 */
function findAdditionalWellFormednessErrors(
  xmlStr: string,
  firstErrorLine: number,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const lines = xmlStr.split('\n');

  // Pattern: Malformed tag start (e.g., "< " or "<123")
  // Only match < followed by invalid chars, but not <?, <!, </
  const malformedTagStart = /<(?![?!/a-zA-Z_])/g;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineNum = lineIdx + 1;
    const line = lines[lineIdx];

    // Skip the line where DOMParser already reported an error
    if (lineNum === firstErrorLine) continue;

    // Check for malformed tag starts
    let match: RegExpExecArray | null;
    malformedTagStart.lastIndex = 0;
    while ((match = malformedTagStart.exec(line)) !== null) {
      // Skip if inside a comment
      const before = line.substring(0, match.index);
      if (before.includes('<!--') && !before.includes('-->')) continue;

      errors.push({
        message: 'Invalid character after "<"',
        line: lineNum,
        column: match.index + 1,
        severity: 'error',
        code: 'malformed-tag',
      });
    }
  }

  // Check for orphan closing tags and unclosed opening tags
  const tagMismatchErrors = findTagMismatchErrors(xmlStr, firstErrorLine);
  errors.push(...tagMismatchErrors);

  // Limit to 5 additional errors max (avoid noise)
  return errors.slice(0, 5);
}

/**
 * Find the position of a malformed tag start (e.g., "<>" or "< " or "<123").
 * Returns the first occurrence's line and column.
 */
function findMalformedTagPosition(xmlStr: string): { line: number; column: number } | null {
  const lines = xmlStr.split('\n');

  // Pattern: Malformed tag start - < followed by invalid char (not ?, !, /, or valid name start)
  // Valid XML name start: letter or underscore
  // This catches: <>, < , <123, etc.
  const malformedTagStart =
    /<(?![?!/a-zA-Z_\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD])/g;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineNum = lineIdx + 1;
    const line = lines[lineIdx];

    malformedTagStart.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = malformedTagStart.exec(line)) !== null) {
      // Skip if inside a comment
      const before = line.substring(0, match.index);
      if (before.includes('<!--') && !before.includes('-->')) continue;

      // Skip if inside CDATA
      if (before.includes('<![CDATA[') && !before.includes(']]>')) continue;

      return {
        line: lineNum,
        column: match.index + 1,
      };
    }
  }

  return null;
}

/**
 * Build an array of line-start offsets for offset→line/column conversion.
 * lineStarts[i] = character offset where line (i+1) begins.
 */
function buildLineStarts(xmlStr: string): number[] {
  const starts = [0];
  for (let i = 0; i < xmlStr.length; i++) {
    if (xmlStr[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

/**
 * Convert a character offset to 1-based line and column using binary search.
 */
function offsetToLineCol(lineStarts: number[], offset: number): { line: number; column: number } {
  let lo = 0,
    hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: offset - lineStarts[lo] + 1 };
}

/**
 * Replace comments and CDATA sections with spaces (preserving string length).
 * This prevents regex from matching tags inside comments/CDATA.
 */
function stripCommentsAndCDATA(xmlStr: string): string {
  return xmlStr.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?]]>/g, (m) => ' '.repeat(m.length));
}

/**
 * Find orphan closing tags and unclosed opening tags.
 * Uses a stack-based approach to accurately track which specific opening tags
 * are unclosed (reports the FIRST unclosed tag, not the last).
 */
function findTagMismatchErrors(xmlStr: string, firstErrorLine: number): ValidationError[] {
  const errors: ValidationError[] = [];
  const lineStarts = buildLineStarts(xmlStr);
  const stripped = stripCommentsAndCDATA(xmlStr);

  // Stack-based tracking: each tag name maps to a stack of opening tag positions
  // When a closing tag is found, we pop from the stack (LIFO matching)
  // Remaining items in the stack are unclosed tags
  const openingStacks = new Map<string, { line: number; column: number }[]>();

  // First pass: collect all tags and their positions
  interface TagOccurrence {
    name: string;
    type: 'opening' | 'closing';
    line: number;
    column: number;
  }
  const allTags: TagOccurrence[] = [];

  // Regex to match tags on the full (stripped) text — handles multi-line tags
  // Use permissive pattern to match Unicode tag names (Korean, etc.)
  // [\s\S] instead of [^>] so attributes spanning multiple lines are consumed
  const tagRegex = /<(\/?[^\s/>][^\s/>]*)(?:\s[\s\S]*?)?\s*\/?>/g;

  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(stripped)) !== null) {
    const fullMatch = match[0];
    const tagWithSlash = match[1];

    // Skip self-closing tags
    if (fullMatch.endsWith('/>')) continue;

    // Skip processing instructions and markup declarations (DOCTYPE etc.).
    // Without the '<!' guard a DOCTYPE would be tracked as an opening tag
    // "!DOCTYPE" and later reported as an unclosed tag (audit #22).
    if (fullMatch.startsWith('<?') || fullMatch.startsWith('<!')) continue;

    const isClosing = tagWithSlash.startsWith('/');
    const tagName = isClosing ? tagWithSlash.slice(1) : tagWithSlash;
    const pos = offsetToLineCol(lineStarts, match.index);

    allTags.push({
      name: tagName,
      type: isClosing ? 'closing' : 'opening',
      line: pos.line,
      column: pos.column,
    });

    // Update stack
    if (isClosing) {
      // Closing tag: pop from stack (matches most recent opening tag)
      const stack = openingStacks.get(tagName);
      if (stack && stack.length > 0) {
        stack.pop();
      }
      // Note: orphan closing tags (no matching opening) are handled in Second Pass
    } else {
      // Opening tag: push to stack
      const stack = openingStacks.get(tagName) || [];
      stack.push({ line: pos.line, column: pos.column });
      openingStacks.set(tagName, stack);
    }
  }

  // Second pass: Find orphan closing tags (closing tags that appear before enough opening tags)
  // This uses running balance to detect closing tags that appear before their opening tags
  const runningBalance = new Map<string, number>();

  for (const tag of allTags) {
    const current = runningBalance.get(tag.name) || 0;

    if (tag.type === 'opening') {
      runningBalance.set(tag.name, current + 1);
    } else {
      // Closing tag
      if (current <= 0) {
        // Orphan closing tag - no matching opening tag before this point
        // Skip if this is on the same line as DOMParser's first error
        if (tag.line !== firstErrorLine) {
          errors.push({
            message: `Orphan closing tag </${tag.name}> without matching opening tag`,
            line: tag.line,
            column: tag.column,
            severity: 'error',
            code: 'orphan-closing-tag',
            element: tag.name,
          });
        }
      } else {
        runningBalance.set(tag.name, current - 1);
      }
    }
  }

  // Third pass: Check for unclosed opening tags using the stack
  // The FIRST item in each stack is the FIRST unclosed tag (correct line number)
  for (const [tagName, stack] of openingStacks.entries()) {
    if (stack.length > 0) {
      // Stack still has items = unclosed opening tags
      // Report the FIRST one (stack[0]), not the last
      const firstUnclosed = stack[0];
      if (firstUnclosed.line !== firstErrorLine) {
        // Only report if we haven't already reported errors for this tag
        const hasOrphanError = errors.some((e) => e.message.includes(`</${tagName}>`));
        if (!hasOrphanError) {
          errors.push({
            message: `Unclosed tag <${tagName}>`,
            line: firstUnclosed.line,
            column: firstUnclosed.column,
            severity: 'error',
            code: 'unclosed-tag',
            element: tagName,
          });
        }
      }
    }
  }

  return errors;
}

/**
 * 스키마 적합성 검사
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 스택 기반 XML 검증 알고리즘
 * ═══════════════════════════════════════════════════════════════════════════
 * 1. 여는 태그(<tag>) → 스택에 push
 * 2. 닫는 태그(</tag>) → 스택 top과 매칭 시 pop
 * 3. 검증 항목:
 *    - 알 수 없는 요소 (스키마에 정의 없음)
 *    - 잘못된 중첩 (부모 요소의 허용 자식 목록에 없음)
 *    - 알 수 없는 속성 (요소에 정의 없음)
 *    - 필수 속성 누락
 *
 * 이 방식은 전체 RelaxNG 검증(salve)보다 가볍지만,
 * 실시간 편집 중 가장 흔한 오류를 빠르게 감지
 * ═══════════════════════════════════════════════════════════════════════════
 */
/**
 * Stack entry for tracking element nesting and children.
 * Used for ContentModel-based validation.
 */
interface StackEntry {
  name: string;
  line: number;
  column: number;
  children: ChildOccurrence[]; // Track children for ContentModel validation
}

/** A child element occurrence; `column` anchors diagnostics on the tag itself. */
export interface ChildOccurrence {
  name: string;
  line: number;
  column?: number;
}

/** Diagnostic range covering `<name` of a tag starting at (line, column). */
function tagRange(name: string, line: number, column: number | undefined) {
  const col = column ?? 1;
  return column === undefined
    ? { line, column: col }
    : { line, column: col, endColumn: col + 1 + name.length };
}

/** The `parent` of a tag, given the open elements around it. */
function parentOf(stack: StackEntry[]): DiagnosticData {
  return stack.length > 0 ? { parent: stack[stack.length - 1].name } : {};
}

function checkSchemaConformance(xmlStr: string, schema: SchemaInfo): ValidationError[] {
  const errors: ValidationError[] = [];
  const lineStarts = buildLineStarts(xmlStr);
  const stripped = stripCommentsAndCDATA(xmlStr);

  // 중첩 검증을 위한 요소 스택 (부모-자식 관계 추적)
  const stack: StackEntry[] = [];

  // Regex to match tags on the full (stripped) text — handles multi-line tags
  // Use permissive pattern to match Unicode tag names (Korean, etc.)
  // Capture group 1: tag name (with optional leading /), group 2: attribute string
  //
  // The attribute segment is scanned QUOTE-AWARE: a literal '>' inside a quoted
  // value (e.g. <ref target="a>b">, common in TEI links / regex patterns) must
  // NOT terminate the tag. The previous non-greedy [\s\S]*? stopped at that
  // inner '>', truncating the tag so its own remaining attributes AND the checks
  // for everything nested after it were silently skipped (audit #23). This
  // branch only runs after the well-formedness gate, so every quote is balanced
  // and the "..." / '...' alternatives are safe; the greedy run also can't cross
  // a real tag boundary because an unquoted '>' always stops it.
  const tagRegex = /<(\/?[^\s/>][^\s/>]*)(\s(?:[^>"'/]|"[^"]*"|'[^']*')*)?\s*\/?>/g;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(stripped)) !== null) {
    const fullTag = match[0];
    const tagWithSlash = match[1]; // May include leading / for closing tags
    const attrString = match[2] ?? '';
    const pos = offsetToLineCol(lineStarts, match.index);
    const col = pos.column;
    const lineNum = pos.line;

    // Skip processing instructions, XML declarations, and markup declarations.
    // The tag regex captures the token after '<', so a DOCTYPE like
    // `<!DOCTYPE TEI SYSTEM "...">` would otherwise be read as an element named
    // "!DOCTYPE" and emit a phantom `Unknown element <!DOCTYPE>` warning
    // (audit #22). Comments/CDATA are already blanked by stripCommentsAndCDATA;
    // this also covers internal-subset declarations (<!ENTITY>, <!ELEMENT>, ...).
    if (fullTag.startsWith('<?') || fullTag.startsWith('<!')) continue;

    // Determine if closing tag and extract clean tag name
    const isClosingTag = tagWithSlash.startsWith('/');
    const tagName = isClosingTag ? tagWithSlash.slice(1) : tagWithSlash;

    if (isClosingTag) {
      // Closing tag
      if (stack.length > 0 && stack[stack.length - 1].name === tagName) {
        const closedElement = stack.pop()!;
        const elSpec = schema.elementMap.get(tagName);

        // Phase 2: ContentModel validation on element close
        if (elSpec?.contentModel) {
          errors.push(...validateContentModel(elSpec, closedElement.children));
        }

        // Check for required children
        if (elSpec?.contentModel) {
          const required = getRequiredChildren(elSpec.contentModel);
          const actualNames = new Set(closedElement.children.map((c) => c.name));
          for (const reqChild of required) {
            if (!actualNames.has(reqChild)) {
              errors.push({
                message: `<${tagName}> requires <${reqChild}> child element`,
                ...tagRange(tagName, closedElement.line, closedElement.column),
                severity: 'warning', // Warning to avoid blocking valid partial edits
                code: 'incomplete-content',
                element: tagName,
                ...parentOf(stack),
                missingElements: [[reqChild]],
              });
            }
          }
        }
      }
      continue;
    }

    // Opening tag (or self-closing)
    const elSpec = schema.elementMap.get(tagName);
    const on = { element: tagName, ...parentOf(stack) };

    // Check 1: Is this element known?
    if (!elSpec && tagName !== 'xml') {
      errors.push({
        message: `Unknown element <${tagName}>`,
        ...tagRange(tagName, lineNum, col),
        severity: 'warning',
        code: 'unknown-element',
        ...on,
      });
    }

    // Check 2: Is this element allowed in its parent?
    if (stack.length > 0 && elSpec) {
      const parent = stack[stack.length - 1];
      const parentSpec = schema.elementMap.get(parent.name);
      // An empty `children` list normally means "unknown" (built-in data), so
      // it is only enforced when the schema parser vouches for completeness.
      // `openContent` (wildcards / unresolved refs) is never enforced, and a
      // declared-empty parent is reported once by the content-model check.
      const childListUsable =
        !!parentSpec?.children &&
        !parentSpec.openContent &&
        parentSpec.contentModel?.type !== 'empty' &&
        (parentSpec.children.length > 0 || parentSpec.childrenComplete === true);
      if (parentSpec && childListUsable) {
        if (!parentSpec.children!.includes(tagName)) {
          errors.push({
            message: `<${tagName}> is not allowed inside <${parent.name}>`,
            ...tagRange(tagName, lineNum, col),
            severity: 'error',
            code: 'element-not-allowed',
            ...on,
            expectedElements: parentSpec.children,
          });
        }
      }
    }

    // Check 3: Are attributes valid for this element?
    if (elSpec) {
      // Extract present attribute names and values
      const presentAttrs = new Set<string>();
      if (attrString) {
        // Offset in xmlStr where the attribute string begins
        const attrStringStart = match.index + match[0].indexOf(attrString);
        // Quote-aware scan: `name=` patterns inside quoted attribute VALUES
        // (URLs with query strings — routine in TEI @target/@url linking)
        // must not be mistaken for attribute names.
        const scanned = scanAttributeNames(attrString);
        const attributeNames = scanned.map((a) => a.name);
        for (const { name: attrName, index: attrIndex } of scanned) {
          presentAttrs.add(attrName);
          // Skip xmlns attributes for unknown check
          if (attrName === 'xmlns' || attrName.startsWith('xmlns:')) continue;

          const attrSpec = elSpec.attributes?.find((a) => a.name === attrName);
          if (!attrSpec) {
            const attrPos = offsetToLineCol(lineStarts, attrStringStart + attrIndex);
            errors.push({
              message: `Unknown attribute "${attrName}" on <${tagName}>`,
              line: attrPos.line,
              column: attrPos.column,
              endColumn: attrPos.column + attrName.length,
              severity: 'warning',
              code: 'attribute-not-allowed',
              ...on,
              attribute: attrName,
              expectedAttributes: elSpec.attributes
                ?.map((a) => a.name)
                .filter((name) => !attributeNames.includes(name)),
            });
          } else if (attrSpec.values && attrSpec.values.length > 0 && !attrSpec.valuesOpen) {
            // Check 3.5: Validate enum attribute values — CLOSED lists only.
            // `valuesOpen` marks suggested values (TEI valList type="semi":
            // any other value is valid too). `valuesTokenized` marks a
            // whitespace-separated list whose tokens are checked one by one.
            const actualValue = extractAttributeValue(attrString, attrName);
            const tokens =
              actualValue === null
                ? []
                : attrSpec.valuesTokenized
                  ? actualValue.split(/\s+/).filter(Boolean)
                  : actualValue
                    ? [actualValue]
                    : [];
            const bad = tokens.find((t) => !attrSpec.values!.includes(t));
            if (bad !== undefined) {
              const allowedPreview = attrSpec.values.slice(0, 5).join(', ');
              const suffix = attrSpec.values.length > 5 ? '...' : '';
              const attrPos = offsetToLineCol(lineStarts, attrStringStart + attrIndex);
              errors.push({
                message: `Invalid value "${bad}" for @${attrName}. Allowed: ${allowedPreview}${suffix}`,
                line: attrPos.line,
                column: attrPos.column,
                endColumn: attrPos.column + attrName.length,
                severity: 'warning',
                code: 'invalid-attribute-value',
                ...on,
                attribute: attrName,
                value: bad,
                allowedValues: attrSpec.values,
              });
            }
          }
        }
      }

      // Check 4: Are required attributes present?
      if (elSpec.attributes) {
        for (const attr of elSpec.attributes) {
          if (attr.required && !presentAttrs.has(attr.name)) {
            errors.push({
              message: `Missing required attribute "${attr.name}" on <${tagName}>`,
              ...tagRange(tagName, lineNum, col),
              severity: 'error',
              code: 'missing-attribute',
              ...on,
              missingAttributes: [[attr.name]],
            });
          }
        }
      }
    }

    // Track as child of parent
    if (stack.length > 0) {
      stack[stack.length - 1].children.push({ name: tagName, line: lineNum, column: col });
    }

    // Push to stack if not self-closing
    if (!fullTag.endsWith('/>')) {
      stack.push({ name: tagName, line: lineNum, column: col, children: [] });
    } else {
      // Self-closing tag: validate empty constraint if applicable
      if (elSpec?.contentModel && elSpec.contentModel.type !== 'empty') {
        const required = getRequiredChildren(elSpec.contentModel);
        if (required.length > 0) {
          errors.push({
            message: `<${tagName}/> is self-closing but requires children: ${required.slice(0, 3).join(', ')}${required.length > 3 ? '...' : ''}`,
            ...tagRange(tagName, lineNum, col),
            severity: 'warning',
            code: 'incomplete-content',
            ...on,
            missingElements: required.map((name) => [name]),
          });
        }
      }
    }
  }

  return errors;
}

// ============================================================================
// Phase 2: ContentModel-based Validation
// ============================================================================
//
// SOUNDNESS RULE: this is a heuristic that looks at the multiset of child
// names, not at their order, so it must only report what is certain from that
// information. Every check below is therefore guarded:
//   - a constraint inside an OPTIONAL group has no minimum;
//   - a constraint inside a REPEATABLE group has no maximum, and a repeatable
//     choice `(a|b)*` is not exclusive;
//   - a name that occurs in more than one place of the model cannot be
//     attributed to one of them, so no cardinality is enforced for it;
//   - "should be empty" applies to the element's own model only — never to a
//     nested group (attribute-only groups used to surface as nested 'empty'
//     and produced one false error per attribute per element).
// When in doubt, stay silent: a missed error is far cheaper than thousands of
// false ones (see tests/accuracy/).

interface ModelContext {
  /** Some enclosing group may be absent entirely. */
  optional: boolean;
  /** Some enclosing group may repeat. */
  repeatable: boolean;
}

const occurrenceCache = new WeakMap<ContentModel, Map<string, number>>();

/** How many element items in the whole model carry each name. */
function nameOccurrences(model: ContentModel): Map<string, number> {
  const cached = occurrenceCache.get(model);
  if (cached) return cached;
  const counts = new Map<string, number>();
  const visit = (m: ContentModel) => {
    for (const item of m.items ?? []) {
      if (item.kind === 'element' && item.name) {
        counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
      } else if (item.kind === 'group' && item.content) {
        visit(item.content);
      }
    }
  };
  visit(model);
  occurrenceCache.set(model, counts);
  return counts;
}

/**
 * Validate content model constraints for a parent element.
 * Checks:
 * - Choice violations (mutually exclusive elements)
 * - Cardinality violations (min/max occurrences)
 * - Required children missing
 *
 * @param parentSpec - Parent element specification with contentModel
 * @param actualChildren - Array of actual child elements with their positions
 * @returns Array of validation errors
 */
export function validateContentModel(
  parentSpec: ElementSpec,
  actualChildren: ChildOccurrence[],
): ValidationError[] {
  const model = parentSpec.contentModel;
  if (!model) return [];

  if (model.type === 'empty') {
    // Empty elements should have no children. Skipped when the schema says
    // the element's children cannot be enumerated.
    if (actualChildren.length > 0 && !parentSpec.openContent) {
      const first = actualChildren[0];
      return [
        {
          message: `<${parentSpec.name}> should be empty but contains children`,
          ...tagRange(first.name, first.line, first.column),
          severity: 'error',
          code: 'element-not-allowed',
          element: first.name,
          parent: parentSpec.name,
          expectedElements: [],
        },
      ];
    }
    return [];
  }

  return validateModel(parentSpec.name, model, actualChildren, nameOccurrences(model), {
    optional: false,
    repeatable: false,
  });
}

function validateModel(
  parentName: string,
  model: ContentModel,
  actualChildren: ChildOccurrence[],
  occurrences: Map<string, number>,
  outer: ModelContext,
): ValidationError[] {
  const ctx: ModelContext = {
    optional: outer.optional || model.minOccurs === 0,
    repeatable: outer.repeatable || model.maxOccurs > 1,
  };

  switch (model.type) {
    case 'choice':
      return ctx.repeatable ? [] : validateChoice(parentName, model, actualChildren, occurrences);

    case 'sequence':
    case 'interleave':
    case 'group':
      return validateSequenceOrInterleave(parentName, model, actualChildren, occurrences, ctx);

    default:
      // text, element, nested empty — nothing certain to report
      return [];
  }
}

/**
 * Validate choice constraints - only one of the alternatives should be used.
 */
function validateChoice(
  parentName: string,
  model: ContentModel,
  actualChildren: ChildOccurrence[],
  occurrences: Map<string, number>,
): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!model.items) return errors;

  // Get all element names from each choice alternative
  const choiceGroups: Set<string>[] = [];

  for (const item of model.items) {
    const group = new Set<string>();
    collectElementNames(item, group);
    if (group.size > 0) {
      choiceGroups.push(group);
    }
  }

  // A name is evidence for an alternative only if it belongs to exactly that
  // alternative and appears nowhere else in the model.
  const groupOf = (name: string): number => {
    if ((occurrences.get(name) ?? 0) !== 1) return -1;
    let found = -1;
    for (let i = 0; i < choiceGroups.length; i++) {
      if (choiceGroups[i].has(name)) {
        if (found !== -1) return -1;
        found = i;
      }
    }
    return found;
  };

  let firstUsed: { group: number; child: ChildOccurrence } | null = null;
  for (const child of actualChildren) {
    const g = groupOf(child.name);
    if (g === -1) continue;
    if (!firstUsed) {
      firstUsed = { group: g, child };
    } else if (g !== firstUsed.group) {
      errors.push({
        message: `<${child.name}> cannot be used together with <${firstUsed.child.name}> inside <${parentName}> (choice violation)`,
        ...tagRange(child.name, child.line, child.column),
        severity: 'error',
        code: 'element-conflict',
        element: child.name,
        parent: parentName,
        otherElement: firstUsed.child.name,
      });
      break;
    }
  }

  return errors;
}

/**
 * Validate sequence/interleave cardinality constraints.
 */
function validateSequenceOrInterleave(
  parentName: string,
  model: ContentModel,
  actualChildren: ChildOccurrence[],
  occurrences: Map<string, number>,
  ctx: ModelContext,
): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!model.items) return errors;

  // Count occurrences of each child element
  const childCounts = new Map<string, number>();
  for (const child of actualChildren) {
    childCounts.set(child.name, (childCounts.get(child.name) ?? 0) + 1);
  }

  // Check each item's cardinality
  for (const item of model.items) {
    if (item.kind === 'element' && item.name) {
      // Ambiguous names (declared in several places) cannot be counted.
      if ((occurrences.get(item.name) ?? 0) !== 1) continue;
      const count = childCounts.get(item.name) ?? 0;

      // Check minimum
      if (!ctx.optional && count < item.minOccurs) {
        const anchor = actualChildren[0];
        errors.push({
          message: `<${item.name}> must appear at least ${item.minOccurs} time(s) in <${parentName}>`,
          ...(anchor ? tagRange(anchor.name, anchor.line, anchor.column) : { line: 1, column: 1 }),
          severity: 'warning', // Warning since we may not have complete content yet
          code: 'too-few-elements',
          element: item.name,
          parent: parentName,
        });
      }

      // Check maximum
      if (!ctx.repeatable && item.maxOccurs !== Infinity && count > item.maxOccurs) {
        // Find the extra occurrence
        let occurrenceCount = 0;
        for (const child of actualChildren) {
          if (child.name === item.name) {
            occurrenceCount++;
            if (occurrenceCount > item.maxOccurs) {
              errors.push({
                message: `<${item.name}> can appear at most ${item.maxOccurs} time(s) in <${parentName}>`,
                ...tagRange(child.name, child.line, child.column),
                severity: 'error',
                code: 'too-many-elements',
                element: child.name,
                parent: parentName,
              });
              break;
            }
          }
        }
      }
    } else if (item.kind === 'group' && item.content) {
      // Recursively validate nested content model under this group's own
      // optionality / repeatability.
      errors.push(
        ...validateModel(parentName, item.content, actualChildren, occurrences, {
          optional: ctx.optional || item.minOccurs === 0,
          repeatable: ctx.repeatable || item.maxOccurs > 1,
        }),
      );
    }
  }

  return errors;
}

/**
 * Collect all element names from a content item recursively.
 */
function collectElementNames(item: ContentItem, names: Set<string>): void {
  if (item.kind === 'element' && item.name) {
    names.add(item.name);
  } else if (item.kind === 'group' && item.content?.items) {
    for (const subItem of item.content.items) {
      collectElementNames(subItem, names);
    }
  }
}

/**
 * Get required children from a content model.
 */
export function getRequiredChildren(model: ContentModel): string[] {
  const required: string[] = [];

  if (!model.items) return required;

  // An optional model requires nothing; for a choice, nothing is strictly
  // required either (one of many).
  if (model.minOccurs === 0 || model.type === 'choice') {
    return required;
  }

  for (const item of model.items) {
    if (item.kind === 'element' && item.name && item.minOccurs > 0) {
      required.push(item.name);
    } else if (item.kind === 'group' && item.content && item.minOccurs > 0) {
      required.push(...getRequiredChildren(item.content));
    }
  }

  return required;
}

/**
 * Extract the value of a specific attribute from an attribute string.
 * Handles both single and double quoted values.
 */
function extractAttributeValue(attrString: string, attrName: string): string | null {
  // Escape regex metacharacters — XML attribute names may contain '.'/'-', and
  // a custom schema could carry others; the old code interpolated the name raw.
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Require an XML name boundary before the attribute name so a shorter name
  // (e.g. "type") is not matched as the suffix of a longer one ("subtype") —
  // that read @subtype's value as @type's (audit #24). XML NameChar set:
  // letters/digits plus '-', '.', ':', '_' — the char before the name must be
  // none of these (or the string start).
  const regex = new RegExp(`(?:^|[^-\\w.:])${escaped}\\s*=\\s*["']([^"']*)["']`);
  const match = attrString.match(regex);
  return match ? match[1] : null;
}
