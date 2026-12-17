# Embedding example

A host page that embeds the oXide TEI Editor in an iframe and drives it with
the embedding protocol (docs/embedding-protocol.md).

- `index.html` — the page (editor on the left, controls and event log on the right)
- `host-demo.js` — the host code
- `oxide-embed-host.js` — the host helper; NOT in this folder: copy
  `dist-lib/embed-host.js` (from `npm run build:lib`) here under that name.

Open `index.html?app=<editor URL>` from any web server. Without `?app=`, a page
served from this machine (localhost, 127.0.0.1) embeds the local build at
`http://localhost:4173/` (`npm run build && npm run preview`); anywhere else it
embeds the public site, which speaks the protocol from v0.10.0 on. The editor must be reachable from the page; the page must
have a real origin (`http(s)://…`, not `file://`).

To try it locally with no copying: `npm run build && npm run preview` (the
editor, :4173) and, in a second terminal, `node scripts/serveEmbedExample.mjs`
(this page on a second origin, http://127.0.0.1:4174/, building the helper
from `src/embed/host.ts` on the fly with Vite). The end-to-end tests do the
same.
