/**
 * The oXide embedding protocol, version 1 (v0.10.0).
 *
 * A host page embeds the editor in an iframe (`…/?embed=1`) and talks to it
 * with `postMessage`. Reference: docs/embedding-protocol.md (message list,
 * limits, compatibility rule, threat model).
 *
 * This file is dependency-free and shared by the editor (validation of what
 * arrives) and the host helper (src/embed/host.ts). Everything a host sends
 * is treated as hostile: `parseHostMessage` returns null for anything it does
 * not fully understand and never throws.
 *
 * Envelope: every message is a plain object with
 *   { protocol: 'oxide-embed', version: 1, type: … }
 * Host → editor:  hello | request { id, method, params }
 * Editor → host:  ready | response { id, ok, result | error } | event { event, data }
 */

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

export interface RevealParams {
  line: number;
  column?: number;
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
}

/** Results of the methods. */
export interface MethodResults {
  load: { revision: string; schemaId: string | null };
  getText: { text: string; revision: string; dirty: boolean };
  getValidation: ValidationData | null;
  reveal: Record<string, never>;
  setReadOnly: Record<string, never>;
  setLanguage: Record<string, never>;
  markSaved: { dirty: boolean };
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
}
export type EventName = keyof EventData;
export const EVENTS: readonly EventName[] = ['change', 'dirty', 'validation', 'save'];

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
    case 'reveal': {
      const line = int(p, 'line', 1, LIMITS.maxLine, true) as number;
      const column = int(p, 'column', 1, LIMITS.maxColumn);
      return (column === undefined ? { line } : { line, column }) as MethodParams[M];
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
