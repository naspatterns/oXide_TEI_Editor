import { useCallback, useId, useMemo, useState } from 'react';
import type { ValidationError } from '../../types/schema';
import { groupDiagnostics } from '../../utils/diagnosticGroups';
import { useT } from '../../i18n/i18n';
import { useDiagnosticText } from '../../i18n/diagnosticText';
import './GroupedDiagnosticList.css';

interface Props {
  errors: readonly ValidationError[];
  /** Called with the diagnostic the user picked (click / Enter / Space). */
  onSelect: (error: ValidationError) => void;
  /** Accessible name of the list. */
  label: string;
  /** Location text of one diagnostic. Default "Ln 3, Col 7" (in the UI language). */
  formatLocation?: (error: ValidationError) => string;
  /** Tooltip of one diagnostic. Default "Go to line 3". */
  itemTitle?: (error: ValidationError) => string;
}

/**
 * Diagnostics list with identical kinds grouped (v0.5.2).
 *
 * A kind that occurs once is a plain row. A kind that occurs N times is one
 * row "message ×N" (a disclosure button, collapsed by default) that expands to
 * every location; each location is a button that navigates. Nothing is
 * dropped: the counts add up to the input length.
 */
export function GroupedDiagnosticList({
  errors,
  onSelect,
  label,
  formatLocation,
  itemTitle,
}: Props) {
  const t = useT();
  const diag = useDiagnosticText();
  // Defaults "Ln 3, Col 7" / "Go to line 3", in the UI language.
  const locationOf =
    formatLocation ?? ((e: ValidationError) => t('panels.lineColumn', e.line, e.column));
  const titleOf = itemTitle ?? ((e: ValidationError) => t('panels.goToLine', e.line));
  const groups = useMemo(() => groupDiagnostics(errors), [errors]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const baseId = useId();

  const toggle = useCallback((key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  return (
    <ul className="diag-list" aria-label={label}>
      {groups.map((group, gi) => {
        if (group.items.length === 1) {
          const error = group.items[0];
          return (
            <li key={group.key}>
              <DiagnosticButton
                error={error}
                location={locationOf(error)}
                title={titleOf(error)}
                onSelect={onSelect}
              />
            </li>
          );
        }
        const isOpen = expanded.has(group.key);
        const regionId = `${baseId}-g${gi}`;
        return (
          <li key={group.key} className="diag-group">
            <button
              type="button"
              className={`diag-row diag-group-header diag-${group.severity}`}
              aria-expanded={isOpen}
              aria-controls={regionId}
              onClick={() => toggle(group.key)}
              title={isOpen ? t('panels.diag.hide') : t('panels.diag.show')}
            >
              <span className="diag-chevron" aria-hidden="true">
                {isOpen ? '▾' : '▸'}
              </span>
              <span className="diag-icon" aria-hidden="true">
                {group.severity === 'error' ? '✕' : '⚠'}
              </span>
              <span className="diag-message">{diag(group.label)}</span>
              <span
                className="diag-count"
                aria-label={t('panels.diag.occurrences', group.items.length)}
              >
                ×{group.items.length}
              </span>
            </button>
            {isOpen && (
              <ul
                id={regionId}
                className="diag-group-items"
                aria-label={t('panels.diag.locationsOf', diag(group.label))}
              >
                {group.items.map((error, i) => (
                  <li key={i}>
                    <DiagnosticButton
                      error={error}
                      location={locationOf(error)}
                      title={titleOf(error)}
                      onSelect={onSelect}
                      // The group header already says what it is; show the
                      // message again only where it carries more (a hint).
                      hideMessage={error.message === group.label}
                      nested
                    />
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function DiagnosticButton({
  error,
  location,
  title,
  onSelect,
  hideMessage = false,
  nested = false,
}: {
  error: ValidationError;
  location: string;
  title: string;
  onSelect: (error: ValidationError) => void;
  hideMessage?: boolean;
  nested?: boolean;
}) {
  const diag = useDiagnosticText();
  return (
    <button
      type="button"
      className={`diag-row diag-item diag-${error.severity}${nested ? ' diag-item-nested' : ''}`}
      onClick={() => onSelect(error)}
      title={title}
      aria-label={hideMessage ? `${location}: ${diag(error.message)}` : undefined}
    >
      {!nested && (
        <span className="diag-icon" aria-hidden="true">
          {error.severity === 'error' ? '✕' : '⚠'}
        </span>
      )}
      <span className="diag-location">{location}</span>
      {!hideMessage && <span className="diag-message">{diag(error.message)}</span>}
    </button>
  );
}
