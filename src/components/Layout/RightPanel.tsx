import { useState, useCallback, lazy, Suspense } from 'react';
import { OutlinePanel } from '../Outline/OutlinePanel';
import { useT } from '../../i18n/i18n';
import { IS_EMBED_SLIM, notInThisBuild } from '../../schema/buildFlags';
import './RightPanel.css';

// Lazy load heavy panels to reduce initial bundle size
const PreviewPanel = lazy(() =>
  import('../Preview/PreviewPanel').then((m) => ({ default: m.PreviewPanel })),
);
// Neither is in the slim embed build (v0.11.1; a constant, so the bundler
// drops both chunks there): the AI panel is a demo, and the Problems panel
// checks the open folder, which embed mode never has. Their tabs are hidden.
const AIPanel = lazy(() =>
  IS_EMBED_SLIM
    ? Promise.reject(notInThisBuild('The AI demo'))
    : import('../AI/AIPanel').then((m) => ({ default: m.AIPanel })),
);
const ProblemsPanel = lazy(() =>
  IS_EMBED_SLIM
    ? Promise.reject(notInThisBuild('The Problems panel'))
    : import('../Problems/ProblemsPanel').then((m) => ({ default: m.ProblemsPanel })),
);

type PanelMode = 'outline' | 'preview' | 'problems' | 'ai';

/** Loading fallback for lazy-loaded panels */
function PanelLoader() {
  const t = useT();
  return (
    <div className="panel-loader">
      <span className="loader-spinner" />
      <span>{t('panels.right.loading')}</span>
    </div>
  );
}

/**
 * Right panel wrapper that allows toggling between Outline, Preview,
 * Problems (corpus validation), and AI.
 * Used in split mode to give users flexibility in what they see
 */
export function RightPanel() {
  const [mode, setMode] = useState<PanelMode>('outline');
  const t = useT();

  const handleModeChange = useCallback((newMode: PanelMode) => {
    setMode(newMode);
  }, []);

  return (
    <div className="right-panel">
      <div className="right-panel-tabs">
        <button
          className={`right-panel-tab ${mode === 'outline' ? 'right-panel-tab-active' : ''}`}
          onClick={() => handleModeChange('outline')}
          title={t('panels.right.outlineTitle')}
        >
          {t('panels.outline')}
        </button>
        <button
          className={`right-panel-tab ${mode === 'preview' ? 'right-panel-tab-active' : ''}`}
          onClick={() => handleModeChange('preview')}
          title={t('panels.right.previewTitle')}
        >
          {t('panels.preview')}
        </button>
        {!IS_EMBED_SLIM && (
          <button
            className={`right-panel-tab ${mode === 'problems' ? 'right-panel-tab-active' : ''}`}
            onClick={() => handleModeChange('problems')}
            title={t('panels.right.problemsTitle')}
          >
            {t('panels.problems')}
          </button>
        )}
        {!IS_EMBED_SLIM && (
          <button
            className={`right-panel-tab ${mode === 'ai' ? 'right-panel-tab-active' : ''}`}
            onClick={() => handleModeChange('ai')}
            title={t('panels.right.aiTitle')}
            aria-label={t('panels.right.aiLabel')}
          >
            {t('panels.right.ai')}
          </button>
        )}
      </div>
      <div className="right-panel-content">
        {mode === 'outline' && <OutlinePanel />}
        {mode === 'preview' && (
          <Suspense fallback={<PanelLoader />}>
            <PreviewPanel />
          </Suspense>
        )}
        {mode === 'problems' && (
          <Suspense fallback={<PanelLoader />}>
            <ProblemsPanel />
          </Suspense>
        )}
        {mode === 'ai' && (
          <Suspense fallback={<PanelLoader />}>
            <AIPanel />
          </Suspense>
        )}
      </div>
    </div>
  );
}
