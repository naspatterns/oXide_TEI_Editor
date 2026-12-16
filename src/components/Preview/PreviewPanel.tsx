import { useMemo, useDeferredValue, useSyncExternalStore } from 'react';
import { useEditor } from '../../store/useEditor';
import { useSettledValue } from '../../hooks/useSettledValue';
import { teiToHtmlCached } from './previewCache';
import './tei-preview.css';

function subscribeVisibility(callback: () => void) {
  document.addEventListener('visibilitychange', callback);
  return () => document.removeEventListener('visibilitychange', callback);
}
const pageVisible = () => document.visibilityState !== 'hidden';

export function PreviewPanel() {
  const { state, multiTabState } = useEditor();

  // Cost per edit (v0.7.1, plan R5 item 5a):
  // - a large document is transformed once typing pauses, not after every
  //   keystroke (useSettledValue); useDeferredValue keeps the render itself
  //   off urgent updates, as before;
  // - while the browser tab is hidden nothing is transformed — the last
  //   result stays until the page is visible again;
  // - the same text is never transformed twice in a row (teiToHtmlCached),
  //   e.g. when the panel is shown again or a tab is switched back to.
  // The panel is not mounted at all when it is not shown (Code view, another
  // right-panel tab).
  const settled = useSettledValue(state.content, multiTabState.activeDocumentId);
  const deferredContent = useDeferredValue(settled);
  const visible = useSyncExternalStore(subscribeVisibility, pageVisible, () => true);
  const html = useMemo(
    () => (visible ? teiToHtmlCached(deferredContent) : teiToHtmlCached.last()),
    [deferredContent, visible],
  );

  return (
    <div className="preview-panel">
      <div className="preview-header">Preview</div>
      <div
        className="preview-content tei-rendered"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
