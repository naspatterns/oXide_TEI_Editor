/**
 * Special characters for TEI encoders (v0.8.0, plan R6 item 4). Loaded with
 * the palette (lazy chunk). Names are the Unicode character names (lower
 * case), so searching "macron" or "dot below" finds what an encoder knows
 * by that name; the group and a few aliases help too.
 */

export interface CharacterEntry {
  /** The text inserted (one code point, or a base + combining mark). */
  char: string;
  /** Unicode name, lower case. */
  name: string;
  group: CharacterGroup;
  /** Extra search words. */
  aliases?: string;
}

export type CharacterGroup =
  | 'Indic transliteration'
  | 'Semitic transliteration'
  | 'Latin letters'
  | 'Combining marks'
  | 'Punctuation'
  | 'Editorial signs'
  | 'Spaces and joiners'
  | 'Indic punctuation'
  | 'East Asian punctuation'
  | 'Greek';

export const CHARACTER_GROUPS: readonly CharacterGroup[] = [
  'Indic transliteration',
  'Semitic transliteration',
  'Latin letters',
  'Combining marks',
  'Punctuation',
  'Editorial signs',
  'Spaces and joiners',
  'Indic punctuation',
  'East Asian punctuation',
  'Greek',
];

type Row = [string, string, string?];

const IAST: Row[] = [
  ['ā', 'latin small letter a with macron', 'iast iso15919 long a'],
  ['Ā', 'latin capital letter a with macron'],
  ['ī', 'latin small letter i with macron', 'long i'],
  ['Ī', 'latin capital letter i with macron'],
  ['ū', 'latin small letter u with macron', 'long u'],
  ['Ū', 'latin capital letter u with macron'],
  ['ē', 'latin small letter e with macron', 'iso15919 long e'],
  ['ō', 'latin small letter o with macron', 'iso15919 long o'],
  ['ṛ', 'latin small letter r with dot below', 'vocalic r'],
  ['Ṛ', 'latin capital letter r with dot below'],
  ['ṝ', 'latin small letter r with dot below and macron', 'long vocalic r'],
  ['r̥', 'latin small letter r with ring below', 'iso15919 vocalic r'],
  ['ḷ', 'latin small letter l with dot below', 'vocalic l'],
  ['ḹ', 'latin small letter l with dot below and macron', 'long vocalic l'],
  ['l̥', 'latin small letter l with ring below', 'iso15919 vocalic l'],
  ['ṃ', 'latin small letter m with dot below', 'anusvara'],
  ['ṁ', 'latin small letter m with dot above', 'anusvara iso15919'],
  ['m̐', 'latin small letter m with candrabindu', 'chandrabindu'],
  ['ḥ', 'latin small letter h with dot below', 'visarga'],
  ['ẖ', 'latin small letter h with line below', 'jihvamuliya'],
  ['ḫ', 'latin small letter h with breve below', 'upadhmaniya'],
  ['ṅ', 'latin small letter n with dot above', 'velar nasal'],
  ['ñ', 'latin small letter n with tilde', 'palatal nasal'],
  ['ṭ', 'latin small letter t with dot below', 'retroflex t'],
  ['Ṭ', 'latin capital letter t with dot below'],
  ['ḍ', 'latin small letter d with dot below', 'retroflex d'],
  ['Ḍ', 'latin capital letter d with dot below'],
  ['ṇ', 'latin small letter n with dot below', 'retroflex n'],
  ['ś', 'latin small letter s with acute', 'palatal s'],
  ['Ś', 'latin capital letter s with acute'],
  ['ṣ', 'latin small letter s with dot below', 'retroflex s'],
  ['Ṣ', 'latin capital letter s with dot below'],
  ['ḻ', 'latin small letter l with line below', 'tamil zha'],
  ['ṟ', 'latin small letter r with line below', 'tamil alveolar r'],
  ['ṉ', 'latin small letter n with line below', 'tamil alveolar n'],
  ['ẏ', 'latin small letter y with dot above', 'bengali ya'],
];

const SEMITIC: Row[] = [
  ['ʾ', 'modifier letter right half ring', 'aleph hamza'],
  ['ʿ', 'modifier letter left half ring', 'ayin'],
  ['ḥ', 'latin small letter h with dot below', 'hha'],
  ['ḫ', 'latin small letter h with breve below', 'kha'],
  ['ṭ', 'latin small letter t with dot below', 'emphatic t'],
  ['ṣ', 'latin small letter s with dot below', 'sad'],
  ['ḍ', 'latin small letter d with dot below', 'dad'],
  ['ẓ', 'latin small letter z with dot below', 'emphatic z'],
  ['ṯ', 'latin small letter t with line below', 'tha'],
  ['ḏ', 'latin small letter d with line below', 'dhal'],
  ['ġ', 'latin small letter g with dot above', 'ghayn'],
  ['ǧ', 'latin small letter g with caron', 'jim'],
  ['š', 'latin small letter s with caron', 'shin'],
  ['Š', 'latin capital letter s with caron'],
  ['č', 'latin small letter c with caron'],
  ['ž', 'latin small letter z with caron'],
  ['ḳ', 'latin small letter k with dot below', 'qoph'],
];

const LATIN: Row[] = [
  ['æ', 'latin small letter ae', 'ash'],
  ['Æ', 'latin capital letter ae'],
  ['œ', 'latin small ligature oe'],
  ['ø', 'latin small letter o with stroke'],
  ['þ', 'latin small letter thorn'],
  ['Þ', 'latin capital letter thorn'],
  ['ð', 'latin small letter eth', 'edh'],
  ['ß', 'latin small letter sharp s', 'eszett'],
  ['ſ', 'latin small letter long s'],
  ['ł', 'latin small letter l with stroke'],
  ['ȝ', 'latin small letter yogh'],
  ['ƿ', 'latin letter wynn'],
  ['ꝛ', 'latin small letter r rotunda'],
  ['ꝑ', 'latin small letter p with stroke through descender', 'per abbreviation'],
  ['ꝓ', 'latin small letter p with flourish', 'pro abbreviation'],
  ['ꝗ', 'latin small letter q with stroke through descender', 'quod abbreviation'],
  ['ꝰ', 'modifier letter us', 'us abbreviation'],
  ['ꝯ', 'latin small letter con', 'con abbreviation'],
  ['ŋ', 'latin small letter eng'],
  ['ə', 'latin small letter schwa'],
];

const COMBINING: Row[] = [
  ['̀', 'combining grave accent'],
  ['́', 'combining acute accent'],
  ['̂', 'combining circumflex accent'],
  ['̃', 'combining tilde'],
  ['̄', 'combining macron'],
  ['̆', 'combining breve'],
  ['̇', 'combining dot above'],
  ['̈', 'combining diaeresis', 'umlaut'],
  ['̊', 'combining ring above'],
  ['̌', 'combining caron', 'hacek'],
  ['̐', 'combining candrabindu'],
  ['̣', 'combining dot below'],
  ['̤', 'combining diaeresis below'],
  ['̥', 'combining ring below'],
  ['̧', 'combining cedilla'],
  ['̨', 'combining ogonek'],
  ['̮', 'combining breve below'],
  ['̱', 'combining macron below', 'line below'],
  ['̲', 'combining low line', 'underline'],
  ['̶', 'combining long stroke overlay', 'strikethrough'],
  ['͡', 'combining double inverted breve', 'tie bar'],
  ['ͤ', 'combining latin small letter e', 'superscript e'],
  ['ͨ', 'combining latin small letter c'],
  ['ͮ', 'combining latin small letter v'],
];

const PUNCTUATION: Row[] = [
  ['–', 'en dash'],
  ['—', 'em dash'],
  ['‘', 'left single quotation mark'],
  ['’', 'right single quotation mark', 'apostrophe'],
  ['“', 'left double quotation mark'],
  ['”', 'right double quotation mark'],
  ['„', 'double low-9 quotation mark'],
  ['«', 'left-pointing double angle quotation mark', 'guillemet'],
  ['»', 'right-pointing double angle quotation mark', 'guillemet'],
  ['‹', 'single left-pointing angle quotation mark'],
  ['›', 'single right-pointing angle quotation mark'],
  ['…', 'horizontal ellipsis'],
  ['·', 'middle dot', 'interpunct'],
  ['•', 'bullet'],
  ['†', 'dagger', 'obelus'],
  ['‡', 'double dagger'],
  ['§', 'section sign'],
  ['¶', 'pilcrow sign', 'paragraph'],
  ['⁊', 'tironian sign et', 'and'],
  ['′', 'prime'],
  ['″', 'double prime'],
  ['‖', 'double vertical line'],
  ['⸗', 'double oblique hyphen'],
  ['¿', 'inverted question mark'],
  ['¡', 'inverted exclamation mark'],
  ['°', 'degree sign'],
  ['×', 'multiplication sign'],
];

const EDITORIAL: Row[] = [
  ['⟨', 'mathematical left angle bracket', 'supplied editorial'],
  ['⟩', 'mathematical right angle bracket', 'supplied editorial'],
  ['⟦', 'mathematical left white square bracket', 'deleted erased'],
  ['⟧', 'mathematical right white square bracket', 'deleted erased'],
  ['⸢', 'top left half bracket', 'partially lost'],
  ['⸣', 'top right half bracket', 'partially lost'],
  ['⸤', 'bottom left half bracket'],
  ['⸥', 'bottom right half bracket'],
  ['⌜', 'top left corner'],
  ['⌝', 'top right corner'],
  ['‸', 'caret', 'insertion'],
  ['⁂', 'asterism'],
  ['⸮', 'reversed question mark', 'uncertain'],
  ['⁘', 'four dot punctuation'],
  ['⁙', 'five dot punctuation'],
  ['⸰', 'ring point'],
  ['☞', 'white right pointing index', 'manicule'],
  ['✝', 'latin cross'],
  ['∴', 'therefore'],
];

const SPACES: Row[] = [
  [' ', 'no-break space', 'nbsp'],
  [' ', 'thin space'],
  [' ', 'narrow no-break space'],
  ['​', 'zero width space', 'zwsp'],
  ['‌', 'zero width non-joiner', 'zwnj'],
  ['‍', 'zero width joiner', 'zwj'],
  ['­', 'soft hyphen', 'shy'],
  ['‑', 'non-breaking hyphen'],
];

const INDIC: Row[] = [
  ['।', 'devanagari danda', 'single danda'],
  ['॥', 'devanagari double danda'],
  ['ऽ', 'devanagari sign avagraha'],
  ['ॐ', 'devanagari om'],
  ['॰', 'devanagari abbreviation sign'],
  ['ʼ', 'modifier letter apostrophe', 'avagraha transliteration'],
];

const EAST_ASIAN: Row[] = [
  ['、', 'ideographic comma'],
  ['。', 'ideographic full stop'],
  ['・', 'katakana middle dot'],
  ['〈', 'left angle bracket'],
  ['〉', 'right angle bracket'],
  ['《', 'left double angle bracket'],
  ['》', 'right double angle bracket'],
  ['「', 'left corner bracket'],
  ['」', 'right corner bracket'],
  ['『', 'left white corner bracket'],
  ['』', 'right white corner bracket'],
  ['〃', 'ditto mark'],
  ['〇', 'ideographic number zero'],
  ['※', 'reference mark'],
];

const GREEK: Row[] = [
  ['ϛ', 'greek small letter stigma'],
  ['ϝ', 'greek small letter digamma'],
  ['ϙ', 'greek small letter archaic koppa'],
  ['ϡ', 'greek small letter sampi'],
  ['ʹ', 'greek numeral sign', 'keraia'],
  ['͵', 'greek lower numeral sign'],
  ['\u0387', 'greek ano teleia', 'middle dot'],
];

const build = (group: CharacterGroup, rows: Row[]): CharacterEntry[] =>
  rows.map(([char, name, aliases]) => ({ char, name, group, aliases }));

export const CHARACTERS: readonly CharacterEntry[] = [
  ...build('Indic transliteration', IAST),
  ...build('Semitic transliteration', SEMITIC),
  ...build('Latin letters', LATIN),
  ...build('Combining marks', COMBINING),
  ...build('Punctuation', PUNCTUATION),
  ...build('Editorial signs', EDITORIAL),
  ...build('Spaces and joiners', SPACES),
  ...build('Indic punctuation', INDIC),
  ...build('East Asian punctuation', EAST_ASIAN),
  ...build('Greek', GREEK),
];

/** "U+0101", or "U+0072 U+0325" for a sequence. */
export function codePoints(text: string): string {
  return [...text]
    .map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`)
    .join(' ');
}

/** `&#x101;` — the character reference form (for invisible characters). */
export function characterReference(text: string): string {
  return [...text].map((c) => `&#x${c.codePointAt(0)!.toString(16).toUpperCase()};`).join('');
}

/** Characters that are invisible or combine with the previous one. */
export function needsVisibleSample(entry: CharacterEntry): boolean {
  return entry.group === 'Combining marks' || entry.group === 'Spaces and joiners';
}

/**
 * Entries matching a query: every word must occur in the name, aliases,
 * group or code point; the character itself matches too. Empty = all.
 */
export function searchCharacters(
  query: string,
  entries: readonly CharacterEntry[] = CHARACTERS,
): CharacterEntry[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...entries];
  const words = q.split(/\s+/);
  const phrase = words.join(' ');
  const matches = entries.filter((e) => {
    if (e.char === query.trim()) return true;
    const hay = `${e.name} ${e.aliases ?? ''} ${e.group.toLowerCase()} ${codePoints(e.char).toLowerCase()}`;
    // A one-letter word is a letter name ("r with dot below"), so it must be
    // a whole word — "r" would otherwise match inside "letter".
    const hayWords = hay.split(/\s+/);
    return words.every((w) => (w.length === 1 ? hayWords.includes(w) : hay.includes(w)));
  });
  // Best first: the name itself, then the query as a phrase in the name,
  // then everything else in table order ("zero width joiner" must not put
  // zero width space first just because its group says "joiners").
  const rank = (e: CharacterEntry) =>
    e.char === query.trim() || e.name === phrase ? 0 : e.name.includes(phrase) ? 1 : 2;
  return matches
    .map((e, i) => ({ e, i, r: rank(e) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.e);
}
