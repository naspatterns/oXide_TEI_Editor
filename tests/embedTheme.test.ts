/** Theme from the host page (v0.11.0): colour syntax, variables, contrast. */
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { blend, contrastRatio, formatColor, parseColor } from '../src/embed/colors';
import {
  DEFAULT_COLORS,
  TOKEN_VARIABLES,
  applyHostTheme,
  fontStack,
  lowContrastPairs,
  themeColors,
} from '../src/embed/hostTheme';
import { THEME_TOKENS, parseParams, type ThemeParams } from '../src/embed/protocol';

const SRC = path.resolve(__dirname, '../src');
const root = document.documentElement;
const v = (name: string) => root.style.getPropertyValue(name);
const apply = (params: ThemeParams) => applyHostTheme(parseParams('setTheme', params));

afterEach(() => {
  applyHostTheme({ mode: 'light' });
});

describe('colours', () => {
  it('reads hex, rgb() and hsl() in both syntaxes', () => {
    const cases: [string, string][] = [
      ['#abc', '#aabbcc'],
      ['#AABBCC', '#aabbcc'],
      ['#abc8', 'rgba(170, 187, 204, 0.533)'],
      ['#aabbcc80', 'rgba(170, 187, 204, 0.502)'],
      [' rgb(1, 2,3) ', '#010203'],
      ['rgb(1 2 3 / 50%)', 'rgba(1, 2, 3, 0.5)'],
      ['rgba(300, -5, 50%, .25)', 'rgba(255, 0, 128, 0.25)'],
      ['hsl(120, 100%, 25%)', '#008000'],
      ['hsl(-240deg 100% 25% / 1)', '#008000'],
    ];
    for (const [text, out] of cases) expect(formatColor(parseColor(text)!), text).toBe(out);
  });

  it('refuses everything that is not a plain colour', () => {
    for (const text of [
      '',
      'red',
      'transparent',
      'inherit',
      '#12',
      '#12345',
      '#1234567',
      '#ggg',
      'url(https://evil.example/x)',
      'var(--x)',
      'rgb(var(--x))',
      'rgb(1,2)',
      'rgb(1,2,3',
      'rgb(1,2,3);background:url(x)',
      'rgb(1,2,3) url(x)',
      'rgb(calc(1),2,3)',
      'rgb(1 2,3)',
      'rgb(1e3,2,3)',
      '#fff}',
      '#fff /* x */',
      'color-mix(in srgb, red, blue)',
      `#fff${' '.repeat(70)}`,
      'expression(alert(1))',
    ])
      expect(parseColor(text), text).toBeNull();
  });

  it('contrast ratio follows WCAG, translucent text is blended first', () => {
    const c = (s: string) => parseColor(s)!;
    expect(contrastRatio(c('#000'), c('#fff'))).toBeCloseTo(21, 5);
    expect(contrastRatio(c('#777'), c('#fff'))).toBeCloseTo(4.48, 2);
    expect(contrastRatio(c('rgba(0,0,0,0)'), c('#fff'))).toBeCloseTo(1, 5);
    expect(blend(c('rgba(0,0,0,0.5)'), c('#fff')).r).toBeCloseTo(127.5);
  });
});

describe('applyHostTheme', () => {
  it('sets the mode and every variable of the documented table', () => {
    const tokens = Object.fromEntries(THEME_TOKENS.map((t, i) => [t, `rgb(${i}, 0, 0)`]));
    const result = apply({ mode: 'dark', tokens });
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(result.mode).toBe('dark');
    expect(result.applied).toEqual([...THEME_TOKENS]);
    THEME_TOKENS.forEach((t, i) => {
      for (const name of TOKEN_VARIABLES[t])
        expect(v(name), `${t} → ${name}`).toBe(formatColor({ r: i, g: 0, b: 0, a: 1 }));
    });
    // Each variable is used somewhere in the app's styles or its editor theme.
    const styles = ['index.css', 'components/Editor/XmlEditor.css', 'components/Editor/theme.ts']
      .map((f) => fs.readFileSync(path.join(SRC, f), 'utf8'))
      .join('\n');
    const bridge = fs.readFileSync(path.join(SRC, 'embed/editorBridge.css'), 'utf8');
    for (const name of Object.values(TOKEN_VARIABLES).flat())
      expect(`${styles}${bridge}`.includes(name), name).toBe(true);
    expect(apply({ mode: 'light' }).mode).toBe('light');
    expect(root.hasAttribute('data-theme')).toBe(false);
  });

  it('a call without a mode keeps it; each call replaces the whole theme', () => {
    apply({
      mode: 'dark',
      tokens: { text: '#eee', primary: '#58c39c' },
      fonts: { ui: ['Pretendard'] },
    });
    expect(v('--color-hover')).toBe('rgba(238, 238, 238, 0.07)');
    expect(v('--color-primary-rgb')).toBe('88, 195, 156');
    expect(v('--color-primary-hover')).not.toBe('');
    expect(v('--font-ui')).toBe('"Pretendard", sans-serif');
    const second = apply({ tokens: { background: '#101010' } });
    expect(second.mode).toBe('dark');
    expect(v('--color-bg')).toBe('#101010');
    for (const name of ['--color-text', '--color-hover', '--color-primary-rgb', '--font-ui'])
      expect(v(name), name).toBe('');
  });

  it('explicit tokens beat the derived values', () => {
    apply({
      tokens: {
        text: '#111',
        primary: '#225588',
        primaryHover: '#010101',
        onPrimary: '#eeeeee',
        selection: '#020202',
        activeLine: '#030303',
        lineNumber: '#040404',
      },
    });
    expect(v('--color-primary-hover')).toBe('#010101');
    expect(v('--color-on-primary')).toBe('#eeeeee');
    expect(v('--cm-selection-bg')).toBe('#020202');
    expect(v('--cm-active-line')).toBe('#030303');
    expect(v('--cm-gutter-opacity')).toBe('1');
  });

  it('reports unknown tokens and pairs that are hard to read', () => {
    const r = apply({
      mode: 'light',
      tokens: { text: '#999999', background: '#ffffff', sparkle: 'whatever' } as never,
    });
    expect(r.ignored).toEqual(['sparkle']);
    expect(r.applied).toEqual(['background', 'text']);
    expect(r.lowContrast).toContainEqual({
      foreground: 'text',
      background: 'background',
      ratio: 2.84,
    });
    // A pair the theme does not touch is not the host's business.
    expect(r.lowContrast.some((p) => p.foreground === 'onPrimary')).toBe(false);
    expect(apply({ tokens: { text: '#111111' } }).lowContrast).toEqual([]);
  });

  it('text on the primary colour is black or white, whichever reads better', () => {
    const on = (primary: string) =>
      formatColor(themeColors({ tokens: { primary } }).colors.onPrimary!);
    expect(on('#0f3d33')).toBe('#ffffff');
    expect(on('#8fe0c2')).toBe('#000000');
  });

  it('font names are quoted, generic families are not, a fallback is added once', () => {
    expect(fontStack(['Gentium Book Plus', 'serif'], 'sans-serif')).toBe(
      '"Gentium Book Plus", serif, sans-serif',
    );
    expect(fontStack(['ui-monospace', 'monospace'], 'monospace')).toBe('ui-monospace, monospace');
  });
});

describe('the built-in colours the contrast check assumes', () => {
  const css = fs.readFileSync(path.join(SRC, 'index.css'), 'utf8').replace(/\r\n/g, '\n');
  const block = (selector: string) => css.slice(css.indexOf(`${selector} {`)).split('\n}')[0]!;
  const light = block(':root');
  const dark = block("[data-theme='dark']");

  it('equal index.css (light and dark)', () => {
    for (const [mode, text] of [
      ['light', light],
      ['dark', dark],
    ] as const)
      for (const [token, color] of Object.entries(DEFAULT_COLORS[mode])) {
        const name = TOKEN_VARIABLES[token as keyof typeof TOKEN_VARIABLES][0];
        const inBlock = new RegExp(`${name}:\\s*(#[0-9a-f]+)`, 'i').exec(text)?.[1];
        // Variables with a fallback in place are only set by a host.
        const fallback = [...css.matchAll(new RegExp(`var\\(${name}, (#[0-9a-f]+)\\)`, 'gi'))].map(
          (m) => m[1]!.toLowerCase(),
        );
        const known = inBlock
          ? [inBlock.toLowerCase()]
          : token === 'onPrimary'
            ? ['#ffffff']
            : fallback;
        expect(
          known.map((k) => formatColor(parseColor(k)!)),
          `${mode} ${token} (${name})`,
        ).toContain(color);
      }
  });

  it('nothing is reported when no token is set', () => {
    expect(lowContrastPairs('light', {})).toEqual([]);
    expect(lowContrastPairs('dark', {})).toEqual([]);
  });
});
