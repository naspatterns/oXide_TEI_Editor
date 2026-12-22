/**
 * The editor's lint results → the protocol's `validation` data (v0.10.0):
 * the same diagnostic shape and counts as the v0.9.0 JSON report.
 */
import type { SchemaInfo, ValidationError } from '../types/schema';
import { checkingLevelForDiagnostics } from '../schema/schemaQuery';
import { parseErrorElement, parseXml } from '../schema/platform';
import { toResult } from '../core/result';
import type { DiagnosticSource } from '../core/corpus';
import type { ValidationData } from './protocol';

/** Which check produced each error, as the corpus core labels them. */
export function diagnosticSources(
  errors: readonly ValidationError[],
  wellFormed: boolean,
): DiagnosticSource[] {
  return errors.map((e) =>
    e.message.startsWith('[Schematron]')
      ? 'schematron'
      : !wellFormed
        ? 'well-formedness'
        : e.advisory === 'reference'
          ? 'reference'
          : 'relaxng',
  );
}

export function isWellFormed(text: string): boolean {
  try {
    return !parseErrorElement(parseXml(text));
  } catch {
    return false;
  }
}

export function validationData(
  text: string,
  revision: string,
  errors: readonly ValidationError[],
  schema: SchemaInfo | null,
  schemaSource?: ValidationData['schemaSource'],
): ValidationData {
  const wellFormed = isWellFormed(text);
  const level = checkingLevelForDiagnostics(schema, errors);
  const list = [...errors];
  const result = toResult(list, diagnosticSources(list, wellFormed), level, wellFormed);
  return {
    revision,
    ...result,
    schemaId: schema?.id ?? null,
    ...(schemaSource ? { schemaSource } : {}),
  };
}
