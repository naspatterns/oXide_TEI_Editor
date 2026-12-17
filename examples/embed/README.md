# Embedding example

A host page that embeds the oXide TEI Editor in an iframe and drives it with
the embedding protocol (docs/embedding-protocol.md).

- `index.html` — the page (editor on the left, controls and event log on the right)
- `host-demo.js` — the host code
- `oxide-embed-host.js` — the host helper; NOT in this folder: copy
  `dist-lib/embed-host.js` (from `npm run build:lib`) here under that name.

Open `index.html?app=<editor URL>` from any web server (the default editor URL
is the public site, which speaks the protocol from v0.10.0 on). The editor must be reachable from the page; the page must
have a real origin (`http(s)://…`, not `file://`).

The end-to-end tests serve this folder from a second origin with
`node scripts/serveEmbedExample.mjs --port 4174`, which builds the helper from
`src/embed/host.ts` on the fly.
