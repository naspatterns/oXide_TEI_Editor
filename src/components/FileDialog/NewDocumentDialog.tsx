import { useId, useState } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { TEMPLATES, getTemplateContent } from '../../file/templates';
import { useEditor } from '../../store/useEditor';
import './NewDocumentDialog.css';

interface Props {
  open: boolean;
  onClose: () => void;
}

export function NewDocumentDialog({ open, onClose }: Props) {
  const [selected, setSelected] = useState('minimal');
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
    const index = TEMPLATES.findIndex((t) => t.id === selected);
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
          New TEI Document
        </h2>
        <div
          className="template-grid"
          role="radiogroup"
          aria-labelledby={titleId}
          onKeyDown={handleGridKeyDown}
        >
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              className={`template-card ${selected === t.id ? 'template-selected' : ''}`}
              onClick={() => setSelected(t.id)}
              onDoubleClick={handleCreate}
              role="radio"
              aria-checked={selected === t.id}
              tabIndex={selected === t.id ? 0 : -1}
              data-template={t.id}
              data-autofocus={selected === t.id ? '' : undefined}
            >
              <div className="template-name">{t.name}</div>
              <div className="template-desc">{t.description}</div>
            </button>
          ))}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>Cancel</button>
          <button className="dialog-primary" onClick={handleCreate}>
            Create
          </button>
        </div>
      </div>
    </div>
  );
}
