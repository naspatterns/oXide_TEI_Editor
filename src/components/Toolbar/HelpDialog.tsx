import { useId } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { displayKeys, SHORTCUT_SECTIONS } from './helpShortcuts';
import { useT } from '../../i18n/i18n';
import './HelpDialog.css';

interface Props {
  open: boolean;
  onClose: () => void;
}

const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;

/**
 * Help dialog showing keyboard shortcuts
 */
export function HelpDialog({ open, onClose }: Props) {
  const dialogRef = useDialogFocus(open, onClose);
  const titleId = useId();
  const t = useT();
  if (!open) return null;

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="help-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="help-dialog-header">
          <h2 id={titleId} className="dialog-title">
            {t('app.help.title')}
          </h2>
          <button
            className="help-dialog-close"
            onClick={onClose}
            aria-label={t('app.common.close')}
          >
            ×
          </button>
        </div>
        {/* Scrollable region: focusable so it can be scrolled from the keyboard. */}
        <div
          className="help-dialog-content"
          tabIndex={0}
          role="group"
          aria-label={t('app.help.listLabel')}
        >
          {SHORTCUT_SECTIONS.map((section) => (
            <div key={section.titleKey} className="shortcut-section">
              <h3 className="shortcut-section-title">{t(section.titleKey)}</h3>
              <div className="shortcut-list">
                {section.shortcuts.map((shortcut) => (
                  <div key={`${shortcut.keys}-${shortcut.description}`} className="shortcut-item">
                    <span className="shortcut-keys">
                      {displayKeys(shortcut, isMac)
                        .split('+')
                        .map((key, i, arr) => (
                          <span key={i}>
                            <kbd className="shortcut-key">{key}</kbd>
                            {i < arr.length - 1 && <span className="shortcut-plus">+</span>}
                          </span>
                        ))}
                    </span>
                    <span className="shortcut-desc">{t(shortcut.descriptionKey)}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="help-dialog-footer">
          <span className="help-tip">{t('app.help.tip')}</span>
        </div>
      </div>
    </div>
  );
}
