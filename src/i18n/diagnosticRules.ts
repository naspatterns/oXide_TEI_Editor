/**
 * Validator messages in another language (v0.10.1): the rules, free of React
 * and of the UI's message table (v0.12.0). The editor uses them through
 * diagnosticText.ts, the browser library through diagnosticDisplay.ts.
 *
 * The engine, the library, the CLI and the embedding protocol produce
 * English with stable text (tests, the fuzz harness, SARIF and the protocol
 * depend on it), and diagnostic grouping keys on that English. The UI shows
 * each message through `localizeDiagnostic` at display time: a rule
 * recognises one of the validator's message forms, takes its parameters,
 * and formats them with the message table (../i18n/en/diagnostics.ts).
 *
 * Safety: a rule only applies when formatting its parameters in ENGLISH
 * gives back exactly the message it was given — so a message is either
 * translated faithfully or shown as it is, never mangled. Messages no rule
 * knows (the browser's own XML parser errors, Schematron rule text written
 * by the rule's author) are shown unchanged; tests/diagnosticText.test.ts
 * checks that every message the validator produces on the test corpus is
 * known.
 */
import type { diagnosticsEn } from './en/diagnostics';

type Table = typeof diagnosticsEn;
type Params<K extends keyof Table> = Table[K] extends (...args: infer A) => string ? A : [];
/** A lookup in one language's table of diagnostic messages. */
export type Say = <K extends keyof Table>(key: K, ...params: Params<K>) => string;

type Render = (say: Say, m: RegExpExecArray) => string;

/** A list of element names as the engine writes it (`<a>, any element, … (3 more)`). */
function list(say: Say, text: string): string {
  const more = /^(.*), … \((\d+) more\)$/.exec(text);
  const items = (more ? more[1] : text)
    .split(', ')
    .map((item) => (item === 'any element' ? say('diag.anyElement') : item))
    .join(', ');
  return more ? `${items}, ${say('diag.more', Number(more[2]))}` : items;
}

/** `; expected …` appended to "not allowed here" messages. */
function expected(say: Say, hint: string | undefined): string {
  return hint === undefined ? '' : say('diag.expected', list(say, hint));
}

const N = '([^<>]+)'; // an element or attribute name as the validator writes it

const RULES: [RegExp, Render][] = [
  // RELAX NG engine
  [
    new RegExp(`^"(.*)" is not a valid value for <${N}>$`, 's'),
    (say, m) => say('diag.badTextValue', m[1], m[2]),
  ],
  [new RegExp(`^Text is not allowed in <${N}>$`), (say, m) => say('diag.textNotAllowed', m[1])],
  [
    new RegExp(`^<${N}> is incomplete: required content is missing$`),
    (say, m) => say('diag.incomplete', m[1]),
  ],
  [
    new RegExp(`^<${N}> is incomplete: missing (.+)$`),
    (say, m) => say('diag.incompleteMissing', m[1], list(say, m[2])),
  ],
  [new RegExp(`^Unknown element <${N}>$`), (say, m) => say('diag.unknownElement', m[1])],
  [
    new RegExp(`^<${N}> is not allowed here yet(?:; expected (.+))?$`),
    (say, m) => say('diag.notAllowedYet', m[1]) + expected(say, m[2]),
  ],
  [
    new RegExp(`^<${N}> is not allowed here in <${N}>(?:; expected (.+))?$`),
    (say, m) => say('diag.notAllowedIn', m[1], m[2]) + expected(say, m[3]),
  ],
  [
    new RegExp(`^<${N}> is not allowed here as the document element(?:; expected (.+))?$`),
    (say, m) => say('diag.notAllowedAsRoot', m[1]) + expected(say, m[2]),
  ],
  [
    new RegExp(`^<${N}> is in the wrong namespace for this schema$`),
    (say, m) => say('diag.wrongNamespace', m[1]),
  ],
  [
    new RegExp(`^Attribute "([^"]+)" is not allowed on <${N}>$`),
    (say, m) => say('diag.attributeNotAllowed', m[1], m[2]),
  ],
  [
    new RegExp(
      `^Invalid value "(.*)" for attribute "([^"]+)" on <${N}>\\.(?: Allowed: (.+))?$`,
      's',
    ),
    (say, m) =>
      say('diag.badAttributeValue', m[1], m[2], m[3]) +
      (m[4] === undefined ? '' : say('diag.allowedValues', m[4])),
  ],
  [
    new RegExp(`^<${N}> is missing required attributes?: (.+)$`),
    (say, m) => say('diag.missingAttributes', m[1], /attributes:/.test(m[0]) ? 2 : 1, m[2]),
  ],
  [
    /^Duplicate (xml:id|ID) "(.*)" — an ID must be unique in the document$/s,
    (say, m) => say('diag.duplicateId', m[1], m[2]),
  ],
  [
    new RegExp(
      `^"(.*)" in attribute "([^"]+)" on <${N}> does not refer to any ID in the document$`,
      's',
    ),
    (say, m) => say('diag.danglingIdref', m[1], m[2], m[3]),
  ],
  [
    new RegExp(
      `^"(.*)" in attribute "([^"]+)" on <${N}> has a "%" that is not followed by two hexadecimal digits$`,
      's',
    ),
    (say, m) => say('diag.badPercent', m[1], m[2], m[3]),
  ],
  [
    new RegExp(`^"(.*)" in attribute "([^"]+)" on <${N}> has more than one "#"$`, 's'),
    (say, m) => say('diag.twoHashes', m[1], m[2], m[3]),
  ],
  [
    new RegExp(
      `^"(.*)" in attribute "([^"]+)" on <${N}> points to no xml:id in this document$`,
      's',
    ),
    (say, m) => say('diag.danglingPointer', m[1], m[2], m[3]),
  ],
  [
    /^Only the first (\d+) problems are listed — the document has more from here on\. Fix these and the rest will show\.$/,
    (say, m) => say('diag.truncated', Number(m[1])),
  ],

  // well-formedness and basic checks
  [/^Invalid character after "<"$/, (say) => say('diag.badTagStart')],
  [
    new RegExp(`^Orphan closing tag </${N}> without matching opening tag$`),
    (say, m) => say('diag.orphanClosingTag', m[1]),
  ],
  [new RegExp(`^Unclosed tag <${N}>$`), (say, m) => say('diag.unclosedTag', m[1])],
  [
    new RegExp(`^Expected </${N}>, found </${N}>$`),
    (say, m) => say('diag.closingTagMismatch', m[1], m[2]),
  ],
  [/^XML is not well-formed$/, (say) => say('diag.notWellFormed')],
  [
    new RegExp(`^<${N}> requires <${N}> child element$`),
    (say, m) => say('diag.requiresChild', m[1], m[2]),
  ],
  [
    new RegExp(`^<${N}> is not allowed inside <${N}>$`),
    (say, m) => say('diag.notAllowedInside', m[1], m[2]),
  ],
  [
    new RegExp(`^Unknown attribute "([^"]+)" on <${N}>$`),
    (say, m) => say('diag.unknownAttribute', m[1], m[2]),
  ],
  [
    /^Invalid value "(.*)" for @([^\s.]+)\. Allowed: (.*)$/s,
    (say, m) => say('diag.badAttributeValueBasic', m[1], m[2], m[3]),
  ],
  [
    new RegExp(`^Missing required attribute "([^"]+)" on <${N}>$`),
    (say, m) => say('diag.missingAttribute', m[1], m[2]),
  ],
  [
    /^<([^<>/]+)\/> is self-closing but requires children: (.+)$/,
    (say, m) => say('diag.selfClosingNeedsChildren', m[1], m[2]),
  ],
  [
    new RegExp(`^<${N}> should be empty but contains children$`),
    (say, m) => say('diag.shouldBeEmpty', m[1]),
  ],
  [
    new RegExp(`^<${N}> cannot be used together with <${N}> inside <${N}> \\(choice violation\\)$`),
    (say, m) => say('diag.choiceViolation', m[1], m[2], m[3]),
  ],
  [
    new RegExp(`^<${N}> must appear at least (\\d+) time\\(s\\) in <${N}>$`),
    (say, m) => say('diag.minOccurs', m[1], m[2], m[3]),
  ],
  [
    new RegExp(`^<${N}> can appear at most (\\d+) time\\(s\\) in <${N}>$`),
    (say, m) => say('diag.maxOccurs', m[1], m[2], m[3]),
  ],
  [
    /^Limited checking: the entities (.+) cannot be expanded here \(declared outside the document, or containing markup\) — the document was checked for well-formedness only, not against the schema$/,
    (say, m) => say('diag.entitiesNotExpandedHere', m[1]),
  ],
  [
    /^Limited checking: the entity (.+) cannot be expanded here \(declared outside the document, or containing markup\) — the document was checked for well-formedness only, not against the schema$/,
    (say, m) => say('diag.entityNotExpandedHere', m[1]),
  ],
  [
    /^Limited checking: the entities (.+) are not expanded by the basic checks of this schema — the document was checked for well-formedness only, not against the schema$/,
    (say, m) => say('diag.entitiesNotExpandedBasic', m[1]),
  ],
  [
    /^Limited checking: the entity (.+) are not expanded by the basic checks of this schema — the document was checked for well-formedness only, not against the schema$/,
    (say, m) => say('diag.entityNotExpandedBasic', m[1]),
  ],

  // corpus validation
  [
    /^Schema "(.+)\.rng" is not loaded — only well-formedness was checked$/,
    (say, m) => say('diag.customSchemaNotLoaded', m[1]),
  ],
  [
    /^Schema "(.+)" could not be loaded — only well-formedness was checked$/,
    (say, m) => say('diag.builtinSchemaNotLoaded', m[1]),
  ],
  [/^Could not read file: (.*)$/s, (say, m) => say('diag.fileUnreadable', m[1])],

  // Schematron (the rule's own text is the rule author's and is not translated)
  [
    /^\[Schematron\] (\d+) checks? of “(.+)” could not be evaluated on this document: (.+)$/s,
    (say, m) => say('diag.schematronSkipped', Number(m[1]), m[2], m[3]),
  ],
];

/** True when some rule recognises the message, `english` being the English table. */
export function isKnownMessage(english: Say, message: string): boolean {
  return RULES.some(([re, render]) => {
    const m = re.exec(message);
    return m !== null && render(english, m) === message;
  });
}

/** `message` as `say` writes it; unchanged when no rule applies. */
export function translateMessage(english: Say, say: Say, message: string): string {
  for (const [re, render] of RULES) {
    const m = re.exec(message);
    // Only when the English formatting gives the message back exactly.
    if (m && render(english, m) === message) return render(say, m);
  }
  return message;
}
