import { useCallback, useRef, useState } from 'react';
import { useSchema } from '../../store/useSchema';
import { Tooltip } from '../Tooltip/Tooltip';
import { AlertDialog } from '../FileDialog/AlertDialog';
import { classifySchemaFile } from '../../schema/schemaFile';

/**
 * Schematron project-rules control (P2).
 *
 * Loads a .sch ruleset that validates ON TOP of every document's schema —
 * the "house rules" layer real TEI projects use for team consistency.
 * App-level by design: one project, one ruleset, all open documents.
 */
export function SchematronSelector() {
  const { schematron, loadSchematron, clearSchematron } = useSchema();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleFileUpload = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      try {
        const schXml = await file.text();
        const kind = classifySchemaFile(schXml, file.name);
        if (kind === 'rng' || kind === 'rng-old') {
          // The most common mix-up: a RELAX NG schema offered as rules.
          setNotice(
            `⚠️ ${file.name}: RELAX NG 스키마 파일입니다.\n\n` +
              '스키마는 스키마 목록 옆의 "Load…" 버튼으로 올려 주세요. 스키마 안에 들어 있는 Schematron 규칙은 그때 함께 읽습니다.',
          );
        } else {
          loadSchematron(schXml, file.name.replace(/\.(sch|xml)$/i, ''));
        }
      } catch (err) {
        setNotice(
          `⚠️ ${file.name}: Schematron 규칙을 읽지 못했습니다.\n\n${err instanceof Error ? err.message : '알 수 없는 오류'}`,
        );
      }

      // Reset input so the same file can be re-selected after editing
      e.target.value = '';
    },
    [loadSchematron],
  );

  return (
    <>
      {schematron ? (
        <Tooltip content={`Schematron rules active: ${schematron.testCount} checks${schematron.title ? ` — ${schematron.title}` : ''}. Click to remove.`}>
          <button className="toolbar-btn-active" onClick={clearSchematron}>
            Rules: {schematron.name} ✕
          </button>
        </Tooltip>
      ) : (
        <Tooltip content="Load Schematron project rules (.sch) — validated on top of the schema">
          <button onClick={() => fileInputRef.current?.click()}>Rules...</button>
        </Tooltip>
      )}
      <input
        ref={fileInputRef}
        type="file"
        accept=".sch,.xml,application/xml"
        style={{ display: 'none' }}
        onChange={handleFileUpload}
      />
      <AlertDialog open={notice !== null} title="규칙 알림" message={notice ?? ''} onClose={() => setNotice(null)} />
    </>
  );
}
