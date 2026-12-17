import { useId, useState } from 'react';
import { useSchema } from '../../store/useSchema';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useActiveSchema } from '../../hooks/useActiveSchema';
import { useEditor } from '../../store/useEditor';
import { useToast } from '../Toast/useToast';
import { buildIssueUrl, buildProblemReport, composeReport } from '../../utils/problemReport';
import { useT } from '../../i18n/i18n';
import '../FileDialog/AlertDialog.css';
import './ProblemReportDialog.css';

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * Help → Report a Problem. Collects what a maintainer needs to reproduce a
 * report (version, browser, schema, diagnostics summary) so the user does
 * not have to — and shows exactly what will be shared before anything
 * leaves the browser. Nothing is sent automatically.
 */
export function ProblemReportDialog({ open, onClose }: Props) {
  if (!open) return null;
  // Mounted only while open, so the snapshot below is taken at opening time.
  return <ProblemReportContent onClose={onClose} />;
}

function ProblemReportContent({ onClose }: { onClose: () => void }) {
  const dialogRef = useDialogFocus(true, onClose);
  const titleId = useId();
  const descriptionId = useId();
  const detailsId = useId();
  const { getActiveDocument, multiTabState } = useEditor();
  const schema = useActiveSchema();
  const { schematron } = useSchema();
  const toast = useToast();
  const t = useT();
  const [description, setDescription] = useState('');

  const [report] = useState(() => {
    const doc = getActiveDocument();
    return buildProblemReport({
      appVersion: __APP_VERSION__,
      browser: navigator.userAgent,
      language: navigator.language,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      online: navigator.onLine,
      serviceWorker: Boolean(navigator.serviceWorker?.controller),
      fileSystemAccess: 'showDirectoryPicker' in window,
      schemaId: doc?.schemaId ?? null,
      schemaSource: doc?.schemaSource,
      schema,
      projectRules: schematron,
      document: doc ? { content: doc.content, errors: doc.errors } : null,
      openTabs: multiTabState.tabOrder.length,
    });
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(composeReport(description, report));
      toast.success(t('panels.report.copied'));
    } catch {
      toast.error(t('panels.report.copyFailed'));
    }
  };

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="alert-dialog problem-report-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <h2 id={titleId} className="dialog-title">
          {t('panels.report.title')}
        </h2>
        <label className="problem-report-label" htmlFor={descriptionId}>
          {t('panels.report.question')}
        </label>
        <textarea
          id={descriptionId}
          className="problem-report-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          data-autofocus
          placeholder={t('panels.report.placeholder')}
        />
        <label className="problem-report-label" htmlFor={detailsId}>
          {t('panels.report.details')}
        </label>
        <textarea
          id={detailsId}
          className="problem-report-details"
          value={report}
          readOnly
          rows={10}
        />
        <p className="problem-report-note">{t('panels.report.note')}</p>
        <div className="dialog-actions">
          <button className="dialog-secondary" onClick={onClose}>
            {t('panels.close')}
          </button>
          <button className="dialog-secondary" onClick={handleCopy}>
            {t('panels.report.copy')}
          </button>
          <a
            className="problem-report-link"
            href={buildIssueUrl(description, report)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('panels.report.openIssue')}
          </a>
        </div>
      </div>
    </div>
  );
}
