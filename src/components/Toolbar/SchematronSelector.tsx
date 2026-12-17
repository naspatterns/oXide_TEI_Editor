import { useCallback, useRef, useState } from 'react';
import { useSchema } from '../../store/useSchema';
import { Tooltip } from '../Tooltip/Tooltip';
import { AlertDialog } from '../FileDialog/AlertDialog';
import { classifySchemaFile } from '../../schema/schemaFile';
import { useSchematronStatus } from '../../hooks/useSchematronStatus';
import { formatRuleSetCounts } from '../../utils/schematronLabels';
import { SchematronRulesDialog } from '../Schematron/SchematronRulesDialog';
import { t, useLocale } from '../../i18n/i18n';

/**
 * Schematron project-rules control (P2; v0.7.0 adds include files and the
 * rules dialog).
 *
 * Loads a .sch ruleset that validates ON TOP of every document's schema —
 * the "house rules" layer real TEI projects use for team consistency.
 * App-level by design: one project, one ruleset, all open documents.
 * Several files may be chosen at once: the one whose root is a Schematron
 * <schema> is the rule set, the others are what its <sch:include>s name.
 */
export function SchematronSelector() {
  const { schematron, loadSchematron, clearSchematron } = useSchema();
  const { ruleSets } = useSchematronStatus();
  const fileInputRef = useRef<HTMLInputElement>(null);
  useLocale(); // re-render on a language change (v0.8.0)
  const [notice, setNotice] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const project = ruleSets.find((s) => s.source === 'project');

  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const picked = Array.from(e.target.files ?? []);
      // Reset input so the same file can be re-selected after editing
      e.target.value = '';
      if (picked.length === 0) return;

      try {
        const texts = await Promise.all(
          picked.map(async (f) => ({ name: f.name, text: await f.text() })),
        );
        const kinds = texts.map((t) => classifySchemaFile(t.text, t.name));
        const rng = texts.find((_, i) => kinds[i] === 'rng' || kinds[i] === 'rng-old');
        if (rng) {
          // The most common mix-up: a RELAX NG schema offered as rules.
          setNotice(t('rules.rngGiven', rng.name));
          return;
        }
        const mainIndex = kinds.findIndex((k) => k === 'schematron');
        const main = texts[mainIndex === -1 ? 0 : mainIndex];
        const files: Record<string, string> = {};
        for (const t of texts) if (t !== main) files[t.name] = t.text;
        loadSchematron(main.text, main.name.replace(/\.(sch|xml)$/i, ''), { files });
      } catch (err) {
        setNotice(
          t(
            'rules.unreadable',
            picked[0].name,
            err instanceof Error ? err.message : t('intake.unknownError'),
          ),
        );
      }
    },
    [loadSchematron],
  );

  return (
    <>
      {schematron ? (
        <>
          <Tooltip
            content={`Schematron rules: ${project ? formatRuleSetCounts(project.summary) : `${schematron.testCount} checks`}${schematron.title ? ` — ${schematron.title}` : ''}. Click to remove.`}
          >
            <button
              className="toolbar-btn-active"
              onClick={clearSchematron}
              data-testid="schematron-rules-remove"
            >
              Rules: {schematron.name} ✕
            </button>
          </Tooltip>
          <Tooltip content="Which rules run, which are skipped and why">
            <button
              onClick={() => setDetails(true)}
              aria-haspopup="dialog"
              aria-label={`Rule details: ${project ? formatRuleSetCounts(project.summary) : ''}`}
              data-testid="schematron-rules-details"
            >
              {project ? formatRuleSetCounts(project.summary) : 'Details'}
            </button>
          </Tooltip>
        </>
      ) : (
        <Tooltip content="Load Schematron project rules (.sch) — validated on top of the schema. Choose included files together with it.">
          <button onClick={() => fileInputRef.current?.click()}>Rules...</button>
        </Tooltip>
      )}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".sch,.xml,application/xml"
        style={{ display: 'none' }}
        onChange={handleFileUpload}
        data-testid="schematron-file-input"
      />
      <AlertDialog
        open={notice !== null}
        title={t('rules.noticeTitle')}
        message={notice ?? ''}
        onClose={() => setNotice(null)}
      />
      <SchematronRulesDialog open={details} onClose={() => setDetails(false)} />
    </>
  );
}
