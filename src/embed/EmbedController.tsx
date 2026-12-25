/**
 * Embed mode's bridge between the host page and the editor (v0.10.0). Loaded
 * lazily — only `?embed=1` pages fetch this chunk. Renders the strip that
 * says which origin controls the editor.
 *
 * Everything the host can get back is either what it supplied or what the
 * user typed in this embedded session: the embedded session never has other
 * documents (no storage is read, the file pickers, workspace, new-document
 * commands and recovery are off), and `load` replaces the document.
 */
import { Text } from '@codemirror/state';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EmbedChannel, type MethodHandlers } from './channel';
import { validationData } from './diagnostics';
import {
  FULL_CHROME,
  VIEWER_CHROME,
  bannerMayBeHidden,
  getEmbedChrome,
  getEmbedReadOnly,
  setEmbedChrome,
  setEmbedEditorExtension,
  setEmbedReadOnly,
  setHostSaveHandler,
  setHostThemed,
  editorKeyOf,
  setLintListener,
  useEmbedChrome,
  useEmbedReadOnly,
} from './embedMode';
import {
  EditorBridge,
  clickData,
  cursorData,
  hostTextOnScreen,
  placeOf,
  resolveTarget,
} from './editorBridge';
import { applyHostTheme } from './hostTheme';
import { forwardUnclaimedEscape } from './escapeKey';
import { openDialogCount } from '../hooks/useDialogFocus';
import { CHROME_PARTS, ProtocolError, type CursorData, type EmbedModeName } from './protocol';
import { useEditor } from '../store/useEditor';
import { useActiveSchema } from '../hooks/useActiveSchema';
import {
  HostLoadError,
  useSchemaIntake,
  type HostDocumentInput,
} from '../components/SchemaIntake/useSchemaIntake';
import { useToast } from '../components/Toast/useToast';
import { setExpectationReader } from '../schema/relaxng';
import { createExpectationReader } from '../schema/relaxng/expectations';
import { contentFingerprint } from '../utils/contentFingerprint';
import { safeDocumentName } from '../utils/safeName';
import { setLocale, useT } from '../i18n/i18n';
import './EmbedController.css';

// The host gets the complete lists of what the grammar expected (v0.12.0).
setExpectationReader(createExpectationReader);

/** Debounce of `change` and `validation` events. */
export const EVENT_DEBOUNCE_MS = 300;
/** Texts handed to the host that it has not confirmed yet, newest kept. */
const MAX_PENDING_SAVES = 16;
/** How long a request waits for the document of a `load` to be on screen. */
const DOCUMENT_WAIT_MS = 10_000;

/** What the host loaded, for getDocument and `setMode({ unsaved: 'discard' })`. */
interface HostText {
  docId: string;
  /** Fingerprint of the text of `load`. */
  revision: string;
  /** That text with LF line ends (the editor writes LF once it is edited). */
  normalized: string;
  /** What "discard" goes back to: the loaded text, or the last confirmed save. */
  clean: string;
}

interface HandedText {
  docId: string;
  text: string;
  name: string;
}
/** Remember a text the host was given, so that it can confirm it (markSaved). */
function remember(texts: Map<string, HandedText>, revision: string, handed: HandedText): void {
  texts.delete(revision);
  texts.set(revision, handed);
  while (texts.size > MAX_PENDING_SAVES) texts.delete(texts.keys().next().value as string);
}

const lf = (text: string) => (text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text);
const modeName = (): EmbedModeName => (getEmbedReadOnly() ? 'view' : 'edit');

async function waitUntil(done: () => boolean, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > end) return false;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return true;
}

export default function EmbedController() {
  const { multiTabState, closeTab, applySaveResult, resetTabContent, requestReveal } = useEditor();
  const schema = useActiveSchema();
  const { loadHostDocument } = useSchemaIntake();
  const toast = useToast();
  const t = useT();
  const readOnly = useEmbedReadOnly();
  const [origin, setOrigin] = useState<string | null>(null);
  const framed = typeof window !== 'undefined' && window.parent !== window;

  const activeDoc =
    multiTabState.openDocuments.find((d) => d.id === multiTabState.activeDocumentId) ?? null;

  // Latest state for the protocol handlers (the channel lives for the page).
  const latest = useRef({ multiTabState, activeDoc, schema });
  useEffect(() => {
    latest.current = { multiTabState, activeDoc, schema };
  });
  const pendingSaves = useRef(new Map<string, HandedText>());
  // Taken with getDocument (a host's own button). Apart from the saves, so
  // that a host asking often does not push a save out.
  const takenTexts = useRef(new Map<string, HandedText>());
  const channelRef = useRef<EmbedChannel | null>(null);
  const chrome = useEmbedChrome();
  const hostText = useRef<HostText | null>(null);
  // Loads run one after the other (the last one asked for is what stays);
  // requests about the document wait for the loads sent before them, so a
  // host need not await `load` before the next call.
  const loading = useRef<Promise<unknown>>(Promise.resolve());

  // The text view: highlights, cursor and click events (v0.11.0).
  const [bridge] = useState(() => new EditorBridge());

  /** The document a request is about, once earlier loads are on screen. */
  const settledDocument = useCallback(async () => {
    await loading.current;
    const expected = hostText.current?.docId;
    if (expected)
      await waitUntil(() => latest.current.activeDoc?.id === expected, DOCUMENT_WAIT_MS);
    return latest.current.activeDoc;
  }, []);
  const requireDocument = useCallback(async () => {
    const doc = await settledDocument();
    if (!doc) throw new ProtocolError('no-document', 'No document is open');
    return doc;
  }, [settledDocument]);
  /** The text view of the document, and the host's version of its text. */
  const shownText = useCallback(async () => {
    const view = await bridge.viewFor(editorKeyOf(await requireDocument()));
    const text = hostTextOnScreen(view.state, latest.current.activeDoc?.content ?? '');
    return { view, text };
  }, [bridge, requireDocument]);

  const handlers = useMemo<MethodHandlers>(
    () => ({
      load: (params) => {
        const run = async () => {
          const input: HostDocumentInput = {
            text: params.text,
            name: safeDocumentName(params.name, 'document.xml'),
            ...(params.schema ? { schema: params.schema } : {}),
            ...(params.schematron ? { schematron: params.schematron } : {}),
          };
          let opened: { id: string; schemaId: string | null };
          try {
            opened = await loadHostDocument(input);
          } catch (err) {
            if (err instanceof HostLoadError)
              throw new ProtocolError(
                err.kind === 'schema' ? 'schema-error' : 'schematron-error',
                err.message,
              );
            throw err;
          }
          // The new document replaces what was there: one document per session.
          for (const doc of latest.current.multiTabState.openDocuments)
            if (doc.id !== opened.id) closeTab(doc.id);
          pendingSaves.current.clear();
          takenTexts.current.clear();
          bridge.forgetHighlights();
          const revision = contentFingerprint(params.text);
          hostText.current = {
            docId: opened.id,
            revision,
            normalized: lf(params.text),
            clean: params.text,
          };
          if (params.readOnly !== undefined) setEmbedReadOnly(params.readOnly);
          return { revision, schemaId: opened.schemaId };
        };
        const result = loading.current.then(run);
        loading.current = result.catch(() => undefined);
        return result;
      },
      getText: async () => {
        const doc = await requireDocument();
        return { text: doc.content, revision: contentFingerprint(doc.content), dirty: doc.isDirty };
      },
      getDocument: async () => {
        const doc = await requireDocument();
        const loaded = hostText.current;
        if (!loaded) throw new ProtocolError('no-document', 'No document was loaded');
        const revision = contentFingerprint(doc.content);
        remember(takenTexts.current, revision, {
          docId: doc.id,
          text: doc.content,
          name: doc.fileName,
        });
        return {
          text: doc.content,
          revision,
          originalRevision: loaded.revision,
          changed: lf(doc.content) !== loaded.normalized,
          dirty: doc.isDirty,
          mode: modeName(),
          name: doc.fileName,
        };
      },
      getValidation: async () => {
        const doc = await settledDocument();
        if (!doc || doc.isValidating) return null;
        return validationData(
          doc.content,
          contentFingerprint(doc.content),
          doc.errors,
          latest.current.schema,
          doc.schemaSource,
        );
      },
      reveal: async (target) => {
        const doc = await requireDocument();
        // A plain line: the app's own reveal request (as in v0.10.0).
        if (target.line !== undefined && !target.select && target.focus !== false) {
          requestReveal({ docId: doc.id }, target.line, target.column);
          const text = Text.of(lf(doc.content).split('\n'));
          return placeOf(text, resolveTarget(text, doc.content, target)!.from, doc.content);
        }
        const { view, text } = await shownText();
        return bridge.reveal(view, text, target);
      },
      setHighlights: async ({ highlights, append }) => {
        const { view, text } = await shownText();
        return bridge.setHighlights(view, text, highlights, append ?? false);
      },
      setMode: async ({ mode, unsaved }) => {
        // First: nothing can be typed while the edits are being discarded.
        await loading.current;
        if (mode === 'view') setEmbedReadOnly(true);
        let doc = await settledDocument();
        const loaded = hostText.current;
        const discarded =
          unsaved === 'discard' && !!doc?.isDirty && !!loaded && loaded.docId === doc.id;
        if (discarded && doc && loaded) {
          const version = doc.documentVersion;
          resetTabContent(doc.id, loaded.clean);
          await waitUntil(
            () => latest.current.activeDoc?.documentVersion !== version,
            DOCUMENT_WAIT_MS,
          );
          doc = latest.current.activeDoc;
        }
        if (mode === 'edit') setEmbedReadOnly(false);
        return {
          mode: modeName(),
          dirty: doc?.isDirty ?? false,
          revision: doc ? contentFingerprint(doc.content) : null,
          discarded,
        };
      },
      setChrome: (params) => {
        const base =
          params.preset === 'full'
            ? FULL_CHROME
            : params.preset === 'viewer'
              ? VIEWER_CHROME
              : getEmbedChrome();
        const next = { ...base };
        for (const part of CHROME_PARTS) next[part] = params[part] ?? next[part];
        // Another origin cannot hide who controls the editor.
        if (!next.banner && !bannerMayBeHidden()) next.banner = true;
        setEmbedChrome(next);
        return next;
      },
      setTheme: (params) => {
        setHostThemed(true);
        return applyHostTheme(params);
      },
      setReadOnly: ({ readOnly: value }) => {
        setEmbedReadOnly(value);
        return {};
      },
      setLanguage: ({ locale }) => {
        // For this page only (and nothing is stored in embed mode anyway).
        setLocale(locale, { persist: false });
        return {};
      },
      markSaved: ({ revision }) => {
        const pending = pendingSaves.current.get(revision) ?? takenTexts.current.get(revision);
        if (!pending)
          throw new ProtocolError('unknown-revision', 'No text with this revision was handed over');
        pendingSaves.current.delete(revision);
        takenTexts.current.delete(revision);
        // Clean only if the text is still what was saved (typing went on).
        applySaveResult(pending.docId, {
          fileName: pending.name,
          fileHandle: null,
          savedContent: pending.text,
        });
        // "Discard" goes back to what the host has now.
        if (hostText.current?.docId === pending.docId) hostText.current.clean = pending.text;
        const doc = latest.current.multiTabState.openDocuments.find((d) => d.id === pending.docId);
        return { dirty: doc ? doc.content !== pending.text : false };
      },
    }),
    [
      loadHostDocument,
      closeTab,
      requestReveal,
      applySaveResult,
      resetTabContent,
      bridge,
      settledDocument,
      requireDocument,
      shownText,
    ],
  );

  useEffect(() => {
    const channel = new EmbedChannel(window, {
      appVersion: __APP_VERSION__,
      handlers,
      onConnected: setOrigin,
    });
    channelRef.current = channel;
    return () => {
      channel.dispose();
      channelRef.current = null;
    };
  }, [handlers]);

  // Save → the host (registered once connected).
  const hostSave = useCallback((): boolean => {
    const channel = channelRef.current;
    const doc = latest.current.activeDoc;
    if (!channel?.connectedOrigin || !doc) return false;
    const revision = contentFingerprint(doc.content);
    remember(pendingSaves.current, revision, {
      docId: doc.id,
      text: doc.content,
      name: doc.fileName,
    });
    return channel.emit('save', { revision, text: doc.content, name: doc.fileName });
  }, []);
  useEffect(() => {
    if (!origin) return;
    setHostSaveHandler(() => {
      const sent = hostSave();
      if (sent) toast.info(t('embed.savedToHost'), 2500);
      return sent;
    });
    return () => setHostSaveHandler(null);
  }, [origin, hostSave, toast, t]);

  // ─── Events ───
  const content = activeDoc?.content;
  const dirty = activeDoc?.isDirty ?? false;
  const lastDirty = useRef<boolean | null>(null);
  useEffect(() => {
    if (!origin || content === undefined) return;
    if (lastDirty.current !== null && lastDirty.current !== dirty)
      channelRef.current?.emit('dirty', { dirty, revision: contentFingerprint(content) });
    lastDirty.current = dirty;
  }, [origin, dirty, content]);

  const lastSentRevision = useRef<string | null>(null);
  useEffect(() => {
    if (!origin || content === undefined) return;
    const timer = setTimeout(() => {
      const revision = contentFingerprint(content);
      if (revision === lastSentRevision.current) return;
      lastSentRevision.current = revision;
      channelRef.current?.emit('change', {
        revision,
        text: content,
        length: content.length,
        dirty: latest.current.activeDoc?.isDirty ?? false,
      });
    }, EVENT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [origin, content]);

  // Validation: every lint pass of the active document, with the text it
  // checked, debounced (a pass after a schema finished loading counts too).
  useEffect(() => {
    if (!origin) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLintListener((docId, errors, text) => {
      if (docId !== latest.current.activeDoc?.id) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        channelRef.current?.emit(
          'validation',
          validationData(
            text,
            contentFingerprint(text),
            errors,
            latest.current.schema,
            latest.current.activeDoc?.schemaSource,
          ),
        );
      }, EVENT_DEBOUNCE_MS);
    });
    return () => {
      clearTimeout(timer);
      setLintListener(null);
    };
  }, [origin]);

  // Escape nothing in the editor used → the host (v0.11.1).
  useEffect(() => {
    const forwarding = forwardUnclaimedEscape(window, openDialogCount, () => {
      channelRef.current?.emit('escape', {});
    });
    return () => forwarding.dispose();
  }, []);

  // The text view's events, and its highlights (v0.11.0).
  useEffect(() => {
    let last = '';
    const isShown = (docKey: string) => {
      const doc = latest.current.activeDoc;
      return !!doc && editorKeyOf(doc) === docKey;
    };
    const hostContent = () => latest.current.activeDoc?.content ?? '';
    bridge.listen({
      cursor: (view, docKey) => {
        if (!channelRef.current?.connectedOrigin || !isShown(docKey)) return;
        const data: CursorData = cursorData(view.state, hostContent());
        const { revision, offset, selection } = data;
        const key = [docKey, revision, offset, selection.from, selection.to].join();
        if (key === last) return;
        last = key;
        channelRef.current.emit('cursor', data);
      },
      click: (view, docKey, pos) => {
        if (!channelRef.current?.connectedOrigin || !isShown(docKey)) return;
        channelRef.current.emit('click', clickData(view.state, hostContent(), pos));
      },
    });
    setEmbedEditorExtension(bridge.extension);
    return () => {
      bridge.listen(null);
      setEmbedEditorExtension(null);
    };
  }, [bridge]);

  if (!chrome.banner) return null;
  return (
    <div
      className={`embed-banner${origin ? ' embed-banner-connected' : ''}`}
      role="status"
      data-testid="embed-banner"
      data-origin={origin ?? ''}
    >
      <span className="embed-banner-text">
        {origin
          ? t('embed.controlledBy', origin)
          : framed
            ? t('embed.waiting')
            : t('embed.notFramed')}
      </span>
      {origin && <span className="embed-banner-note">{t('embed.storageNote')}</span>}
      {readOnly ? (
        <span className="embed-banner-badge" data-testid="embed-read-only">
          {t('embed.readOnly')}
        </span>
      ) : (
        origin && (
          <span className="embed-banner-badge" data-testid="embed-editing" data-dirty={dirty}>
            {t('embed.editing', dirty)}
          </span>
        )
      )}
    </div>
  );
}
