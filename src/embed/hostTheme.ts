/**
 * The embedding page's theme (v0.11.0, `setTheme`): colour tokens and font
 * names → oXide's CSS variables. In the embed chunk.
 *
 * The values were parsed and written out again by protocol.ts / colors.ts,
 * and are set through the CSSOM (`style.setProperty`), one custom property at
 * a time — a host cannot add a rule, a property of its own, or a `url()`.
 * Table for hosts: docs/embedding-protocol.md, "Theme".
 */
import { blend, contrastRatio, formatColor, parseColor, type Rgba } from './colors';
import {
  GENERIC_FONTS,
  THEME_TOKENS,
  type ThemeMode,
  type ThemeParams,
  type ThemeResult,
  type ThemeToken,
} from './protocol';

/** The CSS variables each token sets. */
export const TOKEN_VARIABLES: Record<ThemeToken, readonly string[]> = {
  background: ['--color-bg', '--bg-primary', '--cm-bg'],
  surface: ['--color-surface', '--bg-secondary', '--cm-gutter-bg'],
  text: ['--color-text', '--text-primary', '--cm-text'],
  textSecondary: ['--color-text-secondary', '--text-secondary'],
  border: ['--color-border', '--border-color', '--bg-tertiary'],
  primary: ['--color-primary', '--accent-color'],
  primaryHover: ['--color-primary-hover', '--accent-hover'],
  onPrimary: ['--color-on-primary'],
  error: ['--color-error'],
  warning: ['--color-warning', '--hl-warning'],
  success: ['--color-success'],
  cursor: ['--cm-cursor-color'],
  selection: ['--cm-selection-bg'],
  activeLine: ['--cm-active-line'],
  lineNumber: ['--cm-line-number'],
  syntaxTag: ['--cm-syntax-tag'],
  syntaxAttribute: ['--cm-syntax-attribute'],
  syntaxValue: ['--cm-syntax-value'],
  syntaxComment: ['--cm-syntax-comment'],
  syntaxBracket: ['--cm-syntax-bracket'],
  changed: ['--hl-changed'],
  changedBackground: ['--hl-changed-bg'],
  added: ['--hl-added'],
  addedBackground: ['--hl-added-bg'],
  removed: ['--hl-removed'],
  removedBackground: ['--hl-removed-bg'],
  info: ['--hl-info'],
  infoBackground: ['--hl-info-bg'],
  warningBackground: ['--hl-warning-bg'],
  current: ['--hl-current'],
  currentBackground: ['--hl-current-bg'],
};

/**
 * oXide's own colours, for the contrast check of a theme that sets only some
 * tokens. tests/embedTheme.test.ts keeps them equal to index.css / theme.ts.
 */
export const DEFAULT_COLORS: Record<ThemeMode, Partial<Record<ThemeToken, string>>> = {
  light: {
    background: '#ffffff',
    surface: '#f8f9fa',
    text: '#000000',
    textSecondary: '#555555',
    primary: '#4a6fa5',
    onPrimary: '#ffffff',
    syntaxTag: '#22863a',
    syntaxAttribute: '#6f42c1',
    syntaxValue: '#032f62',
    syntaxComment: '#6a737d',
    syntaxBracket: '#666666',
    changedBackground: '#d6efe4',
    addedBackground: '#dafbe1',
    removedBackground: '#ffe3e0',
    infoBackground: '#dfe9f8',
    warningBackground: '#fff1c9',
    currentBackground: '#ebe1f7',
  },
  dark: {
    background: '#1e1e1e',
    surface: '#252526',
    text: '#cccccc',
    textSecondary: '#858585',
    primary: '#569cd6',
    onPrimary: '#ffffff',
    syntaxTag: '#569cd6',
    syntaxAttribute: '#9cdcfe',
    syntaxValue: '#ce9178',
    syntaxComment: '#6a9955',
    syntaxBracket: '#808080',
    changedBackground: '#133a2f',
    addedBackground: '#12331b',
    removedBackground: '#4a1f1c',
    infoBackground: '#1b2f4d',
    warningBackground: '#40320c',
    currentBackground: '#3a2756',
  },
};

/** Text / background pairs the user has to be able to read. */
const CONTRAST_PAIRS: readonly [ThemeToken, ThemeToken][] = [
  ['text', 'background'],
  ['text', 'surface'],
  ['textSecondary', 'background'],
  ['textSecondary', 'surface'],
  ['onPrimary', 'primary'],
  ['lineNumber', 'surface'],
  ['syntaxTag', 'background'],
  ['syntaxAttribute', 'background'],
  ['syntaxValue', 'background'],
  ['syntaxComment', 'background'],
  ['syntaxBracket', 'background'],
  ['text', 'changedBackground'],
  ['text', 'addedBackground'],
  ['text', 'removedBackground'],
  ['text', 'infoBackground'],
  ['text', 'warningBackground'],
  ['text', 'currentBackground'],
];
export const MIN_CONTRAST = 4.5;

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };
const withAlpha = (c: Rgba, a: number): string => formatColor({ ...c, a });

type Colors = Partial<Record<ThemeToken, Rgba>>;

/** Everything a theme sets, as [CSS variable, value]. */
export function themeVariables(params: ThemeParams, colors: Colors): Map<string, string> {
  const out = new Map<string, string>();
  for (const token of THEME_TOKENS) {
    const color = colors[token];
    if (color) for (const name of TOKEN_VARIABLES[token]) out.set(name, formatColor(color));
  }
  const { text, textSecondary, primary, primaryHover, onPrimary, selection, lineNumber } = colors;
  // Derived, so that a theme with a few tokens still hangs together.
  if (text) {
    out.set('--color-hover', withAlpha(text, 0.07));
    out.set('--color-active', withAlpha(text, 0.12));
    if (!colors.activeLine) out.set('--cm-active-line', withAlpha(text, 0.05));
  }
  if (textSecondary) {
    out.set('--scrollbar-thumb', withAlpha(textSecondary, 0.4));
    out.set('--scrollbar-thumb-hover', withAlpha(textSecondary, 0.6));
  }
  if (primary) {
    out.set('--color-primary-rgb', `${primary.r}, ${primary.g}, ${primary.b}`);
    out.set('--color-focus-ring', withAlpha(primary, 0.45));
    if (!selection) out.set('--cm-selection-bg', withAlpha(primary, 0.28));
    if (!primaryHover) {
      const shade = formatColor(roundColor(blend({ ...(onPrimary ?? BLACK), a: 0.12 }, primary)));
      for (const name of TOKEN_VARIABLES.primaryHover) out.set(name, shade);
    }
  }
  // Line numbers are drawn at half strength; a colour the host chose is
  // drawn as it is.
  if (lineNumber) out.set('--cm-gutter-opacity', '1');
  const { ui, code } = params.fonts ?? {};
  if (ui?.length) out.set('--font-ui', fontStack(ui, 'sans-serif'));
  if (code?.length) out.set('--font-code', fontStack(code, 'monospace'));
  return out;
}

const roundColor = (c: Rgba): Rgba => ({
  r: Math.round(c.r),
  g: Math.round(c.g),
  b: Math.round(c.b),
  a: 1,
});

/** Names were checked by parseParams (letters, digits, space, - and _). */
export function fontStack(names: readonly string[], fallback: string): string {
  const list = names.map((n) => (GENERIC_FONTS.includes(n) ? n : `"${n}"`));
  if (!names.includes(fallback)) list.push(fallback);
  return list.join(', ');
}

/** The host's colours, with a readable text colour on `primary` if it gave none. */
export function themeColors(params: ThemeParams): { colors: Colors; ignored: string[] } {
  const colors: Colors = {};
  const ignored: string[] = [];
  for (const [name, value] of Object.entries(params.tokens ?? {})) {
    if (!(THEME_TOKENS as readonly string[]).includes(name)) {
      ignored.push(name);
      continue;
    }
    const color = value === undefined ? null : parseColor(value);
    if (color) colors[name as ThemeToken] = color;
  }
  if (colors.primary && !colors.onPrimary)
    colors.onPrimary =
      contrastRatio(WHITE, blend(colors.primary, WHITE)) >=
      contrastRatio(BLACK, blend(colors.primary, WHITE))
        ? WHITE
        : BLACK;
  return { colors, ignored };
}

/** Pairs the theme touches that fall under WCAG AA for normal text. */
export function lowContrastPairs(mode: ThemeMode, colors: Colors): ThemeResult['lowContrast'] {
  const own = (t: ThemeToken): Rgba | null => {
    const fallback = DEFAULT_COLORS[mode][t];
    return colors[t] ?? (fallback ? parseColor(fallback) : null);
  };
  const page = blend(own('background')!, mode === 'dark' ? BLACK : WHITE);
  const out: ThemeResult['lowContrast'] = [];
  for (const [fg, bg] of CONTRAST_PAIRS) {
    if (!colors[fg] && !colors[bg]) continue;
    const f = own(fg);
    const b = own(bg);
    if (!f || !b) continue;
    const ratio = contrastRatio(f, blend(b, page));
    if (ratio < MIN_CONTRAST)
      out.push({ foreground: fg, background: bg, ratio: Math.floor(ratio * 100) / 100 });
  }
  return out;
}

let applied = new Set<string>();

/** Apply the whole theme; what an earlier call set and this one does not is removed. */
export function applyHostTheme(
  params: ThemeParams,
  root: HTMLElement = document.documentElement,
): ThemeResult {
  if (params.mode === 'dark') root.setAttribute('data-theme', 'dark');
  else if (params.mode === 'light') root.removeAttribute('data-theme');
  const mode: ThemeMode = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const { colors, ignored } = themeColors(params);
  const variables = themeVariables(params, colors);
  for (const name of applied) if (!variables.has(name)) root.style.removeProperty(name);
  for (const [name, value] of variables) root.style.setProperty(name, value);
  applied = new Set(variables.keys());
  return {
    mode,
    applied: THEME_TOKENS.filter((t) => params.tokens?.[t] !== undefined),
    ignored,
    lowContrast: lowContrastPairs(mode, colors),
  };
}
