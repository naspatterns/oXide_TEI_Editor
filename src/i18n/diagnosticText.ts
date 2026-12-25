/**
 * Validator messages in the UI language (v0.10.1): the rules of
 * diagnosticRules.ts with the UI's message table.
 */
import { useCallback } from 'react';
import { translate, useLocale, type Locale } from './i18n';
import { isKnownMessage, translateMessage, type Say } from './diagnosticRules';

const sayIn =
  (locale: Locale): Say =>
  (key, ...params) =>
    translate(locale, key, ...(params as never));

/** True when some rule recognises the message (tests: coverage of the validator's forms). */
export function isKnownDiagnostic(message: string): boolean {
  return isKnownMessage(sayIn('en'), message);
}

export function localizeDiagnostic(locale: Locale, message: string): string {
  return locale === 'en' ? message : translateMessage(sayIn('en'), sayIn(locale), message);
}

/** `localizeDiagnostic` bound to the UI language; re-renders on a switch. */
export function useDiagnosticText(): (message: string) => string {
  const locale = useLocale();
  return useCallback((message: string) => localizeDiagnostic(locale, message), [locale]);
}
