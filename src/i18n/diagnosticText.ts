/**
 * Validator messages in the UI language (v0.10.1).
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
import { useCallback } from 'react';
import { translate, useLocale, type Locale } from './i18n';

type Render = (locale: Locale, m: RegExpExecArray) => string;

/** A list of element names as the engine writes it (`<a>, any element, … (3 more)`). */
function list(locale: Locale, text: string): string {
  const more = /^(.*), … \((\d+) more\)$/.exec(text);
  const items = (more ? more[1] : text)
    .split(', ')
    .map((item) => (item === 'any element' ? translate(locale, 'diag.anyElement') : item))
    .join(', ');
  return more ? `${items}, ${translate(locale, 'diag.more', Number(more[2]))}` : items;
}

/** `; expected …` appended to "not allowed here" messages. */
function expected(locale: Locale, hint: string | undefined): string {
  return hint === undefined ? '' : translate(locale, 'diag.expected', list(locale, hint));
}

const N = '([^<>]+)'; // an element or attribute name as the validator writes it

const RULES: [RegExp, Render][] = [
  // RELAX NG engine
  [
    new RegExp(`^"(.*)" is not a valid value for <${N}>$`, 's'),
    (l, m) => translate(l, 'diag.badTextValue', m[1], m[2]),
  ],
  [
    new RegExp(`^Text is not allowed in <${N}>$`),
    (l, m) => translate(l, 'diag.textNotAllowed', m[1]),
  ],
  [
    new RegExp(`^<${N}> is incomplete: required content is missing$`),
    (l, m) => translate(l, 'diag.incomplete', m[1]),
  ],
  [
    new RegExp(`^<${N}> is incomplete: missing (.+)$`),
    (l, m) => translate(l, 'diag.incompleteMissing', m[1], list(l, m[2])),
  ],
  [new RegExp(`^Unknown element <${N}>$`), (l, m) => translate(l, 'diag.unknownElement', m[1])],
  [
    new RegExp(`^<${N}> is not allowed here yet(?:; expected (.+))?$`),
    (l, m) => translate(l, 'diag.notAllowedYet', m[1]) + expected(l, m[2]),
  ],
  [
    new RegExp(`^<${N}> is not allowed here in <${N}>(?:; expected (.+))?$`),
    (l, m) => translate(l, 'diag.notAllowedIn', m[1], m[2]) + expected(l, m[3]),
  ],
  [
    new RegExp(`^<${N}> is not allowed here as the document element(?:; expected (.+))?$`),
    (l, m) => translate(l, 'diag.notAllowedAsRoot', m[1]) + expected(l, m[2]),
  ],
  [
    new RegExp(`^<${N}> is in the wrong namespace for this schema$`),
    (l, m) => translate(l, 'diag.wrongNamespace', m[1]),
  ],
  [
    new RegExp(`^Attribute "([^"]+)" is not allowed on <${N}>$`),
    (l, m) => translate(l, 'diag.attributeNotAllowed', m[1], m[2]),
  ],
  [
    new RegExp(
      `^Invalid value "(.*)" for attribute "([^"]+)" on <${N}>\\.(?: Allowed: (.+))?$`,
      's',
    ),
    (l, m) =>
      translate(l, 'diag.badAttributeValue', m[1], m[2], m[3]) +
      (m[4] === undefined ? '' : translate(l, 'diag.allowedValues', m[4])),
  ],
  [
    new RegExp(`^<${N}> is missing required attributes?: (.+)$`),
    (l, m) => translate(l, 'diag.missingAttributes', m[1], /attributes:/.test(m[0]) ? 2 : 1, m[2]),
  ],
  [
    /^Duplicate (xml:id|ID) "(.*)" — an ID must be unique in the document$/s,
    (l, m) => translate(l, 'diag.duplicateId', m[1], m[2]),
  ],
  [
    new RegExp(
      `^"(.*)" in attribute "([^"]+)" on <${N}> does not refer to any ID in the document$`,
      's',
    ),
    (l, m) => translate(l, 'diag.danglingIdref', m[1], m[2], m[3]),
  ],
  [
    new RegExp(
      `^"(.*)" in attribute "([^"]+)" on <${N}> has a "%" that is not followed by two hexadecimal digits$`,
      's',
    ),
    (l, m) => translate(l, 'diag.badPercent', m[1], m[2], m[3]),
  ],
  [
    new RegExp(`^"(.*)" in attribute "([^"]+)" on <${N}> has more than one "#"$`, 's'),
    (l, m) => translate(l, 'diag.twoHashes', m[1], m[2], m[3]),
  ],
  [
    new RegExp(
      `^"(.*)" in attribute "([^"]+)" on <${N}> points to no xml:id in this document$`,
      's',
    ),
    (l, m) => translate(l, 'diag.danglingPointer', m[1], m[2], m[3]),
  ],
  [
    /^Only the first (\d+) problems are listed — the document has more from here on\. Fix these and the rest will show\.$/,
    (l, m) => translate(l, 'diag.truncated', Number(m[1])),
  ],

  // well-formedness and basic checks
  [/^Invalid character after "<"$/, (l) => translate(l, 'diag.badTagStart')],
  [
    new RegExp(`^Orphan closing tag </${N}> without matching opening tag$`),
    (l, m) => translate(l, 'diag.orphanClosingTag', m[1]),
  ],
  [new RegExp(`^Unclosed tag <${N}>$`), (l, m) => translate(l, 'diag.unclosedTag', m[1])],
  [
    new RegExp(`^Expected </${N}>, found </${N}>$`),
    (l, m) => translate(l, 'diag.closingTagMismatch', m[1], m[2]),
  ],
  [/^XML is not well-formed$/, (l) => translate(l, 'diag.notWellFormed')],
  [
    new RegExp(`^<${N}> requires <${N}> child element$`),
    (l, m) => translate(l, 'diag.requiresChild', m[1], m[2]),
  ],
  [
    new RegExp(`^<${N}> is not allowed inside <${N}>$`),
    (l, m) => translate(l, 'diag.notAllowedInside', m[1], m[2]),
  ],
  [
    new RegExp(`^Unknown attribute "([^"]+)" on <${N}>$`),
    (l, m) => translate(l, 'diag.unknownAttribute', m[1], m[2]),
  ],
  [
    /^Invalid value "(.*)" for @([^\s.]+)\. Allowed: (.*)$/s,
    (l, m) => translate(l, 'diag.badAttributeValueBasic', m[1], m[2], m[3]),
  ],
  [
    new RegExp(`^Missing required attribute "([^"]+)" on <${N}>$`),
    (l, m) => translate(l, 'diag.missingAttribute', m[1], m[2]),
  ],
  [
    /^<([^<>/]+)\/> is self-closing but requires children: (.+)$/,
    (l, m) => translate(l, 'diag.selfClosingNeedsChildren', m[1], m[2]),
  ],
  [
    new RegExp(`^<${N}> should be empty but contains children$`),
    (l, m) => translate(l, 'diag.shouldBeEmpty', m[1]),
  ],
  [
    new RegExp(`^<${N}> cannot be used together with <${N}> inside <${N}> \\(choice violation\\)$`),
    (l, m) => translate(l, 'diag.choiceViolation', m[1], m[2], m[3]),
  ],
  [
    new RegExp(`^<${N}> must appear at least (\\d+) time\\(s\\) in <${N}>$`),
    (l, m) => translate(l, 'diag.minOccurs', m[1], m[2], m[3]),
  ],
  [
    new RegExp(`^<${N}> can appear at most (\\d+) time\\(s\\) in <${N}>$`),
    (l, m) => translate(l, 'diag.maxOccurs', m[1], m[2], m[3]),
  ],
  [
    /^Limited checking: the entities (.+) cannot be expanded here \(declared outside the document, or containing markup\) — the document was checked for well-formedness only, not against the schema$/,
    (l, m) => translate(l, 'diag.entitiesNotExpandedHere', m[1]),
  ],
  [
    /^Limited checking: the entity (.+) cannot be expanded here \(declared outside the document, or containing markup\) — the document was checked for well-formedness only, not against the schema$/,
    (l, m) => translate(l, 'diag.entityNotExpandedHere', m[1]),
  ],
  [
    /^Limited checking: the entities (.+) are not expanded by the basic checks of this schema — the document was checked for well-formedness only, not against the schema$/,
    (l, m) => translate(l, 'diag.entitiesNotExpandedBasic', m[1]),
  ],
  [
    /^Limited checking: the entity (.+) are not expanded by the basic checks of this schema — the document was checked for well-formedness only, not against the schema$/,
    (l, m) => translate(l, 'diag.entityNotExpandedBasic', m[1]),
  ],

  // corpus validation
  [
    /^Schema "(.+)\.rng" is not loaded — only well-formedness was checked$/,
    (l, m) => translate(l, 'diag.customSchemaNotLoaded', m[1]),
  ],
  [
    /^Schema "(.+)" could not be loaded — only well-formedness was checked$/,
    (l, m) => translate(l, 'diag.builtinSchemaNotLoaded', m[1]),
  ],
  [/^Could not read file: (.*)$/s, (l, m) => translate(l, 'diag.fileUnreadable', m[1])],

  // Schematron (the rule's own text is the rule author's and is not translated)
  [
    /^\[Schematron\] (\d+) checks? of “(.+)” could not be evaluated on this document: (.+)$/s,
    (l, m) => translate(l, 'diag.schematronSkipped', Number(m[1]), m[2], m[3]),
  ],
];

/** True when some rule recognises the message (tests: coverage of the validator's forms). */
export function isKnownDiagnostic(message: string): boolean {
  return RULES.some(([re, render]) => {
    const m = re.exec(message);
    return m !== null && render('en', m) === message;
  });
}

export function localizeDiagnostic(locale: Locale, message: string): string {
  if (locale === 'en') return message;
  for (const [re, render] of RULES) {
    const m = re.exec(message);
    // Only when the English formatting gives the message back exactly.
    if (m && render('en', m) === message) return render(locale, m);
  }
  return message;
}

/** `localizeDiagnostic` bound to the UI language; re-renders on a switch. */
export function useDiagnosticText(): (message: string) => string {
  const locale = useLocale();
  return useCallback((message: string) => localizeDiagnostic(locale, message), [locale]);
}
