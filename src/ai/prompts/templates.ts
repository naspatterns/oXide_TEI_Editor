/**
 * Quick Action Prompt Templates
 *
 * Pre-defined prompts for common TEI tasks. Labels, descriptions and prompts
 * come from the message table in the UI language (v0.8.0).
 */

import type { QuickAction } from '../types';
import { getLocale, translate, type Locale } from '../../i18n/i18n';

// Message keys are written out (never built), so every key can be found.
const DEFINITIONS = [
  {
    id: 'explain-selection',
    icon: '💡',
    requiresSelection: true,
    label: 'ai.action.explain.label',
    description: 'ai.action.explain.description',
    prompt: 'ai.action.explain.prompt',
  },
  {
    id: 'fix-errors',
    icon: '🔧',
    requiresSelection: false,
    label: 'ai.action.fix.label',
    description: 'ai.action.fix.description',
    prompt: 'ai.action.fix.prompt',
  },
  {
    id: 'generate-header',
    icon: '📋',
    requiresSelection: false,
    label: 'ai.action.header.label',
    description: 'ai.action.header.description',
    prompt: 'ai.action.header.prompt',
  },
  {
    id: 'analyze-structure',
    icon: '🔍',
    requiresSelection: false,
    label: 'ai.action.structure.label',
    description: 'ai.action.structure.description',
    prompt: 'ai.action.structure.prompt',
  },
] as const;

/** The quick actions, in the current UI language. */
export function getQuickActions(locale: Locale = getLocale()): QuickAction[] {
  return DEFINITIONS.map((d) => ({
    id: d.id,
    icon: d.icon,
    requiresSelection: d.requiresSelection,
    label: translate(locale, d.label),
    description: translate(locale, d.description),
    prompt: translate(locale, d.prompt),
  }));
}
