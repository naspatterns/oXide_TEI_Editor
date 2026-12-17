/**
 * Quick Action Prompt Templates
 *
 * Pre-defined prompts for common TEI tasks. Labels, descriptions and prompts
 * come from the message table in the UI language (v0.8.0).
 */

import type { QuickAction } from '../types';
import { getLocale, translate, type Locale } from '../../i18n/i18n';

const DEFINITIONS = [
  { id: 'explain-selection', key: 'explain', icon: '💡', requiresSelection: true },
  { id: 'fix-errors', key: 'fix', icon: '🔧', requiresSelection: false },
  { id: 'generate-header', key: 'header', icon: '📋', requiresSelection: false },
  { id: 'analyze-structure', key: 'structure', icon: '🔍', requiresSelection: false },
] as const;

/** The quick actions, in the current UI language. */
export function getQuickActions(locale: Locale = getLocale()): QuickAction[] {
  return DEFINITIONS.map((d) => ({
    id: d.id,
    icon: d.icon,
    requiresSelection: d.requiresSelection,
    label: translate(locale, `ai.action.${d.key}.label`),
    description: translate(locale, `ai.action.${d.key}.description`),
    prompt: translate(locale, `ai.action.${d.key}.prompt`),
  }));
}
