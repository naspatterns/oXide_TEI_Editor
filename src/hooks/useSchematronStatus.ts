import { useMemo, useSyncExternalStore } from 'react';
import { useSchema } from '../store/useSchema';
import { useActiveSchema } from './useActiveSchema';
import {
  summarizeSchematron,
  type SchematronSchema,
  type SchematronSummary,
} from '../schema/schematron';
import {
  getXPath2EngineSnapshot,
  subscribeXPath2Engine,
  type XPath2EngineSnapshot,
} from '../schema/xpath2Engine';

export interface RuleSetStatus {
  /** 'embedded' = the active schema's own rules; 'project' = the Rules… set. */
  source: 'embedded' | 'project';
  schema: SchematronSchema;
  summary: SchematronSummary;
  /** False when the user turned the schema's embedded rules off. */
  enabled: boolean;
}

/** Follow the lazily loaded XPath 2.0 engine (status + prepared rule sets). */
export function useXPath2Engine(): XPath2EngineSnapshot {
  return useSyncExternalStore(
    subscribeXPath2Engine,
    getXPath2EngineSnapshot,
    getXPath2EngineSnapshot,
  );
}

/**
 * The Schematron rule sets that apply to the active document, with the
 * counts every UI place shows (toolbar, status bar, Problems panel, rules
 * dialog) — one source so they always agree (v0.7.0).
 */
export function useSchematronStatus(): { ruleSets: RuleSetStatus[]; engine: XPath2EngineSnapshot } {
  const schema = useActiveSchema();
  const { schematron } = useSchema();
  const engine = useXPath2Engine();
  const embedded = schema?.embeddedRules ?? null;
  const embeddedOn = !schema?.embeddedRulesDisabled;
  const ruleSets = useMemo(() => {
    // engine.version: summaries change when the engine loads / a set is prepared.
    void engine.version;
    const out: RuleSetStatus[] = [];
    if (embedded)
      out.push({
        source: 'embedded',
        schema: embedded,
        summary: summarizeSchematron(embedded),
        enabled: embeddedOn,
      });
    if (schematron)
      out.push({
        source: 'project',
        schema: schematron,
        summary: summarizeSchematron(schematron),
        enabled: true,
      });
    return out;
  }, [embedded, embeddedOn, schematron, engine.version]);
  return { ruleSets, engine };
}
