/**
 * Colours a host page may send for the theme (v0.11.0). Dependency-free.
 *
 * A strict whitelist: hex (#rgb, #rgba, #rrggbb, #rrggbbaa) and the numeric
 * functions rgb()/rgba()/hsl()/hsla(). Nothing else — no names, no var(), no
 * calc(), no url(). The value is PARSED to numbers and written out again, so
 * no byte of the host's string ever reaches a style sheet.
 */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  /** 0–1 */
  a: number;
}

/** Longest colour string looked at. */
export const MAX_COLOR_CHARS = 64;

const NUM = '[+-]?(?:\\d{1,4}(?:\\.\\d{1,6})?|\\.\\d{1,6})';
const ALPHA = `${NUM}%?`;
const RGB_COMMA = new RegExp(
  `^rgba?\\(\\s*(${NUM}%?)\\s*,\\s*(${NUM}%?)\\s*,\\s*(${NUM}%?)\\s*(?:,\\s*(${ALPHA})\\s*)?\\)$`,
);
const RGB_SPACE = new RegExp(
  `^rgba?\\(\\s*(${NUM}%?)\\s+(${NUM}%?)\\s+(${NUM}%?)\\s*(?:/\\s*(${ALPHA})\\s*)?\\)$`,
);
const HSL_COMMA = new RegExp(
  `^hsla?\\(\\s*(${NUM})(?:deg)?\\s*,\\s*(${NUM})%\\s*,\\s*(${NUM})%\\s*(?:,\\s*(${ALPHA})\\s*)?\\)$`,
);
const HSL_SPACE = new RegExp(
  `^hsla?\\(\\s*(${NUM})(?:deg)?\\s+(${NUM})%\\s+(${NUM})%\\s*(?:/\\s*(${ALPHA})\\s*)?\\)$`,
);

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
const channel = (s: string) =>
  Math.round(clamp(s.endsWith('%') ? (parseFloat(s) / 100) * 255 : parseFloat(s), 255));
const alpha = (s: string | undefined) =>
  s === undefined
    ? 1
    : Math.round(clamp(s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s), 1) * 1000) / 1000;

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 100) / 100;
  const light = clamp(l, 100) / 100;
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const v = light - sat * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255);
  };
  return [f(0), f(8), f(4)];
}

/** The colour, or null when the text is not one of the accepted forms. */
export function parseColor(text: string): Rgba | null {
  if (text.length > MAX_COLOR_CHARS) return null;
  const s = text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    const at = (i: number) => parseInt(full.slice(i, i + 2), 16);
    const a = full.length === 8 ? Math.round((at(6) / 255) * 1000) / 1000 : 1;
    return { r: at(0), g: at(2), b: at(4), a };
  }
  const rgb = RGB_COMMA.exec(s) ?? RGB_SPACE.exec(s);
  if (rgb)
    return { r: channel(rgb[1]!), g: channel(rgb[2]!), b: channel(rgb[3]!), a: alpha(rgb[4]) };
  const hsl = HSL_COMMA.exec(s) ?? HSL_SPACE.exec(s);
  if (hsl) {
    const [r, g, b] = hslToRgb(parseFloat(hsl[1]!), parseFloat(hsl[2]!), parseFloat(hsl[3]!));
    return { r, g, b, a: alpha(hsl[4]) };
  }
  return null;
}

/** Canonical CSS text: `#rrggbb`, or `rgba(r, g, b, a)` when translucent. */
export function formatColor({ r, g, b, a }: Rgba): string {
  if (a < 1) return `rgba(${r}, ${g}, ${b}, ${a})`;
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

/** `top` painted over an opaque `under`. */
export function blend(top: Rgba, under: Rgba): Rgba {
  const mix = (t: number, u: number) => t * top.a + u * (1 - top.a);
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b), a: 1 };
}

function luminance({ r, g, b }: Rgba): number {
  const lin = (n: number) => {
    const c = n / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio (1–21) of text `fg` on an opaque `bg`. */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const a = luminance(blend(fg, bg));
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
