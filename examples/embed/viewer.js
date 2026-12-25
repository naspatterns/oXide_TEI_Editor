// The host side of the example viewer (index.html). Everything the editor
// does happens through the host helper; docs/embedding-workbench.md explains
// each step.
import { OxideEmbed, oxideEmbedUrl } from './oxide-embed-host.js';
import { BASE, DECISIONS, PENDING, SCHEMA, changedLines, withDecisions } from './sample.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
// The vendored embed build, served by this very site (npm run build:embed,
// copied to apps/oxide/); ?app=… for a copy elsewhere.
const appUrl = params.get('app') || './apps/oxide/index.html';
const lang = params.get('lang') === 'ko' ? 'ko' : 'en';

const demo = { editor: null, events: [], taken: [], theme: null, error: null, closed: 0 };
window.demo = demo; // what the tests look at

const iframe = $('editor');
// Starts as a bare read-only viewer, so nothing flashes before the first call.
iframe.src = oxideEmbedUrl(appUrl, { lang, mode: 'view', chrome: 'viewer' });

/** The host's CSS variables → the editor's tokens. Colours only. */
const TOKENS = {
  background: '--sheet',
  surface: '--page',
  text: '--ink',
  textSecondary: '--mute',
  border: '--line',
  primary: '--brand',
  changed: '--mark',
  changedBackground: '--mark-bg',
  warning: '--warn',
  // oXide's own bracket grey is a little weak on this page's dark sheet:
  // setTheme's answer (`lowContrast`) said so.
  syntaxBracket: '--mute',
  error: '--bad',
};
async function applyTheme(editor) {
  const style = getComputedStyle(document.documentElement);
  demo.theme = await editor.setTheme({
    mode: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    tokens: Object.fromEntries(
      Object.entries(TOKENS).map(([token, name]) => [token, style.getPropertyValue(name).trim()]),
    ),
    fonts: { ui: ['system-ui'], code: ['ui-monospace', 'Menlo'] },
  });
}

const TEXTS = { base: () => BASE, preview: withDecisions };
let tab = null;
/** The tab whose text is in the editor. */
let loaded = null;

function selectTab(name) {
  tab = name;
  for (const b of document.querySelectorAll('[role=tab]'))
    b.setAttribute('aria-selected', String(b.dataset.tab === name));
  $('list').hidden = name in TEXTS;
}

/** Put a tab's text in the editor (once: the edits of the shown text stay). */
async function showText(editor, name) {
  selectTab(name);
  if (loaded === name) return;
  loaded = name;
  const text = TEXTS[name]();
  await editor.load({
    text,
    name: `${name}.xml`,
    // Used whatever the files' own xml-model says (they name TEI Lite).
    schema: { relaxng: { text: SCHEMA, fileName: 'letters.rng' } },
  });
  // Lines count from 1 in the editor.
  const changed = [...changedLines(BASE, text)].map((i) => i + 1);
  await editor.setHighlights(changed.length ? [{ style: 'changed', lines: changed }] : []);
  iframe.style.visibility = 'visible';
  await showMode(editor, false);
}

function showList(items, onPick) {
  $('list').replaceChildren(
    ...items.map((item) => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.textContent = `Line ${item.line}: ${item.note}`;
      button.onclick = () => onPick(item);
      li.append(button);
      return li;
    }),
  );
}

async function showMode(editor, edit, unsaved) {
  const { mode, dirty } = await editor.setMode(edit ? 'edit' : 'view', { unsaved });
  $('mode').textContent = mode === 'edit' ? 'Done' : 'Edit';
  $('mode').setAttribute('aria-pressed', String(mode === 'edit'));
  $('take').hidden = !dirty;
  // The bare text while reading; the editor's tools while editing.
  await editor.setChrome(
    mode === 'edit' ? { preset: 'viewer', toolbar: true, statusBar: true } : { preset: 'viewer' },
  );
}

try {
  const editor = await OxideEmbed.connect(iframe);
  demo.editor = editor;
  $('status').textContent = `oXide ${editor.ready.appVersion}`;
  for (const name of editor.ready.events)
    editor.on(name, (data) => demo.events.push({ event: name, data }));

  editor.on('click', ({ line, path, highlights }) => {
    const where = path.map((e) => (e.xmlId ? `${e.name}#${e.xmlId}` : e.name)).join(' › ');
    const decision = highlights.includes('changed') && DECISIONS.find((d) => d.line === line);
    $('place').textContent = `Line ${line} — ${where}${decision ? ` — ${decision.note}` : ''}`;
  });
  editor.on('dirty', ({ dirty }) => ($('take').hidden = !dirty));
  editor.on('validation', (v) => {
    $('validation').dataset.valid = String(v.valid);
    $('validation').textContent = v.valid
      ? 'Valid against the project schema'
      : `${v.errorCount} error(s), ${v.warningCount} warning(s)`;
  });

  await applyTheme(editor);
  for (const b of document.querySelectorAll('[role=tab]'))
    b.onclick = async () => {
      const name = b.dataset.tab;
      if (name in TEXTS) return showText(editor, name);
      selectTab(name);
      showList(name === 'changes' ? DECISIONS : PENDING, async ({ line }) => {
        await showText(editor, 'preview');
        await editor.reveal({ line, select: true });
      });
    };

  $('mode').onclick = async () => {
    if ($('mode').getAttribute('aria-pressed') !== 'true') return showMode(editor, true);
    // Leaving edit mode with edits: what happens to them is the host's call.
    const { dirty } = await editor.getDocument();
    if (dirty) $('unsaved').hidden = false;
    else await showMode(editor, false);
  };
  for (const unsaved of ['keep', 'discard'])
    $(unsaved).onclick = async () => {
      $('unsaved').hidden = true;
      await showMode(editor, false, unsaved);
    };
  $('take').onclick = async () => {
    // oXide never saves: the host takes the text and says so.
    const doc = await editor.getDocument();
    demo.taken.push(doc);
    const { dirty } = await editor.markSaved(doc.revision);
    $('take').hidden = !dirty;
    $('status').textContent = `Took ${doc.text.length} characters (changed: ${doc.changed})`;
  };
  // Closing the dialog. A key press inside the iframe stays there: the editor
  // passes on an Escape it did not use itself as the `escape` event (0.11.1),
  // e.g. not the one that closes its completion list.
  const close = () => {
    if ($('viewer').hidden) return;
    $('viewer').hidden = true;
    $('reopen').hidden = false;
    $('reopen').focus();
    demo.closed += 1;
  };
  editor.on('escape', close);
  document.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  $('close').onclick = close;
  $('reopen').onclick = () => {
    $('reopen').hidden = true;
    $('viewer').hidden = false;
  };
  $('theme').onclick = async () => {
    const dark = document.documentElement.dataset.theme !== 'dark';
    if (dark) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    $('theme').setAttribute('aria-pressed', String(dark));
    await applyTheme(editor);
  };

  await showText(editor, 'preview');
  demo.ready = true;
} catch (err) {
  demo.error = String(err);
  $('status').textContent = `could not start the editor: ${err.message}`;
}
