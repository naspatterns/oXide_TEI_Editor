# Embedding examples

Host pages that embed the oXide TEI Editor in an iframe and drive it with the
embedding protocol ([docs/embedding-protocol.md](../../docs/embedding-protocol.md)).
All texts are made up.

| page            | shows                                                                                                                                                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`    | A host app's XML dialog (`viewer.js`): tabs, marked changed lines, click → host, view/edit switch, light/dark theme, a host-supplied schema. Guide: [docs/embedding-workbench.md](../../docs/embedding-workbench.md). |
| `basic.html`    | One button for each basic call, and an event log (`host-demo.js`)                                                                                                                                                     |
| `validate.html` | The validator alone, without the editor (`validate.js`)                                                                                                                                                               |

To run them:

```bash
npm run build:embed && npm run build:embed:slim && npm run build:lib
node scripts/serveEmbedExample.mjs
```

and open http://127.0.0.1:4174/. The server also provides what a host app
would copy into its own site: the editor (`dist-embed/`) at `/apps/oxide/`, the
validator (`dist-lib/`) at `/validator/`, and the host helper at
`/oxide-embed-host.js`; the slim editor (`dist-embed-slim/`, 0.11.1) is at
`/apps/oxide-slim/`. The end-to-end tests use the same server.

In `index.html`, Escape closes the dialog also while the focus is in the
editor (the `escape` event, 0.11.1); "Open the XML dialog" brings it back.

`?app=<editor URL>` embeds another copy of the editor. `basic.html` uses
`http://localhost:4173/` by default when it is served from this machine
(`npm run build && npm run preview`), and the public site elsewhere. A host
page must have a real origin (`http(s)://…`, not `file://`).
