/**
 * Turning command-line inputs into files (v0.9.0): plain files, directories
 * (every *.xml / *.tei below them) and glob patterns, expanded here so they
 * work the same in every shell — Windows' cmd.exe expands nothing.
 *
 * Globs: `*` and `?` within one path segment (not matching a leading dot),
 * `**` for any number of folders, `[abc]` / `[!abc]` / `[a-z]`, `{a,b}`.
 * On Windows both `\` and `/` separate segments; elsewhere `\` escapes the
 * next character.
 */
import { readdirSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

export interface FoundFile {
  /** How the file is shown in reports: relative to the cwd, '/'-separated. */
  display: string;
  /** Absolute path, for reading. */
  absolute: string;
}

export class InputError extends Error {}

const DOCUMENT_EXTENSIONS = /\.(xml|tei)$/i;
const SKIPPED_DIRS = new Set(['node_modules']);

/** True when the argument holds glob syntax. */
export function hasGlobMagic(pattern: string, windows = sep === '\\'): boolean {
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\' && !windows) {
      i++;
      continue;
    }
    if (c === '*' || c === '?' || c === '[' || c === '{') return true;
  }
  return false;
}

/** `a{b,c}d` → ['abd', 'acd'] (nested braces too). */
export function expandBraces(pattern: string): string[] {
  let depth = 0;
  let open = -1;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '{') {
      if (depth === 0) open = i;
      depth++;
    } else if (c === '}' && depth > 0) {
      depth--;
      if (depth === 0) {
        const body = pattern.slice(open + 1, i);
        const parts: string[] = [];
        let d = 0;
        let start = 0;
        for (let k = 0; k < body.length; k++) {
          if (body[k] === '{') d++;
          else if (body[k] === '}') d--;
          else if (body[k] === ',' && d === 0) {
            parts.push(body.slice(start, k));
            start = k + 1;
          }
        }
        parts.push(body.slice(start));
        if (parts.length === 1) continue; // "{x}" is literal
        const head = pattern.slice(0, open);
        const tails = expandBraces(pattern.slice(i + 1));
        return parts.flatMap((p) => expandBraces(head + p).flatMap((h) => tails.map((t) => h + t)));
      }
    }
  }
  return [pattern];
}

/** One path segment pattern → RegExp (whole segment). */
export function segmentRegExp(segment: string, windows = sep === '\\'): RegExp {
  let re = '';
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i];
    if (c === '\\' && !windows && i + 1 < segment.length) {
      re += escapeRe(segment[++i]);
    } else if (c === '*') {
      re += i === 0 ? '(?!\\.)[^/]*' : '[^/]*';
    } else if (c === '?') {
      re += i === 0 ? '(?!\\.)[^/]' : '[^/]';
    } else if (c === '[') {
      const end = segment.indexOf(']', i + 2);
      if (end === -1) {
        re += '\\[';
        continue;
      }
      let body = segment.slice(i + 1, end);
      const negate = body.startsWith('!') || body.startsWith('^');
      if (negate) body = body.slice(1);
      re += `[${negate ? '^' : ''}${body.replace(/[\\\]^]/g, '\\$&')}]`;
      i = end;
    } else {
      re += escapeRe(c);
    }
  }
  return new RegExp(`^${re}$`, windows ? 'i' : '');
}

function escapeRe(c: string): string {
  return c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

function splitSegments(pattern: string, windows: boolean): string[] {
  return pattern.split(windows ? /[\\/]/ : /\//);
}

/** Every file matching a glob pattern (absolute paths, sorted). */
export function expandGlob(pattern: string, cwd: string, windows = sep === '\\'): string[] {
  const out = new Set<string>();
  for (const expanded of expandBraces(pattern)) {
    const absolutePattern = isAbsolute(expanded);
    const segments = splitSegments(expanded, windows);
    // The literal leading part is where the walk starts.
    let k = 0;
    while (k < segments.length - 1 && !hasGlobMagic(segments[k], windows)) k++;
    const literal = segments.slice(0, k);
    let base: string;
    if (absolutePattern) {
      const separator = windows ? '\\' : '/';
      base = literal.join(separator);
      // "/" or "C:" alone: the root of that drive.
      if (base === '' || (windows && /^[a-z]:$/i.test(base))) base += separator;
    } else {
      base = resolve(cwd, ...literal);
    }
    walk(base, segments.slice(k), windows, out);
  }
  return [...out].sort();
}

function listDir(dir: string): { name: string; dir: boolean; file: boolean }[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).map((d) => {
      let isDir = d.isDirectory();
      let isFile = d.isFile();
      if (d.isSymbolicLink()) {
        try {
          const st = statSync(join(dir, d.name));
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          // dangling link
        }
      }
      return { name: d.name, dir: isDir, file: isFile };
    });
  } catch {
    return [];
  }
}

function walk(dir: string, rest: string[], windows: boolean, out: Set<string>): void {
  if (rest.length === 0) return;
  const [head, ...tail] = rest;
  if (head === '**') {
    // Zero folders…
    walk(dir, tail, windows, out);
    // …or one more (never into dot-folders: like the shells).
    for (const e of listDir(dir))
      if (e.dir && !e.name.startsWith('.')) walk(join(dir, e.name), rest, windows, out);
    return;
  }
  if (!hasGlobMagic(head, windows)) {
    const name = windows ? head : head.replace(/\\(.)/g, '$1');
    const target = join(dir, name);
    if (tail.length === 0) {
      if (isFile(target)) out.add(target);
    } else walk(target, tail, windows, out);
    return;
  }
  const re = segmentRegExp(head, windows);
  for (const e of listDir(dir)) {
    if (!re.test(e.name)) continue;
    const target = join(dir, e.name);
    if (tail.length === 0) {
      if (e.file) out.add(target);
    } else if (e.dir) walk(target, tail, windows, out);
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Every document file below a folder (sorted; dot-folders and node_modules skipped). */
export function filesInDirectory(dir: string): string[] {
  const out: string[] = [];
  const visit = (d: string) => {
    const entries = listDir(d).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = join(d, e.name);
      if (e.dir) {
        if (!SKIPPED_DIRS.has(e.name)) visit(p);
      } else if (e.file && DOCUMENT_EXTENSIONS.test(e.name)) out.push(p);
    }
  };
  visit(dir);
  return out;
}

/** How a path is shown: relative to cwd, '/'-separated (absolute on another drive). */
export function displayPath(absolutePath: string, cwd: string): string {
  const rel = relative(cwd, absolutePath);
  const shown = rel === '' ? absolutePath : isAbsolute(rel) ? absolutePath : rel;
  return shown.split(sep).join('/');
}

/**
 * Expand the inputs: each in turn, its files sorted, duplicates dropped
 * (first occurrence kept). Throws InputError for an input that names nothing.
 */
export function discoverFiles(inputs: readonly string[], cwd: string): FoundFile[] {
  const seen = new Set<string>();
  const found: FoundFile[] = [];
  const add = (abs: string) => {
    const key = sep === '\\' ? abs.toLowerCase() : abs;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ absolute: abs, display: displayPath(abs, cwd) });
  };
  for (const input of inputs) {
    const abs = resolve(cwd, input);
    let st: ReturnType<typeof statSync> | null;
    try {
      st = statSync(abs);
    } catch {
      st = null;
    }
    if (st?.isFile()) add(abs);
    else if (st?.isDirectory()) {
      const files = filesInDirectory(abs);
      if (files.length === 0)
        throw new InputError(`${input}: no .xml or .tei files in this folder`);
      files.forEach(add);
    } else if (hasGlobMagic(input)) {
      const files = expandGlob(input, cwd);
      if (files.length === 0) throw new InputError(`${input}: no file matches this pattern`);
      files.forEach(add);
    } else {
      throw new InputError(`${input}: no such file or folder`);
    }
  }
  return found;
}
