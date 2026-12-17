/**
 * Applies what the app was launched with (v0.10.0): URL parameters, a
 * document in the URL fragment, files handed over by the OS — and offers
 * "Copy link to this document". Used once, by App's EditorLayout.
 *
 * Nothing here replaces, closes or saves over an open document: a linked
 * document opens in a NEW, dirty tab through SchemaIntake (so the leave-page
 * prompt, autosave and recovery cover it); launched files go through
 * SchemaIntake.openFileHandle. In embed mode only the language and view
 * parameters apply — the host supplies documents.
 *
 * Only the parameter parsing is in the main bundle; the rest (fragment
 * codec, launch queue, link copying) is loaded when it is needed.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useEditor } from '../store/useEditor';
import { useSchemaIntake } from '../components/SchemaIntake/useSchemaIntake';
import { useToast } from '../components/Toast/useToast';
import { setLocale } from '../i18n/i18n';
import { isEmbedMode } from '../embed/embedMode';
import { parseLaunchParams, urlWithoutLaunchState } from './launchParams';
import type { LaunchDeps } from './launchRuntime';

const loadRuntime = () => import('./launchRuntime');

/** Does a fragment carry a document (`#doc=…`)? */
export const carriesDocument = (hash: string): boolean => /(^#|&)doc=/.test(hash);

function tidyUrl(): void {
  try {
    const clean = urlWithoutLaunchState(location.href);
    if (clean !== location.href) history.replaceState(history.state, '', clean);
  } catch {
    /* ignore */
  }
}

export function useLaunchHandling(): { copyLink: () => void } {
  const { multiTabState, setViewMode, setDocumentSchemaId, requestReveal } = useEditor();
  const { openLinkedDocument, openFileHandle } = useSchemaIntake();
  const toast = useToast();

  const latest = useRef({ multiTabState, openLinkedDocument, openFileHandle, toast });
  useEffect(() => {
    latest.current = { multiTabState, openLinkedDocument, openFileHandle, toast };
  });
  const deps = useCallback(
    (): LaunchDeps => ({
      openLinkedDocument: latest.current.openLinkedDocument,
      openFileHandle: latest.current.openFileHandle,
      toast: latest.current.toast,
      activeDocument: () => {
        const tabs = latest.current.multiTabState;
        return tabs.openDocuments.find((d) => d.id === tabs.activeDocumentId) ?? null;
      },
    }),
    [],
  );

  const started = useRef(false);
  useEffect(() => {
    // Once per page (StrictMode runs effects twice in development).
    if (started.current) return;
    started.current = true;
    const embed = isEmbedMode();
    const params = parseLaunchParams(location.search);
    const hash = location.hash;
    const linked = !embed && carriesDocument(hash);
    if (params.lang) setLocale(params.lang, { persist: false });
    // A link that carries a document cannot open the preview by itself: the
    // preview loads the images the document names (<graphic url>), and
    // opening a link must not make any request (threat model, v0.10.0).
    if (params.view && !(linked && params.view === 'preview')) setViewMode(params.view);

    if (embed) {
      tidyUrl();
      return;
    }
    if (linked) {
      void loadRuntime()
        .then((rt) => rt.openFragmentDocument(hash, params, deps()))
        .finally(tidyUrl);
    } else {
      // Without a linked document: the schema applies only to the untouched
      // start-up document, the place to show to the active one.
      const tabs = latest.current.multiTabState;
      const active = tabs.openDocuments.find((d) => d.id === tabs.activeDocumentId);
      if (active) {
        if (
          params.schema &&
          tabs.openDocuments.length === 1 &&
          !active.isDirty &&
          !active.fileHandle
        )
          setDocumentSchemaId(active.id, params.schema);
        if (params.line) requestReveal({ docId: active.id }, params.line, params.column);
      }
      tidyUrl();
    }
    // Files from the OS (installed PWA, manifest `file_handlers`). Browsers
    // without a launch queue load nothing for this.
    if ('launchQueue' in window) void loadRuntime().then((rt) => rt.startFileLaunch(deps));
  }, [deps, setViewMode, setDocumentSchemaId, requestReveal]);

  // A link pasted into the address bar of the open app only changes the hash
  // (no reload): open that document too.
  useEffect(() => {
    if (isEmbedMode()) return;
    const onHashChange = () => {
      const hash = location.hash;
      if (!carriesDocument(hash)) return;
      const params = parseLaunchParams(location.search);
      void loadRuntime()
        .then((rt) => rt.openFragmentDocument(hash, params, deps()))
        .finally(tidyUrl);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [deps]);

  const copyLink = useCallback(() => {
    void loadRuntime().then((rt) => rt.copyDocumentLink(deps()));
  }, [deps]);

  return { copyLink };
}
