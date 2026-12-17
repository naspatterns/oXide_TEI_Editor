// Example host for the oXide embedding protocol (v1). Copy
// dist-lib/embed-host.js next to this file as oxide-embed-host.js (the e2e
// test server builds it from src/embed/host.ts).
import { OxideEmbed, oxideEmbedUrl } from './oxide-embed-host.js';

// Without ?app=…: a page served from this machine embeds the local build
// (`npm run build && npm run preview` → http://localhost:4173/); anywhere
// else, the public site.
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const DEFAULT_APP = LOCAL_HOSTS.includes(location.hostname)
  ? 'http://localhost:4173/'
  : 'https://naspatterns.github.io/oXide_TEI_Editor/';

const VALID = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt><title>Embedded letter</title></titleStmt>
      <publicationStmt><p>Example</p></publicationStmt>
      <sourceDesc><p>Born digital</p></sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <p>Hello from the host page.</p>
    </body>
  </text>
</TEI>
`;
const INVALID = VALID.replace('<p>Hello from the host page.</p>', '<bogus>Not TEI</bogus>');

const $ = (id) => document.getElementById(id);
const log = (line) => {
  $('log').textContent = `${line}\n${$('log').textContent}`.slice(0, 4000);
};

// The app URL may be given as ?app=… (the e2e tests serve the app elsewhere).
const params = new URLSearchParams(location.search);
const appUrl = params.get('app') || DEFAULT_APP;
const iframe = $('editor');
iframe.src = oxideEmbedUrl(appUrl, { lang: params.get('lang') === 'ko' ? 'ko' : undefined });

// What the tests inspect.
const demo = { editor: null, events: [], saved: [], error: null };
window.demo = demo;

try {
  const editor = await OxideEmbed.connect(iframe);
  demo.editor = editor;
  $('status').textContent =
    `connected to ${editor.appOrigin} (protocol ${editor.ready.version}, oXide ${editor.ready.appVersion})`;

  for (const name of ['change', 'dirty', 'validation']) {
    editor.on(name, (data) => {
      demo.events.push({ event: name, data });
      if (name === 'validation') {
        $('validation').textContent =
          `${data.valid ? 'valid' : 'not valid'} — level ${data.checkingLevel}, ` +
          `${data.errorCount} error(s), ${data.warningCount} warning(s)`;
      }
      if (name === 'dirty' || name === 'change') $('dirty').textContent = String(data.dirty);
      log(`${name} ${data.revision ?? ''}`);
    });
  }
  // Save: the editor hands the text over; the host stores it, then confirms.
  editor.on('save', async ({ text, revision, name }) => {
    demo.events.push({ event: 'save', data: { revision, name, length: text.length } });
    demo.saved.push(text);
    $('saved').textContent = text;
    const { dirty } = await editor.markSaved(revision);
    $('dirty').textContent = String(dirty);
    log(`saved ${name} (${text.length} characters)`);
  });

  $('load-valid').onclick = () =>
    editor.load({ text: VALID, name: 'letter.xml', schema: { builtin: 'tei_lite' } });
  $('load-invalid').onclick = () =>
    editor.load({ text: INVALID, name: 'broken.xml', schema: { builtin: 'tei_lite' } });
  $('get-text').onclick = async () => log(`text: ${(await editor.getText()).text.length} chars`);
  $('reveal').onclick = () => editor.reveal(9, 7);
  let readOnly = false;
  $('read-only').onclick = () => editor.setReadOnly((readOnly = !readOnly));
  $('lang-ko').onclick = () => editor.setLanguage('ko');
  $('lang-en').onclick = () => editor.setLanguage('en');
} catch (err) {
  demo.error = String(err);
  $('status').textContent = `could not connect: ${err.message}`;
}
