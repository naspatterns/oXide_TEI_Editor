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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EmbedChannel, type MethodHandlers } from './channel';
import { validationData } from './diagnostics';
import {
  setEmbedReadOnly,
  setHostSaveHandler,
  setLintListener,
  useEmbedReadOnly,
} from './embedMode';
import { ProtocolError } from './protocol';
import { useEditor } from '../store/useEditor';
import { useActiveSchema } from '../hooks/useActiveSchema';
import {
  HostLoadError,
  useSchemaIntake,
  type HostDocumentInput,
} from '../components/SchemaIntake/useSchemaIntake';
import { useToast } from '../components/Toast/useToast';
import { contentFingerprint } from '../utils/contentFingerprint';
import { safeDocumentName } from '../utils/safeName';
import { setLocale, useT } from '../i18n/i18n';
import './EmbedController.css';

/** Debounce of `change` and `validation` events. */
export const EVENT_DEBOUNCE_MS = 300;
/** Saves the host has not confirmed yet, newest kept. */
const MAX_PENDING_SAVES = 16;

export default function EmbedController() {
  const { multiTabState, closeTab, requestReveal, applySaveResult } = useEditor();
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
  const pendingSaves = useRef(new Map<string, { docId: string; text: string; name: string }>());
  const channelRef = useRef<EmbedChannel | null>(null);

  const handlers = useMemo<MethodHandlers>(
    () => ({
      load: async (params) => {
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
        if (params.readOnly !== undefined) setEmbedReadOnly(params.readOnly);
        return { revision: contentFingerprint(params.text), schemaId: opened.schemaId };
      },
      getText: () => {
        const doc = latest.current.activeDoc;
        if (!doc) throw new ProtocolError('no-document', 'No document is open');
        return { text: doc.content, revision: contentFingerprint(doc.content), dirty: doc.isDirty };
      },
      getValidation: () => {
        const { activeDoc: doc, schema: current } = latest.current;
        if (!doc || doc.isValidating) return null;
        return validationData(doc.content, contentFingerprint(doc.content), doc.errors, current);
      },
      reveal: ({ line, column }) => {
        const doc = latest.current.activeDoc;
        if (!doc) throw new ProtocolError('no-document', 'No document is open');
        requestReveal({ docId: doc.id }, line, column);
        return {};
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
        const pending = pendingSaves.current.get(revision);
        if (!pending)
          throw new ProtocolError('unknown-revision', 'No save with this revision is pending');
        pendingSaves.current.delete(revision);
        // Clean only if the text is still what was saved (typing went on).
        applySaveResult(pending.docId, {
          fileName: pending.name,
          fileHandle: null,
          savedContent: pending.text,
        });
        const doc = latest.current.multiTabState.openDocuments.find((d) => d.id === pending.docId);
        return { dirty: doc ? doc.content !== pending.text : false };
      },
    }),
    [loadHostDocument, closeTab, requestReveal, applySaveResult],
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
    const pending = pendingSaves.current;
    pending.delete(revision);
    pending.set(revision, { docId: doc.id, text: doc.content, name: doc.fileName });
    while (pending.size > MAX_PENDING_SAVES) pending.delete(pending.keys().next().value as string);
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
          validationData(text, contentFingerprint(text), errors, latest.current.schema),
        );
      }, EVENT_DEBOUNCE_MS);
    });
    return () => {
      clearTimeout(timer);
      setLintListener(null);
    };
  }, [origin]);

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
      {readOnly && (
        <span className="embed-banner-badge" data-testid="embed-read-only">
          {t('embed.readOnly')}
        </span>
      )}
    </div>
  );
}
