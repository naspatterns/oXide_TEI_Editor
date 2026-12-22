import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  METHODS,
  PROTOCOL,
  ProtocolError,
  isEditorMessage,
  parseHostMessage,
  parseParams,
} from '../src/embed/protocol';

const env = (extra: Record<string, unknown>) => ({ protocol: PROTOCOL, version: 1, ...extra });

function refused(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ProtocolError);
    return (err as ProtocolError).code;
  }
  return 'accepted';
}

describe('parseHostMessage: total, never throws', () => {
  it('ignores anything that is not an oxide-embed message', () => {
    const junk: unknown[] = [
      undefined,
      null,
      0,
      'hello',
      [],
      [env({ type: 'hello' })],
      new Date(),
      new Map(),
      Object.create({ protocol: PROTOCOL, version: 1, type: 'hello' }), // inherited fields
      { protocol: 'other', version: 1, type: 'hello' },
      env({ version: 0, type: 'hello' }),
      env({ version: 1.5, type: 'hello' }),
      env({ version: '1', type: 'hello' }),
      env({ type: 'ready' }),
      env({ type: 'request', id: -1, method: 'getText' }),
      env({ type: 'request', id: 1.5, method: 'getText' }),
      env({ type: 'request', id: '1', method: 'getText' }),
      env({ type: 'request', id: Number.MAX_SAFE_INTEGER + 2, method: 'getText' }),
    ];
    for (const data of junk) expect(parseHostMessage(data)).toBeNull();
  });

  it('only plain objects: a class instance carrying the fields is ignored', () => {
    class Message {}
    const disguised = Object.assign(new Message(), env({ type: 'hello' }));
    expect(parseHostMessage(disguised)).toBeNull();
    expect(parseHostMessage(Object.assign(new Date(), env({ type: 'hello' })))).toBeNull();
    expect(parseHostMessage(Object.assign(Object.create(null), env({ type: 'hello' })))).toEqual({
      kind: 'hello',
      version: 1,
    });
  });

  it('a polluted Object.prototype is never read', () => {
    const proto = Object.prototype as Record<string, unknown>;
    try {
      proto.protocol = PROTOCOL;
      proto.version = 1;
      proto.type = 'hello';
      proto.text = 'from the prototype';
      proto.line = 3;
      expect(parseHostMessage({})).toBeNull();
      expect(refused(() => parseParams('load', {}))).toBe('bad-request');
      expect(refused(() => parseParams('reveal', {}))).toBe('bad-request');
    } finally {
      for (const k of ['protocol', 'version', 'type', 'text', 'line']) delete proto[k];
    }
  });

  it('survives hostile objects (throwing getters, proxies)', () => {
    const throwing = Object.defineProperty({}, 'protocol', {
      enumerable: true,
      get() {
        throw new Error('boom');
      },
    });
    const proxy = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error('trap');
        },
        getPrototypeOf() {
          return Object.prototype;
        },
      },
    );
    expect(parseHostMessage(throwing)).toBeNull();
    expect(parseHostMessage(proxy)).toBeNull();
  });

  it('fuzz: random values never throw', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const atoms = [
      null,
      undefined,
      0,
      -1,
      1,
      1.5,
      NaN,
      '',
      'x',
      'request',
      'hello',
      PROTOCOL,
      true,
    ];
    const value = (depth: number): unknown => {
      const r = rnd();
      if (depth > 3 || r < 0.5) return atoms[Math.floor(rnd() * atoms.length)];
      if (r < 0.65) return Array.from({ length: Math.floor(rnd() * 3) }, () => value(depth + 1));
      const o: Record<string, unknown> = {};
      for (const k of ['protocol', 'version', 'type', 'id', 'method', 'params', 'text', 'x'])
        if (rnd() < 0.5) o[k] = value(depth + 1);
      return o;
    };
    for (let i = 0; i < 3000; i++) {
      const data = value(0);
      expect(() => parseHostMessage(data)).not.toThrow();
      const m = parseHostMessage(data);
      if (m?.kind === 'request') expect(METHODS).toContain(m.method);
    }
    for (let i = 0; i < 3000; i++) {
      const raw = value(1);
      for (const method of METHODS) {
        try {
          parseParams(method, raw);
        } catch (err) {
          expect(err).toBeInstanceOf(ProtocolError);
        }
      }
    }
  });

  it('classifies hello, requests and unknown methods', () => {
    expect(parseHostMessage(env({ type: 'hello' }))).toEqual({ kind: 'hello', version: 1 });
    expect(parseHostMessage(env({ version: 9, type: 'hello' }))).toEqual({
      kind: 'hello',
      version: 9,
    });
    expect(parseHostMessage(env({ type: 'request', id: 3, method: 'getText' }))).toEqual({
      kind: 'request',
      id: 3,
      method: 'getText',
      params: undefined,
    });
    for (const method of ['toString', '__proto__', 'constructor', 'eval', 7])
      expect(parseHostMessage(env({ type: 'request', id: 4, method }))).toEqual({
        kind: 'unknown-method',
        id: 4,
      });
  });

  it('isEditorMessage recognises only the editor message types', () => {
    expect(isEditorMessage(env({ type: 'ready' }))).toBe(true);
    expect(isEditorMessage(env({ type: 'response' }))).toBe(true);
    expect(isEditorMessage(env({ type: 'event' }))).toBe(true);
    expect(isEditorMessage(env({ type: 'error' }))).toBe(true);
    expect(isEditorMessage(env({ type: 'hello' }))).toBe(false);
    expect(isEditorMessage({ type: 'ready' })).toBe(false);
    expect(isEditorMessage('x')).toBe(false);
  });
});

describe('parseParams: field-by-field checks and limits', () => {
  it('load: accepts the documented shape and drops unknown keys', () => {
    const p = parseParams('load', {
      text: '<a/>',
      name: 'a.xml',
      readOnly: true,
      extra: 'ignored',
      schema: { relaxng: { text: '<grammar/>', fileName: 'g.rng', companions: [] } },
      schematron: { text: '<schema/>', name: 'r.sch', files: [{ path: 'x.sch', text: '' }] },
    });
    expect(p).toEqual({
      text: '<a/>',
      name: 'a.xml',
      readOnly: true,
      schema: { relaxng: { text: '<grammar/>', fileName: 'g.rng', companions: [] } },
      schematron: { text: '<schema/>', name: 'r.sch', files: [{ path: 'x.sch', text: '' }] },
    });
    expect(parseParams('load', { text: '', schema: { builtin: 'tei_all' } })).toEqual({
      text: '',
      schema: { builtin: 'tei_all' },
    });
  });

  it('load: rejects wrong types', () => {
    expect(refused(() => parseParams('load', undefined))).toBe('bad-request');
    expect(refused(() => parseParams('load', 'text'))).toBe('bad-request');
    expect(refused(() => parseParams('load', [{ text: '' }]))).toBe('bad-request');
    expect(refused(() => parseParams('load', { text: 1 }))).toBe('bad-request');
    expect(refused(() => parseParams('load', { text: '', name: 3 }))).toBe('bad-request');
    expect(refused(() => parseParams('load', { text: '', readOnly: 'yes' }))).toBe('bad-request');
    expect(refused(() => parseParams('load', { text: '', schema: 'tei_all' }))).toBe('bad-request');
    expect(refused(() => parseParams('load', { text: '', schema: { builtin: 'http://x' } }))).toBe(
      'bad-request',
    );
    expect(refused(() => parseParams('load', { text: '', schema: {} }))).toBe('bad-request');
    expect(
      refused(() =>
        parseParams('load', { text: '', schema: { relaxng: { text: '', companions: {} } } }),
      ),
    ).toBe('bad-request');
    expect(
      refused(() =>
        parseParams('load', {
          text: '',
          schema: { relaxng: { text: '', companions: [{ path: '', text: '' }] } },
        }),
      ),
    ).toBe('bad-request');
    expect(refused(() => parseParams('load', { text: '', schematron: { name: 'x' } }))).toBe(
      'bad-request',
    );
    // Inherited fields are not read.
    expect(refused(() => parseParams('load', Object.create({ text: 'x' })))).toBe('bad-request');
  });

  it('load: enforces every documented limit', () => {
    const big = (n: number) => 'x'.repeat(n);
    expect(refused(() => parseParams('load', { text: big(LIMITS.maxDocumentChars + 1) }))).toBe(
      'too-large',
    );
    expect(() => parseParams('load', { text: big(LIMITS.maxDocumentChars) })).not.toThrow();
    expect(
      refused(() => parseParams('load', { text: '', name: big(LIMITS.maxNameChars + 1) })),
    ).toBe('too-large');
    expect(
      refused(() =>
        parseParams('load', {
          text: '',
          schema: { relaxng: { text: big(LIMITS.maxSchemaChars + 1) } },
        }),
      ),
    ).toBe('too-large');
    // The schema budget covers the main file and companions together.
    expect(
      refused(() =>
        parseParams('load', {
          text: '',
          schema: {
            relaxng: {
              text: big(LIMITS.maxSchemaChars - 10),
              companions: [{ path: 'a.rng', text: big(20) }],
            },
          },
        }),
      ),
    ).toBe('too-large');
    const many = Array.from({ length: LIMITS.maxFiles + 1 }, (_, i) => ({
      path: `f${i}.rng`,
      text: '',
    }));
    expect(
      refused(() =>
        parseParams('load', { text: '', schema: { relaxng: { text: '', companions: many } } }),
      ),
    ).toBe('too-large');
    expect(
      refused(() =>
        parseParams('load', {
          text: '',
          schema: {
            relaxng: { text: '', companions: [{ path: big(LIMITS.maxPathChars + 1), text: '' }] },
          },
        }),
      ),
    ).toBe('too-large');
    expect(
      refused(() =>
        parseParams('load', {
          text: '',
          schematron: {
            text: big(LIMITS.maxSchematronChars - 1),
            files: [{ path: 'b.sch', text: 'xx' }],
          },
        }),
      ),
    ).toBe('too-large');
  });

  it('reveal / setReadOnly / setLanguage / markSaved', () => {
    expect(parseParams('reveal', { line: 3 })).toEqual({ line: 3 });
    expect(parseParams('reveal', { line: 3, column: 2 })).toEqual({ line: 3, column: 2 });
    for (const line of [0, -1, 1.5, '3', NaN, Infinity, LIMITS.maxLine + 1, undefined])
      expect(refused(() => parseParams('reveal', { line }))).toBe('bad-request');
    expect(refused(() => parseParams('reveal', { line: 1, column: 0 }))).toBe('bad-request');
    expect(parseParams('setReadOnly', { readOnly: false })).toEqual({ readOnly: false });
    expect(refused(() => parseParams('setReadOnly', { readOnly: 1 }))).toBe('bad-request');
    expect(parseParams('setLanguage', { locale: 'ko' })).toEqual({ locale: 'ko' });
    expect(refused(() => parseParams('setLanguage', { locale: 'fr' }))).toBe('bad-request');
    expect(parseParams('markSaved', { revision: 'abc' })).toEqual({ revision: 'abc' });
    expect(refused(() => parseParams('markSaved', { revision: 'x'.repeat(65) }))).toBe('too-large');
    expect(parseParams('getText', undefined)).toEqual({});
    expect(parseParams('getValidation', { anything: 1 })).toEqual({});
  });

  // v0.11.0
  it('reveal: one target, with options', () => {
    expect(parseParams('reveal', { xmlId: 'p1', select: true, focus: false })).toEqual({
      xmlId: 'p1',
      select: true,
      focus: false,
    });
    expect(parseParams('reveal', { range: { from: 0, to: 0 } })).toEqual({
      range: { from: 0, to: 0 },
    });
    for (const p of [
      { line: 1, xmlId: 'a' },
      { xmlId: 'a', range: { from: 0, to: 1 } },
      { xmlId: '' },
      { xmlId: 3 },
      { range: { from: 2, to: 1 } },
      { range: { from: -1, to: 1 } },
      { range: { from: 0, to: LIMITS.maxDocumentChars + 1 } },
      { range: { from: 0 } },
      { range: [0, 1] },
      { line: 1, select: 'yes' },
      {},
    ])
      expect(
        refused(() => parseParams('reveal', p)),
        JSON.stringify(p),
      ).toBe('bad-request');
    expect(refused(() => parseParams('reveal', { xmlId: 'x'.repeat(LIMITS.maxIdChars + 1) }))).toBe(
      'too-large',
    );
  });

  it('setHighlights: fixed styles, whole numbers, capped over all lists together', () => {
    expect(
      parseParams('setHighlights', {
        highlights: [
          { style: 'changed', lines: [1, 2], junk: 1 },
          { style: 'info', lineRanges: [{ from: 1, to: 3 }], ranges: [{ from: 0, to: 5 }] },
        ],
      }),
    ).toEqual({
      highlights: [
        { style: 'changed', lines: [1, 2] },
        { style: 'info', lineRanges: [{ from: 1, to: 3 }], ranges: [{ from: 0, to: 5 }] },
      ],
      append: false,
    });
    for (const h of [
      { style: 'evil' },
      { style: 'constructor' },
      { lines: [1] },
      { style: 'info', lines: 1 },
      { style: 'info', lines: [0] },
      { style: 'info', lines: [1.5] },
      { style: 'info', lines: [LIMITS.maxLine + 1] },
      { style: 'info', lines: new Array(3) },
      { style: 'info', lineRanges: [{ from: 0, to: 1 }] },
      { style: 'info', lineRanges: [{ from: 3, to: 2 }] },
      { style: 'info', ranges: [null] },
      'x',
    ])
      expect(refused(() => parseParams('setHighlights', { highlights: [h] }))).toBe('bad-request');
    expect(refused(() => parseParams('setHighlights', {}))).toBe('bad-request');
    expect(refused(() => parseParams('setHighlights', { highlights: [], append: 1 }))).toBe(
      'bad-request',
    );
    const lines = (n: number) => Array.from({ length: n }, () => 1);
    const half = LIMITS.maxHighlightItems / 2;
    const three = (last: number) => ({
      highlights: [
        { style: 'info', lines: lines(half) },
        { style: 'info', lines: lines(half - 1), ranges: Array(last).fill({ from: 0, to: 1 }) },
      ],
    });
    expect(refused(() => parseParams('setHighlights', three(1)))).toBe('accepted');
    expect(refused(() => parseParams('setHighlights', three(2)))).toBe('too-large');
    const sets = (n: number) => ({ highlights: Array(n).fill({ style: 'info' }) });
    expect(refused(() => parseParams('setHighlights', sets(LIMITS.maxHighlightSets)))).toBe(
      'accepted',
    );
    expect(refused(() => parseParams('setHighlights', sets(LIMITS.maxHighlightSets + 1)))).toBe(
      'too-large',
    );
  });

  it('setMode / setChrome', () => {
    expect(parseParams('setMode', { mode: 'view' })).toEqual({ mode: 'view', unsaved: 'keep' });
    expect(parseParams('setMode', { mode: 'edit', unsaved: 'discard' })).toEqual({
      mode: 'edit',
      unsaved: 'discard',
    });
    for (const p of [{}, { mode: 'read' }, { mode: 'view', unsaved: 'maybe' }])
      expect(refused(() => parseParams('setMode', p))).toBe('bad-request');
    expect(parseParams('setChrome', { preset: 'viewer', statusBar: true, sidebar: 1 })).toEqual({
      preset: 'viewer',
      statusBar: true,
    });
    expect(refused(() => parseParams('setChrome', { preset: 'tiny' }))).toBe('bad-request');
    expect(refused(() => parseParams('setChrome', { toolbar: 'no' }))).toBe('bad-request');
  });

  it('setTheme: only colours and plain font names get through', () => {
    expect(
      parseParams('setTheme', {
        mode: 'dark',
        tokens: { text: ' RGB(1, 2, 3) ', shiny: 'url(https://evil.example)' },
        fonts: { ui: ['Pretendard Variable', '-apple-system'], code: ['본고딕'] },
      }),
    ).toEqual({
      mode: 'dark',
      // Rewritten from the parsed numbers; an unknown token keeps only its name.
      tokens: { text: '#010203', shiny: '' },
      fonts: { ui: ['Pretendard Variable', '-apple-system'], code: ['본고딕'] },
    });
    for (const p of [
      { mode: 'auto' },
      { tokens: { text: 'red' } },
      { tokens: { text: 'url(x)' } },
      { tokens: { text: 3 } },
      { tokens: ['#fff'] },
      { fonts: { ui: 'Arial' } },
      { fonts: { ui: ['Arial, url(x)'] } },
      { fonts: { ui: ['A"; } body { display: none'] } },
      { fonts: { ui: ["Arial'"] } },
      { fonts: { ui: ['a\\62'] } },
      { fonts: { ui: [''] } },
      { fonts: { ui: [' Arial'] } },
      { fonts: { code: [3] } },
      { fonts: [] },
    ])
      expect(
        refused(() => parseParams('setTheme', p)),
        JSON.stringify(p),
      ).toBe('bad-request');
    const tokens = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`t${i}`, '']));
    expect(refused(() => parseParams('setTheme', { tokens: tokens(LIMITS.maxThemeTokens) }))).toBe(
      'accepted',
    );
    for (const p of [
      { tokens: tokens(LIMITS.maxThemeTokens + 1) },
      { tokens: { ['x'.repeat(LIMITS.maxTokenNameChars + 1)]: '#fff' } },
      { tokens: { text: '#'.repeat(65) } },
      { fonts: { ui: Array(LIMITS.maxFontFamilies + 1).fill('A') } },
      { fonts: { ui: ['A'.repeat(LIMITS.maxFontNameChars + 1)] } },
    ])
      expect(refused(() => parseParams('setTheme', p))).toBe('too-large');
  });

  it('getDocument takes nothing', () => {
    expect(parseParams('getDocument', { x: 1 })).toEqual({});
  });
});
