/**
 * Diagnostic messages in Korean or English for programs (v0.12.0): the same
 * wording as the editor's, without React and without the UI's other texts —
 * only the two tables of diagnostic messages. Exported by the browser
 * library; the editor itself uses diagnosticText.ts.
 */
import { diagnosticsEn } from './en/diagnostics';
import { diagnosticsKo } from './ko/diagnostics';
import { translateMessage, type Say } from './diagnosticRules';

export type DiagnosticLocale = 'en' | 'ko';

const sayFrom =
  (table: Record<keyof typeof diagnosticsEn, unknown>): Say =>
  (key, ...params) => {
    const entry = table[key] as string | ((...args: unknown[]) => string);
    return typeof entry === 'function' ? entry(...params) : entry;
  };
const EN = sayFrom(diagnosticsEn);
const KO = sayFrom(diagnosticsKo);

/**
 * The display text of a diagnostic, as the editor shows it. English is the
 * message itself. Texts that are not the validator's own come back unchanged
 * in every language: the browser's XML parser errors (code `xml-syntax`) and
 * the text of Schematron rules.
 */
export function diagnosticText(
  diagnostic: { readonly message: string },
  locale: DiagnosticLocale,
): string {
  const { message } = diagnostic;
  return locale === 'ko' ? translateMessage(EN, KO, message) : message;
}
