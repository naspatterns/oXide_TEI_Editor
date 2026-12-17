/**
 * AI Quick Actions
 *
 * Pre-defined action buttons for common TEI tasks.
 */

import { memo, useMemo } from 'react';
import { getQuickActions } from '../../ai/prompts/templates';
import { useLocale, translate } from '../../i18n/i18n';
import type { QuickAction } from '../../ai/types';
import './AIPanel.css';

interface AIActionsProps {
  onAction: (action: QuickAction) => void;
  hasSelection?: boolean;
  disabled?: boolean;
}

export const AIActions = memo(function AIActions({
  onAction,
  hasSelection = false,
  disabled = false,
}: AIActionsProps) {
  const locale = useLocale();
  // Rebuilt in the UI language (v0.8.0).
  const quickActions = useMemo(() => getQuickActions(locale), [locale]);
  return (
    <div className="ai-quick-actions">
      <div className="quick-actions-label">{translate(locale, 'files.ai.quickActions')}</div>
      <div className="quick-actions-buttons">
        {quickActions.map((action) => {
          const isDisabled = disabled || (action.requiresSelection && !hasSelection);

          return (
            <button
              key={action.id}
              className="quick-action-button"
              onClick={() => onAction(action)}
              disabled={isDisabled}
              title={
                isDisabled && action.requiresSelection
                  ? translate(locale, 'ai.selectFirst')
                  : action.description
              }
            >
              <span className="quick-action-icon">{action.icon}</span>
              <span className="quick-action-label">{action.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
});
