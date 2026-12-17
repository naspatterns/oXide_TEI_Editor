import { useId, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { TEMPLATES, getTemplateContent } from '../../file/templates';
import { useEditor } from '../../store/useEditor';
import { useT } from '../../i18n/i18n';
import './NewDocumentDialog.css';

interface Props {
  open: boolean;
  onClose: () => void;
}

export function NewDocumentDialog({ open, onClose }: Props) {
  const [selected, setSelected] = useState('minimal');
  const t = useT();
  const { createNewTab } = useEditor();
  const dialogRef = useDialogFocus(open, onClose);
  const titleId = useId();

  if (!open) return null;

  // Radio-group keyboard model: arrows move the selection, Tab leaves the group.
  const handleGridKeyDown = (e: React.KeyboardEvent) => {
    const delta =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? -1
          : 0;
    if (delta === 0) return;
    e.preventDefault();
    const index = TEMPLATES.findIndex((tpl) => tpl.id === selected);
    const next = TEMPLATES[(index + delta + TEMPLATES.length) % TEMPLATES.length];
    setSelected(next.id);
    e.currentTarget.querySelector<HTMLElement>(`[data-template="${next.id}"]`)?.focus();
  };

  const handleCreate = () => {
    const content = getTemplateContent(selected);
    // Always open the template in a NEW tab: replacing the active tab would
    // silently destroy unsaved work, and with zero tabs open there is no
    // active tab to replace at all.
    createNewTab(content);
    onClose();
  };

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <h2 id={titleId} className="dialog-title">
          {t('files.newDoc.title')}
        </h2>
        <div
          className="template-grid"
          role="radiogroup"
          aria-labelledby={titleId}
          onKeyDown={handleGridKeyDown}
        >
          {TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              className={`template-card ${selected === tpl.id ? 'template-selected' : ''}`}
              onClick={() => setSelected(tpl.id)}
              onDoubleClick={handleCreate}
              role="radio"
              aria-checked={selected === tpl.id}
              tabIndex={selected === tpl.id ? 0 : -1}
              data-template={tpl.id}
              data-autofocus={selected === tpl.id ? '' : undefined}
            >
              <div className="template-name">{t(tpl.nameKey)}</div>
              <div className="template-desc">{t(tpl.descriptionKey)}</div>
            </button>
          ))}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('files.dialog.cancel')}</button>
          <button className="dialog-primary" onClick={handleCreate}>
            {t('files.newDoc.create')}
          </button>
        </div>
      </div>
    </div>
  );
}
