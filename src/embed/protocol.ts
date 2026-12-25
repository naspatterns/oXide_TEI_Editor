/**
 * The oXide embedding protocol, version 1 (v0.10.0; extended additively in
 * v0.11.0 and v0.12.0 — see COMPATIBILITY in docs/embedding-protocol.md: a host finds out
 * what a build can do from `methods` / `events` in `ready`).
 *
 * A host page embeds the editor in an iframe (`…/?embed=1`) and talks to it
 * with `postMessage`. Reference: docs/embedding-protocol.md (message list,
 * limits, compatibility rule, threat model).
 *
 * This file is dependency-free (colors.ts apart) and shared by the editor
 * (validation of what arrives) and the host helper (src/embed/host.ts). Everything a host sends
 * is treated as hostile: `parseHostMessage` returns null for anything it does
 * not fully understand and never throws.
 *
 * Envelope: every message is a plain object with
 *   { protocol: 'oxide-embed', version: 1, type: … }
 * Host → editor:  hello | request { id, method, params }
 * Editor → host:  ready | response { id, ok, result | error } | event { event, data }
 */

import { MAX_COLOR_CHARS, formatColor, parseColor } from './colors';

export const PROTOCOL = 'oxide-embed';
/** The protocol version this build speaks. */
export const PROTOCOL_VERSION = 1;
/** Every version this build accepts in a `hello` (newest first). */
export const SUPPORTED_VERSIONS: readonly number[] = [1];

/**
 * Size limits, in UTF-16 code units (JavaScript string length). Anything
 * larger is refused with `too-large`; nothing is truncated.
 */
export const LIMITS = {
  /** The document text. ~5 million characters (≈ 5–10 MB). */
  maxDocumentChars: 5_000_000,
  /** Document / schema / rule-set names. */
  maxNameChars: 255,
  /** A RELAX NG schema: main file + every companion file, together. */
  maxSchemaChars: 12_000_000,
  /** Companion files of a multi-file schema or rule set. */
  maxFiles: 256,
  /** A companion file's path. */
  maxPathChars: 1024,
  /** Schematron rules: main file + included files, together. */
  maxSchematronChars: 5_000_000,
  /** Line numbers for `reveal`. */
  maxLine: 10_000_000,
  /** Column numbers for `reveal`. */
  maxColumn: 1_000_000,
  /** An `xml:id` for `reveal` (v0.11.0). */
  maxIdChars: 1024,
  /** `setHighlights`: entries of the list (v0.11.0). */
  maxHighlightSets: 64,
  /** `setHighlights`: line numbers + line ranges + character ranges, all entries together. */
  maxHighlightItems: 20_000,
  /** `setTheme`: colour tokens in one call (v0.11.0). */
  maxThemeTokens: 64,
  /** `setTheme`: a token name. */
  maxTokenNameChars: 64,
  /** `setTheme`: font families per list. */
  maxFontFamilies: 8,
  /** `setTheme`: a font family name. */
  maxFontNameChars: 64,
} as const;

export type Locale = 'en' | 'ko';
export const EMBED_LOCALES: readonly Locale[] = ['en', 'ko'];
export type BuiltinSchemaId = 'tei_all' | 'tei_lite';
export const EMBED_BUILTIN_SCHEMAS: readonly BuiltinSchemaId[] = ['tei_all', 'tei_lite'];

export interface EmbedFile {
  path: string;
  text: string;
}

/** Which schema the loaded document is checked against. */
export type EmbedSchema =
  | { builtin: BuiltinSchemaId }
  | {
      relaxng: {
        text: string;
        /** File name of the main schema (default `schema.rng`). */
        fileName?: string;
        /** The other files of a multi-file schema (include / externalRef). */
        companions?: EmbedFile[];
      };
    };

export interface EmbedSchematron {
  text: string;
  name?: string;
  /** Files the rules include. */
  files?: EmbedFile[];
}

export interface LoadParams {
  text: string;
  /** Shown as the document name (default `document.xml`). */
  name?: string;
  /** Absent: the schema the document declares (xml-model), else TEI Lite. */
  schema?: EmbedSchema;
  /** Schematron rules run on top of the schema. Absent: none. */
  schematron?: EmbedSchematron;
  readOnly?: boolean;
}

/** A character range: UTF-16 offsets into the current text, end exclusive. */
export interface TextRange {
  from: number;
  to: number;
}
/** A range of 1-based line numbers, both ends included. */
export interface LineRange {
  from: number;
  to: number;
}

export interface RevealOptions {
  /**
   * Select the target instead of only putting the caret at its start: the
   * rest of the line, the element's start tag, or the character range.
   */
  select?: boolean;
  /** Move keyboard focus into the editor (default true). */
  focus?: boolean;
}
/** Where to go: exactly one of a line, an `xml:id`, or a character range. */
export type RevealParams = RevealOptions &
  (
    | { line: number; column?: number; xmlId?: undefined; range?: undefined }
    | { xmlId: string; line?: undefined; column?: undefined; range?: undefined }
    | { range: TextRange; line?: undefined; column?: undefined; xmlId?: undefined }
  );

/** The fixed set of highlight styles (colours: theme tokens of the same name). */
export const HIGHLIGHT_STYLES = [
  'changed',
  'added',
  'removed',
  'info',
  'warning',
  'current',
] as const;
export type HighlightStyle = (typeof HIGHLIGHT_STYLES)[number];

export interface HighlightSet {
  style: HighlightStyle;
  /** 1-based line numbers: the whole line is marked. */
  lines?: number[];
  /** 1-based line ranges, both ends included. */
  lineRanges?: LineRange[];
  /** Character ranges (UTF-16 offsets into the current text, end exclusive). */
  ranges?: TextRange[];
}
export interface HighlightsParams {
  highlights: HighlightSet[];
  /** Add to the marks already there instead of replacing them. */
  append?: boolean;
}

/** The parts of the editor's frame a host can show or hide. */
export const CHROME_PARTS = [
  'toolbar',
  'menuBar',
  'statusBar',
  'breadcrumb',
  'rightPanel',
  'banner',
] as const;
export type ChromePart = (typeof CHROME_PARTS)[number];
export type ChromePreset = 'full' | 'viewer';
export const CHROME_PRESETS: readonly ChromePreset[] = ['full', 'viewer'];
/** Parts not named keep their state; a preset sets all of them first. */
export type ChromeParams = { preset?: ChromePreset } & { [P in ChromePart]?: boolean };
export type ChromeState = { [P in ChromePart]: boolean };

export type EmbedModeName = 'view' | 'edit';
export const EMBED_MODES: readonly EmbedModeName[] = ['view', 'edit'];
export interface ModeParams {
  mode: EmbedModeName;
  /**
   * What happens to unsaved edits: `keep` (default) leaves the text as it
   * is; `discard` puts the original text back (the text of the last `load`,
   * or of the last save the host confirmed with `markSaved`).
   */
  unsaved?: 'keep' | 'discard';
}

/** Colour tokens a host can set (docs/embedding-protocol.md, "Theme"). */
export const THEME_TOKENS = [
  'background',
  'surface',
  'text',
  'textSecondary',
  'border',
  'primary',
  'primaryHover',
  'onPrimary',
  'error',
  'warning',
  'success',
  'cursor',
  'selection',
  'activeLine',
  'lineNumber',
  'syntaxTag',
  'syntaxAttribute',
  'syntaxValue',
  'syntaxComment',
  'syntaxBracket',
  'changed',
  'changedBackground',
  'added',
  'addedBackground',
  'removed',
  'removedBackground',
  'info',
  'infoBackground',
  'warningBackground',
  'current',
  'currentBackground',
] as const;
export type ThemeToken = (typeof THEME_TOKENS)[number];
export type ThemeMode = 'light' | 'dark';

export interface ThemeParams {
  /** Absent: the mode stays as it is. */
  mode?: ThemeMode;
  /**
   * Colours only: `#rgb[a]`, `#rrggbb[aa]`, `rgb()/rgba()`, `hsl()/hsla()`.
   * A token not given goes back to oXide's own colour — each call describes
   * the whole theme. Unknown names are ignored and reported.
   */
  tokens?: { [T in ThemeToken]?: string } & { [name: string]: string | undefined };
  /** Font family names, first choice first (letters, digits, space, `-`, `_`). */
  fonts?: { ui?: string[]; code?: string[] };
}

export interface ThemeResult {
  mode: ThemeMode;
  /** Tokens now in force. */
  applied: string[];
  /** Token names this build does not know (their values were not looked at). */
  ignored: string[];
  /** Text/background pairs under 4.5:1 with this theme (WCAG AA). */
  lowContrast: { foreground: string; background: string; ratio: number }[];
}

/** Methods a host can call, with their parameters. */
export interface MethodParams {
  load: LoadParams;
  getText: Record<string, never>;
  getValidation: Record<string, never>;
  reveal: RevealParams;
  setReadOnly: { readOnly: boolean };
  setLanguage: { locale: Locale };
  markSaved: { revision: string };
  // v0.11.0
  getDocument: Record<string, never>;
  setMode: ModeParams;
  setHighlights: HighlightsParams;
  setChrome: ChromeParams;
  setTheme: ThemeParams;
}
export type MethodName = keyof MethodParams;
export const METHODS: readonly MethodName[] = [
  'load',
  'getText',
  'getValidation',
  'reveal',
  'setReadOnly',
  'setLanguage',
  'markSaved',
  'getDocument',
  'setMode',
  'setHighlights',
  'setChrome',
  'setTheme',
];

/** The same diagnostic shape as the v0.9.0 JSON report / library API. */
export interface EmbedDiagnostic {
  severity: 'error' | 'warning';
  source: 'well-formedness' | 'relaxng' | 'schematron' | 'reference' | 'checker';
  message: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  notice?: 'skipped' | 'limited' | 'truncated' | 'not-checked';
  checks?: number;
  // v0.12.0 — what the message says, as data; docs/diagnostics.md lists the
  // codes and which fields each one has. Codes can be added.
  code?: string;
  element?: string;
  parent?: string;
  otherElement?: string;
  attribute?: string;
  value?: string;
  /** Complete lists; names as written in the document, `*` = any name. */
  expectedElements?: readonly string[];
  /** One entry per requirement: one of its names must come. */
  missingElements?: readonly (readonly string[])[];
  expectedAttributes?: readonly string[];
  missingAttributes?: readonly (readonly string[])[];
  allowedValues?: readonly string[];
  /** Values that are not listed can be allowed too. */
  allowedValuesOpen?: boolean;
}

export type CheckingLevel = 'full' | 'limited' | 'basic' | 'none';

export interface ValidationData {
  /** The text these results are for. */
  revision: string;
  valid: boolean;
  wellFormed: boolean;
  checkingLevel: CheckingLevel;
  errorCount: number;
  warningCount: number;
  referenceWarningCount: number;
  skippedChecks: number;
  diagnostics: EmbedDiagnostic[];
  /** Schema the document was checked against (registry id), if any. */
  schemaId: string | null;
  /**
   * Why that schema (v0.11.0): `host` — supplied by the embedding page with
   * `load`; `declared` — the document's own xml-model; `default` — nothing
   * declared, TEI Lite assumed; `user` — chosen in the editor.
   */
  schemaSource?: 'host' | 'declared' | 'default' | 'user';
}

/** The document as `getDocument` reports it (v0.11.0). */
export interface DocumentData {
  text: string;
  /** Fingerprint of `text`. */
  revision: string;
  /** Fingerprint of the text the host passed to the last `load`. */
  originalRevision: string;
  /** The text differs from the loaded one (line ends — CRLF or LF — do not count). */
  changed: boolean;
  /** There are edits the host has not confirmed with `markSaved`. */
  dirty: boolean;
  mode: EmbedModeName;
  name: string;
}

/** Results of the methods. */
export interface MethodResults {
  load: { revision: string; schemaId: string | null };
  getText: { text: string; revision: string; dirty: boolean };
  getValidation: ValidationData | null;
  /** Where it went (v0.11.0; empty from v0.10.x). */
  reveal: Partial<Place>;
  setReadOnly: Record<string, never>;
  setLanguage: Record<string, never>;
  markSaved: { dirty: boolean };
  getDocument: DocumentData;
  setMode: { mode: EmbedModeName; dirty: boolean; revision: string | null; discarded: boolean };
  /** Lines / ranges asked for, and how many of them lie outside the text. */
  setHighlights: { applied: number; ignored: number };
  setChrome: ChromeState;
  setTheme: ThemeResult;
}

/** A place in the text: 1-based line and column (UTF-16), 0-based offset. */
export interface Place {
  line: number;
  column: number;
  offset: number;
}
export interface ElementRef {
  name: string;
  /** The element's `xml:id`, or null. */
  xmlId: string | null;
}
export interface CursorData extends Place {
  /** Fingerprint of the text the numbers are for. */
  revision: string;
  /** Selected characters (UTF-16 offsets; `from === to`: nothing selected). */
  selection: TextRange;
  /** The innermost element at the place, or null outside the root. */
  element: ElementRef | null;
  /** From the root element down to (and including) `element`. */
  path: ElementRef[];
}
export interface ClickData extends CursorData {
  /** Highlight styles at the clicked place (line marks included). */
  highlights: HighlightStyle[];
}

/** Events the editor sends after `ready`. */
export interface EventData {
  /** The text changed (debounced). */
  change: { revision: string; text: string; length: number; dirty: boolean };
  /** The dirty flag flipped. */
  dirty: { dirty: boolean; revision: string };
  /** A validation pass finished for the current text (debounced). */
  validation: ValidationData;
  /** The user pressed Save: store `text`, then call markSaved({ revision }). */
  save: { revision: string; text: string; name: string };
  /** The caret or the selection moved (debounced) (v0.11.0). */
  cursor: CursorData;
  /** A plain click in the text — not a drag that selected something (v0.11.0). */
  click: ClickData;
  /**
   * Escape was pressed in the editor and nothing in it used the key (no
   * completion list, search panel, menu or dialog to close; not while
   * composing; no modifier) — for the host to close its own dialog (v0.11.1).
   */
  escape: Record<string, never>;
}
export type EventName = keyof EventData;
export const EVENTS: readonly EventName[] = [
  'change',
  'dirty',
  'validation',
  'save',
  'cursor',
  'click',
  'escape',
];

export interface ReadyMessage {
  protocol: typeof PROTOCOL;
  version: number;
  type: 'ready';
  appVersion: string;
  methods: readonly MethodName[];
  events: readonly EventName[];
  limits: typeof LIMITS;
}

export type ErrorCode =
  | 'bad-request'
  | 'too-large'
  | 'unknown-method'
  | 'unsupported-version'
  | 'schema-error'
  | 'schematron-error'
  | 'unknown-revision'
  | 'no-document'
  | 'not-found'
  | 'failed';

export interface ResponseMessage {
  protocol: typeof PROTOCOL;
  version: number;
  type: 'response';
  id: number;
  ok: boolean;
  result?: unknown;
  error?: { code: ErrorCode; message: string };
}

export interface EventMessage<E extends EventName = EventName> {
  protocol: typeof PROTOCOL;
  version: number;
  type: 'event';
  event: E;
  data: EventData[E];
}

export interface HelloMessage {
  protocol: typeof PROTOCOL;
  version: number;
  type: 'hello';
}

export interface RequestMessage<M extends MethodName = MethodName> {
  protocol: typeof PROTOCOL;
  version: number;
  type: 'request';
  id: number;
  method: M;
  params: MethodParams[M];
}

/** Answer to a `hello` whose version this build does not speak. */
export interface VersionErrorMessage {
  protocol: typeof PROTOCOL;
  version: number;
  type: 'error';
  code: 'unsupported-version';
  supported: readonly number[];
}

export type HostMessage = HelloMessage | { [M in MethodName]: RequestMessage<M> }[MethodName];

/** Why a request was refused (the editor answers with it when it can). */
export class ProtocolError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ProtocolError';
  }
}

// ─── Validation of what a host sends ────────────────────────────────────────

type Rec = Record<string, unknown>;

/** A plain, non-array object (what structured cloning of `{}` gives). */
function isRecord(v: unknown): v is Rec {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

const own = (o: Rec, key: string): unknown =>
  Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined;

function bad(message: string): never {
  throw new ProtocolError('bad-request', message);
}

function str(o: Rec, key: string, max: number, required: true): string;
function str(o: Rec, key: string, max: number, required?: false): string | undefined;
function str(o: Rec, key: string, max: number, required = false): string | undefined {
  const v = own(o, key);
  if (v === undefined && !required) return undefined;
  if (typeof v !== 'string') bad(`"${key}" must be a string`);
  if (v.length > max) throw new ProtocolError('too-large', `"${key}" is longer than ${max}`);
  return v;
}

function bool(o: Rec, key: string, required = false): boolean | undefined {
  const v = own(o, key);
  if (v === undefined && !required) return undefined;
  if (typeof v !== 'boolean') bad(`"${key}" must be true or false`);
  return v;
}

function int(o: Rec, key: string, min: number, max: number, required = false): number | undefined {
  const v = own(o, key);
  if (v === undefined && !required) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
    bad(`"${key}" must be a whole number from ${min} to ${max}`);
  return v;
}

function files(o: Rec, key: string, budget: { left: number }): EmbedFile[] | undefined {
  const v = own(o, key);
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) bad(`"${key}" must be a list`);
  if (v.length > LIMITS.maxFiles)
    throw new ProtocolError('too-large', `"${key}" has more than ${LIMITS.maxFiles} files`);
  return v.map((f, i): EmbedFile => {
    if (!isRecord(f)) bad(`"${key}[${i}]" must be an object`);
    const path = str(f, 'path', LIMITS.maxPathChars, true);
    if (path === '') bad(`"${key}[${i}].path" is empty`);
    const text = str(f, 'text', LIMITS.maxSchemaChars, true);
    budget.left -= path.length + text.length;
    if (budget.left < 0) throw new ProtocolError('too-large', `"${key}" is too large`);
    return { path, text };
  });
}

/** A list whose items `item` checks; `budget` counts items over several lists. */
function list<T>(
  o: Rec,
  key: string,
  budget: { left: number },
  item: (v: unknown, where: string) => T,
): T[] | undefined {
  const v = own(o, key);
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) bad(`"${key}" must be a list`);
  budget.left -= v.length;
  if (budget.left < 0) throw new ProtocolError('too-large', 'Too many highlights');
  // Array.from, not map: a hole in a sparse array is an invalid item.
  return Array.from(v, (x, i) => item(x, `${key}[${i}]`));
}

function span(v: unknown, where: string, min: number, max: number): TextRange {
  if (!isRecord(v)) bad(`"${where}" must be an object with "from" and "to"`);
  const from = int(v, 'from', min, max, true) as number;
  const to = int(v, 'to', min, max, true) as number;
  if (to < from) bad(`"${where}": "to" is before "from"`);
  return { from, to };
}

function parseReveal(p: Rec): RevealParams {
  const options: RevealOptions = {};
  const select = bool(p, 'select');
  const focus = bool(p, 'focus');
  if (select !== undefined) options.select = select;
  if (focus !== undefined) options.focus = focus;
  const given = ['line', 'xmlId', 'range'].filter((k) => own(p, k) !== undefined);
  if (given.length > 1) bad(`"reveal" takes one target, got ${given.join(' and ')}`);
  if (given[0] === 'xmlId') {
    const xmlId = str(p, 'xmlId', LIMITS.maxIdChars, true);
    if (xmlId === '') bad('"xmlId" is empty');
    return { xmlId, ...options };
  }
  if (given[0] === 'range')
    return { range: span(own(p, 'range'), 'range', 0, LIMITS.maxDocumentChars), ...options };
  const line = int(p, 'line', 1, LIMITS.maxLine, true) as number;
  const column = int(p, 'column', 1, LIMITS.maxColumn);
  return { line, ...(column === undefined ? {} : { column }), ...options };
}

function parseHighlights(p: Rec): HighlightsParams {
  const raw = own(p, 'highlights');
  if (!Array.isArray(raw)) bad('"highlights" must be a list');
  if (raw.length > LIMITS.maxHighlightSets)
    throw new ProtocolError(
      'too-large',
      `"highlights" has more than ${LIMITS.maxHighlightSets} entries`,
    );
  const budget = { left: LIMITS.maxHighlightItems };
  const highlights = Array.from(raw as unknown[], (h, i): HighlightSet => {
    if (!isRecord(h)) bad(`"highlights[${i}]" must be an object`);
    const style = own(h, 'style');
    if (!(HIGHLIGHT_STYLES as readonly unknown[]).includes(style))
      bad(`"highlights[${i}].style" must be one of ${HIGHLIGHT_STYLES.join(', ')}`);
    const lines = list(h, 'lines', budget, (v, where) => {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > LIMITS.maxLine)
        bad(`"${where}" must be a line number`);
      return v;
    });
    const lineRanges = list(h, 'lineRanges', budget, (v, w) => span(v, w, 1, LIMITS.maxLine));
    const ranges = list(h, 'ranges', budget, (v, w) => span(v, w, 0, LIMITS.maxDocumentChars));
    return {
      style: style as HighlightStyle,
      ...(lines ? { lines } : {}),
      ...(lineRanges ? { lineRanges } : {}),
      ...(ranges ? { ranges } : {}),
    };
  });
  return { highlights, append: bool(p, 'append') ?? false };
}

function parseChrome(p: Rec): ChromeParams {
  const out: ChromeParams = {};
  const preset = own(p, 'preset');
  if (preset !== undefined) {
    if (!(CHROME_PRESETS as readonly unknown[]).includes(preset))
      bad(`"preset" must be one of ${CHROME_PRESETS.join(', ')}`);
    out.preset = preset as ChromePreset;
  }
  for (const part of CHROME_PARTS) {
    const v = bool(p, part);
    if (v !== undefined) out[part] = v;
  }
  return out;
}

/** Letters, digits, space, `-` and `_`: nothing that means something in CSS. */
const FONT_NAME = /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N} _-]*[\p{L}\p{M}\p{N}])?$/u;
/** Names CSS gives a meaning; written without quotes. */
export const GENERIC_FONTS: readonly string[] = [
  'serif',
  'sans-serif',
  'monospace',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  '-apple-system',
  'BlinkMacSystemFont',
];

function fontList(o: Rec, key: string): string[] | undefined {
  const v = own(o, key);
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) bad(`"fonts.${key}" must be a list of font names`);
  if (v.length > LIMITS.maxFontFamilies)
    throw new ProtocolError(
      'too-large',
      `"fonts.${key}" has more than ${LIMITS.maxFontFamilies} names`,
    );
  return Array.from(v as unknown[], (name, i) => {
    if (typeof name !== 'string') bad(`"fonts.${key}[${i}]" must be a string`);
    if (name.length > LIMITS.maxFontNameChars)
      throw new ProtocolError('too-large', `"fonts.${key}[${i}]" is too long`);
    if (!GENERIC_FONTS.includes(name) && !FONT_NAME.test(name))
      bad(`"fonts.${key}[${i}]" is not a plain font name`);
    return name;
  });
}

function parseTheme(p: Rec): ThemeParams {
  const out: ThemeParams = {};
  const mode = own(p, 'mode');
  if (mode !== undefined) {
    if (mode !== 'light' && mode !== 'dark') bad('"mode" must be light or dark');
    out.mode = mode;
  }
  const tokens = own(p, 'tokens');
  if (tokens !== undefined) {
    if (!isRecord(tokens)) bad('"tokens" must be an object');
    const names = Object.keys(tokens);
    if (names.length > LIMITS.maxThemeTokens)
      throw new ProtocolError(
        'too-large',
        `"tokens" has more than ${LIMITS.maxThemeTokens} entries`,
      );
    out.tokens = Object.fromEntries(
      names.map((name) => {
        if (name.length > LIMITS.maxTokenNameChars)
          throw new ProtocolError('too-large', 'A token name is too long');
        // Unknown token: only its name is kept (for the `ignored` report).
        if (!(THEME_TOKENS as readonly string[]).includes(name)) return [name, ''];
        const value = str(tokens, name, MAX_COLOR_CHARS, true);
        const color = parseColor(value);
        if (!color) bad(`Token "${name}" is not a colour (#hex, rgb() or hsl())`);
        return [name, formatColor(color)];
      }),
    );
  }
  const fonts = own(p, 'fonts');
  if (fonts !== undefined) {
    if (!isRecord(fonts)) bad('"fonts" must be an object');
    const ui = fontList(fonts, 'ui');
    const code = fontList(fonts, 'code');
    out.fonts = { ...(ui ? { ui } : {}), ...(code ? { code } : {}) };
  }
  return out;
}

function parseSchema(v: unknown): EmbedSchema | undefined {
  if (v === undefined) return undefined;
  if (!isRecord(v)) bad('"schema" must be an object');
  const builtin = own(v, 'builtin');
  if (builtin !== undefined) {
    if (!(EMBED_BUILTIN_SCHEMAS as readonly unknown[]).includes(builtin))
      bad(`"schema.builtin" must be one of ${EMBED_BUILTIN_SCHEMAS.join(', ')}`);
    return { builtin: builtin as BuiltinSchemaId };
  }
  const rng = own(v, 'relaxng');
  if (!isRecord(rng)) bad('"schema" needs "builtin" or "relaxng"');
  const budget = { left: LIMITS.maxSchemaChars };
  const text = str(rng, 'text', LIMITS.maxSchemaChars, true);
  budget.left -= text.length;
  const fileName = str(rng, 'fileName', LIMITS.maxNameChars);
  const companions = files(rng, 'companions', budget);
  return {
    relaxng: {
      text,
      ...(fileName !== undefined ? { fileName } : {}),
      ...(companions ? { companions } : {}),
    },
  };
}

function parseSchematron(v: unknown): EmbedSchematron | undefined {
  if (v === undefined) return undefined;
  if (!isRecord(v)) bad('"schematron" must be an object');
  const budget = { left: LIMITS.maxSchematronChars };
  const text = str(v, 'text', LIMITS.maxSchematronChars, true);
  budget.left -= text.length;
  const name = str(v, 'name', LIMITS.maxNameChars);
  const included = files(v, 'files', budget);
  return {
    text,
    ...(name !== undefined ? { name } : {}),
    ...(included ? { files: included } : {}),
  };
}

/**
 * The parameters of `method`, checked field by field. Throws ProtocolError
 * (`bad-request` / `too-large`) for anything out of shape.
 */
export function parseParams<M extends MethodName>(method: M, raw: unknown): MethodParams[M] {
  const p: Rec = raw === undefined ? {} : isRecord(raw) ? raw : bad('"params" must be an object');
  switch (method) {
    case 'load': {
      const text = own(p, 'text');
      if (typeof text !== 'string') bad('"text" must be a string');
      if (text.length > LIMITS.maxDocumentChars)
        throw new ProtocolError(
          'too-large',
          `The document is longer than ${LIMITS.maxDocumentChars} characters`,
        );
      const name = str(p, 'name', LIMITS.maxNameChars);
      const schema = parseSchema(own(p, 'schema'));
      const schematron = parseSchematron(own(p, 'schematron'));
      const readOnly = bool(p, 'readOnly');
      // Unknown keys are tolerated (forward compatibility) but never read.
      const out: LoadParams = { text };
      if (name !== undefined) out.name = name;
      if (schema) out.schema = schema;
      if (schematron) out.schematron = schematron;
      if (readOnly !== undefined) out.readOnly = readOnly;
      return out as MethodParams[M];
    }
    case 'reveal':
      return parseReveal(p) as MethodParams[M];
    case 'setHighlights':
      return parseHighlights(p) as MethodParams[M];
    case 'setChrome':
      return parseChrome(p) as MethodParams[M];
    case 'setTheme':
      return parseTheme(p) as MethodParams[M];
    case 'setMode': {
      const mode = own(p, 'mode');
      if (!(EMBED_MODES as readonly unknown[]).includes(mode))
        bad(`"mode" must be one of ${EMBED_MODES.join(', ')}`);
      const unsaved = own(p, 'unsaved');
      if (unsaved !== undefined && unsaved !== 'keep' && unsaved !== 'discard')
        bad('"unsaved" must be keep or discard');
      return { mode, unsaved: unsaved ?? 'keep' } as MethodParams[M];
    }
    case 'setReadOnly':
      return { readOnly: bool(p, 'readOnly', true) as boolean } as MethodParams[M];
    case 'setLanguage': {
      const locale = own(p, 'locale');
      if (!(EMBED_LOCALES as readonly unknown[]).includes(locale))
        bad(`"locale" must be one of ${EMBED_LOCALES.join(', ')}`);
      return { locale: locale as Locale } as MethodParams[M];
    }
    case 'markSaved':
      return { revision: str(p, 'revision', 64, true) } as MethodParams[M];
    case 'getText':
    case 'getValidation':
    case 'getDocument':
      return {} as MethodParams[M];
  }
  throw new ProtocolError('unknown-method', 'Unknown method');
}

/** What the editor makes of one incoming message. */
export type Incoming =
  | { kind: 'hello'; version: number }
  | { kind: 'request'; id: number; method: MethodName; params: unknown }
  /** A request whose method this build does not know (answered with an error). */
  | { kind: 'unknown-method'; id: number }
  /** Not for us, or out of shape: ignored without an answer. */
  | null;

/** Request ids: whole numbers a host counts up. */
export const MAX_REQUEST_ID = Number.MAX_SAFE_INTEGER;

/**
 * Classify a message's DATA. Pure and total: never throws, whatever `data`
 * is (strings, arrays, proxies of cloned objects, huge objects).
 */
export function parseHostMessage(data: unknown): Incoming {
  try {
    if (!isRecord(data)) return null;
    if (own(data, 'protocol') !== PROTOCOL) return null;
    const version = own(data, 'version');
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null;
    const type = own(data, 'type');
    if (type === 'hello') return { kind: 'hello', version };
    if (type !== 'request') return null;
    const id = own(data, 'id');
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > MAX_REQUEST_ID)
      return null;
    const method = own(data, 'method');
    if (typeof method !== 'string' || !(METHODS as readonly string[]).includes(method))
      return { kind: 'unknown-method', id };
    return { kind: 'request', id, method: method as MethodName, params: own(data, 'params') };
  } catch {
    return null;
  }
}

/** Is this message from the editor (for the host helper)? */
export function isEditorMessage(
  data: unknown,
): data is ReadyMessage | ResponseMessage | EventMessage | VersionErrorMessage {
  try {
    if (!isRecord(data)) return false;
    if (own(data, 'protocol') !== PROTOCOL) return false;
    const type = own(data, 'type');
    return type === 'ready' || type === 'response' || type === 'event' || type === 'error';
  } catch {
    return false;
  }
}
