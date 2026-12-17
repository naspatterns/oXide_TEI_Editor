import { useId } from 'react';
import type { SchemaInfo } from '../../types/schema';
import type { UnrestoredSchema } from '../../store/useSchema';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useT } from '../../i18n/i18n';
import './CustomSchemasDialog.css';

interface Props {
  open: boolean;
  /** Uploaded schemas, in registry order. */
  schemas: SchemaInfo[];
  /** Open documents per schema id (to say what a removal affects). */
  usage: Record<string, number>;
  /** Stored schemas that could not be restored (v0.6.3). */
  unrestored?: UnrestoredSchema[];
  onRemove: (schema: { id: string; name: string; fileName: string }) => void;
  onClose: () => void;
}

/**
 * List of the uploaded (custom) schemas this browser remembers, each with a
 * Remove button (v0.5.2). Removal itself is confirmed by the caller.
 */
export function CustomSchemasDialog({
  open,
  schemas,
  usage,
  unrestored = [],
  onRemove,
  onClose,
}: Props) {
  const dialogRef = useDialogFocus(open, onClose);
  const titleId = useId();
  const descId = useId();
  const t = useT();
  if (!open) return null;

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="alert-dialog custom-schemas-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <h2 id={titleId} className="dialog-title">
          {t('app.customSchemas.title')}
        </h2>
        <p id={descId} className="custom-schemas-intro">
          {t('app.customSchemas.intro')}
        </p>
        {schemas.length === 0 && unrestored.length === 0 ? (
          <p className="custom-schemas-empty">{t('app.customSchemas.empty')}</p>
        ) : (
          <ul className="custom-schemas-list">
            {schemas.map((schema) => {
              const inUse = usage[schema.id] ?? 0;
              return (
                <li key={schema.id} className="custom-schemas-item">
                  <div className="custom-schemas-info">
                    <span className="custom-schemas-name">{schema.name}</span>
                    <span className="custom-schemas-meta">
                      {t(
                        'app.customSchemas.meta',
                        schema.sourceFileName ?? `${schema.name}.rng`,
                        schema.elements.length,
                        inUse,
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="custom-schemas-remove"
                    onClick={() =>
                      onRemove({
                        id: schema.id,
                        name: schema.name,
                        fileName: schema.sourceFileName ?? `${schema.name}.rng`,
                      })
                    }
                    aria-label={t('app.customSchemas.removeLabel', schema.name)}
                  >
                    {t('app.customSchemas.remove')}
                  </button>
                </li>
              );
            })}
            {unrestored.map((stored) => (
              <li
                key={stored.id}
                className="custom-schemas-item custom-schemas-unrestored"
                data-testid="unrestored-schema"
              >
                <div className="custom-schemas-info">
                  <span className="custom-schemas-name">
                    {stored.name}{' '}
                    <span className="custom-schemas-badge">
                      {t('app.customSchemas.unrestored')}
                    </span>
                  </span>
                  <span className="custom-schemas-meta">
                    {stored.fileName} · {stored.reason}
                  </span>
                </div>
                <button
                  type="button"
                  className="custom-schemas-remove"
                  onClick={() => onRemove(stored)}
                  aria-label={t('app.customSchemas.removeLabel', stored.name)}
                >
                  {t('app.customSchemas.remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="dialog-actions">
          <button type="button" data-autofocus className="dialog-primary" onClick={onClose}>
            {t('app.common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}
