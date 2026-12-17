/**
 * The work behind useLaunchHandling (v0.10.0), in its own chunk: loaded only
 * when the page was opened with launch parameters or a document link, when
 * the browser has a launch queue (files from the OS), or when a link is
 * copied.
 */
import { t } from '../i18n/i18n';
import { errorMessage } from '../utils/errorMessage';
import type { OpenDocument } from '../types/workspace';
import type { SchemaIntakeContextValue } from '../components/SchemaIntake/useSchemaIntake';
import type { ToastContextValue } from '../components/Toast/useToast';
import type { LaunchParams } from './launchParams';
import {
  decodeDocumentFragment,
  encodeDocumentFragment,
  MAX_LINK_FRAGMENT_CHARS,
  MAX_LINK_TEXT_BYTES,
} from './fragmentDocument';
import { browserLaunchQueue, installFileLaunchConsumer } from './fileLaunch';

/** What the runtime needs from the app, read when it is used. */
export interface LaunchDeps {
  openLinkedDocument: SchemaIntakeContextValue['openLinkedDocument'];
  openFileHandle: SchemaIntakeContextValue['openFileHandle'];
  toast: Pick<ToastContextValue, 'info' | 'warning' | 'error'>;
  activeDocument: () => OpenDocument | null;
}

const kb = (n: number) => `${Math.round(n / 1024)} KB`;

/** Open the document a fragment carries in a new, unsaved tab. */
export async function openFragmentDocument(
  hash: string,
  params: LaunchParams,
  deps: LaunchDeps,
): Promise<void> {
  const result = await decodeDocumentFragment(hash);
  if (!result.ok) {
    deps.toast.error(
      result.reason === 'too-large'
        ? t('link.tooLarge', kb(MAX_LINK_TEXT_BYTES))
        : result.reason === 'unsupported'
          ? t('link.unsupported')
          : t('link.unreadable'),
      10000,
    );
    return;
  }
  const outcome = deps.openLinkedDocument(result.text, result.name, {
    ...(params.schema ? { schemaId: params.schema } : {}),
    ...(params.line ? { reveal: { line: params.line, column: params.column } } : {}),
  });
  if (outcome === 'opened') deps.toast.info(t('link.opened', result.name), 8000);
}

/** Receive files from the OS (installed app). False without a launch queue. */
export function startFileLaunch(deps: () => LaunchDeps): boolean {
  return installFileLaunchConsumer(browserLaunchQueue(), {
    open: (handle) => deps().openFileHandle(handle),
    failed: (name, error) =>
      deps().toast.error(t('launch.notOpened', name, errorMessage(error)), 10000),
  });
}

/** Copy a link that carries the active document (if it fits). */
export async function copyDocumentLink(deps: LaunchDeps): Promise<void> {
  const doc = deps.activeDocument();
  if (!doc) return;
  const fragment = await encodeDocumentFragment(doc.content, doc.fileName);
  if (!fragment) {
    deps.toast.warning(t('link.copyTooLarge', kb(MAX_LINK_FRAGMENT_CHARS)), 10000);
    return;
  }
  const url = new URL(location.href);
  url.search = '';
  if (doc.schemaSource === 'user' && (doc.schemaId === 'tei_all' || doc.schemaId === 'tei_lite'))
    url.searchParams.set('schema', doc.schemaId);
  url.hash = fragment;
  try {
    await navigator.clipboard.writeText(url.toString());
    deps.toast.info(t('link.copied', doc.fileName), 10000);
  } catch {
    deps.toast.error(t('link.copyFailed'), 6000);
  }
}
