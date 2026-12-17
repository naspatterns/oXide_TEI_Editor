#!/usr/bin/env node
/**
 * Serves examples/embed/ as a host page on a SECOND origin (v0.10.0), for the
 * embedding e2e tests and for trying the example by hand:
 *
 *   node scripts/serveEmbedExample.mjs --port 4174
 *   → http://127.0.0.1:4174/?app=http://localhost:4173/
 *
 * `/oxide-embed-host.js` is the host helper, bundled from src/embed/host.ts
 * on request with Vite's build API (Vite is a declared dev dependency;
 * v0.10.1 — esbuild was imported directly before, which is only a
 * transitive dependency), so the example always uses the current source.
 * Static files only; GET/HEAD; nothing outside the example folder is served.
 *
 * Without ?app=…, a page served from this machine embeds the local build at
 * http://localhost:4173/ (`npm run build && npm run preview`).
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const exampleDir = join(root, 'examples', 'embed');
const portArg = process.argv.indexOf('--port');
const port = Number(portArg !== -1 ? process.argv[portArg + 1] : process.env.PORT || 4174);
const host = process.env.HOST || '127.0.0.1';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

async function helper() {
  const result = await build({
    configFile: false,
    root,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      target: 'es2022',
      lib: { entry: join(root, 'src', 'embed', 'host.ts'), formats: ['es'], fileName: 'host' },
    },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
  return outputs.find((o) => o.type === 'chunk' && o.isEntry).code;
}

createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let body;
    let type;
    if (path === '/oxide-embed-host.js') {
      body = await helper();
      type = TYPES['.js'];
    } else {
      const file = normalize(join(exampleDir, path === '/' ? 'index.html' : path));
      if (!file.startsWith(exampleDir + sep)) {
        res.writeHead(403).end();
        return;
      }
      body = await readFile(file);
      type = TYPES[extname(file)] ?? 'application/octet-stream';
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(port, host, () => {
  console.log(`Embedding example: http://${host}:${port}/`);
});
