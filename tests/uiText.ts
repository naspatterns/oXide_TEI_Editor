/**
 * Finds user-visible English written directly in src/ (v0.10.1). Used by
 * tests/i18n.test.tsx as the guard against new hard-coded UI text: every
 * user-visible string goes through the message table (src/i18n/).
 *
 * What counts as user-visible here:
 * - JSX text (`<b>Save</b>`);
 * - string literals given to the JSX props in UI_PROPS (`title="Save"`,
 *   `aria-label={'Save'}`, a template literal or a `cond ? 'a' : 'b'`);
 * - string literals assigned to the object properties in UI_KEYS
 *   (`label: 'Save'`) — command, menu and shortcut tables;
 * - the first argument of a toast call (`toast.error('…')`, `showToast('…')`)
 *   and of `alert`/`confirm`/`setError`/`setStatus`.
 *
 * A string "contains English" when it has a run of two or more ASCII
 * letters outside the ALLOWED words (technical names that are the same in
 * every language). The scan uses the TypeScript parser, so comments and
 * code (class names, keys, test ids) are never mistaken for text.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export const UI_PROPS = new Set([
  'title',
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-valuetext',
  'placeholder',
  'label',
  'alt',
  'description',
  'confirmLabel',
  'cancelLabel',
  'dismissLabel',
  'message',
  'heading',
  'emptyText',
]);

export const UI_KEYS = new Set([
  'label',
  'title',
  'description',
  'placeholder',
  'ariaLabel',
  'tooltip',
  'confirmLabel',
  'cancelLabel',
  'actionLabel',
  'heading',
  'hint',
]);

const UI_CALLS = new Set(['alert', 'confirm', 'showToast', 'setError', 'setStatus']);
const TOAST_METHODS = new Set(['success', 'error', 'info', 'warning', 'warn']);

/**
 * Words that are the same in every language of the UI: technical names,
 * file formats and key names. Matching is case-sensitive.
 */
export const ALLOWED_WORDS = new Set([
  'TEI',
  'XML',
  'RELAX',
  'NG',
  'RNG',
  'Schematron',
  'XPath',
  'ODD',
  'DTD',
  'XSD',
  'URL',
  'ID',
  'oXide',
  'Ctrl',
  'Alt',
  'Shift',
  'Cmd',
  'Enter',
  'Esc',
  'Tab',
  'Del',
  'F8',
  'OK',
  'AI',
  'Lite',
  'All',
  'P5',
  'xml',
  'rng',
  'sch',
  'tei',
  'id',
  'xmllint',
  'UTF',
]);

export interface UiTextHit {
  file: string;
  line: number;
  text: string;
}

export function hasEnglish(text: string): boolean {
  for (const m of text.matchAll(/[A-Za-z][A-Za-z']*[A-Za-z]/g)) {
    if (!ALLOWED_WORDS.has(m[0])) return true;
  }
  return false;
}

function literalTexts(node: ts.Node): string[] {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node))
    return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)];
  if (ts.isParenthesizedExpression(node)) return literalTexts(node.expression);
  if (ts.isConditionalExpression(node))
    return [...literalTexts(node.whenTrue), ...literalTexts(node.whenFalse)];
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return [...literalTexts(node.left), ...literalTexts(node.right)];
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
  )
    return literalTexts(node.right);
  if (ts.isJsxExpression(node) && node.expression) return literalTexts(node.expression);
  return [];
}

function nameOf(name: ts.Node): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  if (ts.isJsxNamespacedName?.(name)) return `${name.namespace.text}:${name.name.text}`;
  return undefined;
}

export function scanSource(file: string, source: string): UiTextHit[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const hits: UiTextHit[] = [];
  const hit = (node: ts.Node, text: string) => {
    if (!hasEnglish(text)) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    hits.push({ file, line: line + 1, text: text.trim().replace(/\s+/g, ' ') });
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      hit(node, node.text);
    } else if (ts.isJsxAttribute(node)) {
      const name = nameOf(node.name);
      if (name && UI_PROPS.has(name) && node.initializer)
        for (const text of literalTexts(node.initializer)) hit(node, text);
    } else if (ts.isPropertyAssignment(node)) {
      const name = nameOf(node.name);
      if (name && UI_KEYS.has(name))
        for (const text of literalTexts(node.initializer)) hit(node, text);
    } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : undefined;
      const isToast =
        ts.isPropertyAccessExpression(callee) &&
        TOAST_METHODS.has(callee.name.text) &&
        /toast/i.test(callee.expression.getText(sf));
      if ((name && UI_CALLS.has(name)) || isToast)
        for (const text of literalTexts(node.arguments[0])) hit(node, text);
    } else if (ts.isJsxExpression(node) && node.parent && ts.isJsxElement(node.parent)) {
      // {'text'} or {cond ? 'a' : 'b'} as a child
      if (node.expression) for (const text of literalTexts(node.expression)) hit(node, text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

/** Every hit under `root` (a src/ directory), paths relative to it. */
export function scanTree(root: string, skip: (relative: string) => boolean): UiTextHit[] {
  const hits: UiTextHit[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      const rel = path.relative(root, p).split(path.sep).join('/');
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name) && !skip(rel))
        hits.push(...scanSource(rel, fs.readFileSync(p, 'utf8')));
    }
  };
  walk(root);
  return hits;
}
