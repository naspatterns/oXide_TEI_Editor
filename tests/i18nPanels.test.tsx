/**
 * UI language — panels area (v0.10.1): status bar, Problems panel, grouped
 * diagnostics, Schematron rules, problem report dialog, outline, preview and
 * editor chrome render in Korean, and switch language while mounted
 * (including an open dialog). The data hooks are mocked, as in the
 * components' own tests.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { setLocale, t } from '../src/i18n/i18n';
import { reloadPreferences } from '../src/settings/preferences';
import { StatusBar } from '../src/components/Layout/StatusBar';
import { RightPanel } from '../src/components/Layout/RightPanel';
import { ProblemsPanel } from '../src/components/Problems/ProblemsPanel';
import { GroupedDiagnosticList } from '../src/components/Diagnostics/GroupedDiagnosticList';
import { SchematronCountsButton } from '../src/components/Schematron/SchematronCountsButton';
import { ProblemReportDialog } from '../src/components/ProblemReport/ProblemReportDialog';
import { BreadcrumbBar } from '../src/components/Editor/BreadcrumbBar';
import { teiToHtmlCached } from '../src/components/Preview/previewCache';
import {
  formatRuleSetCounts,
  localizedRuleSetCounts,
  localizedSemanticsLabel,
} from '../src/utils/schematronLabels';
import type { ValidationError, SchemaInfo } from '../src/types/schema';

const ed = vi.hoisted(() => ({
  state: {
    errors: [] as ValidationError[],
    isValidating: false,
    fileName: 'a.xml' as string | null,
    isDirty: false,
    content: '',
    outlineFontSize: 13,
  },
  multiTabState: { activeDocumentId: 'd1', tabOrder: ['d1'], editorFontSize: 14 },
  scrollToLine: vi.fn(),
  setOutlineFontSize: vi.fn(),
  getActiveDocument: (): {
    id: string;
    schemaId: string;
    schemaSource: string;
    content: string;
    errors: ValidationError[];
  } => ({ id: 'd1', schemaId: 'tei_lite', schemaSource: 'declared', content: '', errors: [] }),
}));
const active = vi.hoisted(() => ({ schema: null as unknown }));
const ws = vi.hoisted(() => ({
  state: { rootHandle: {} as unknown },
  batch: {
    results: null as null | Array<Record<string, unknown>>,
    running: false,
    done: 0,
    total: 0,
    cancelled: false,
    skipped: 0,
  },
  findFileNode: vi.fn(),
  cancelBatch: vi.fn(),
}));
const status = vi.hoisted(() => ({ ruleSets: [] as unknown[] }));

vi.mock('../src/store/useEditor', () => ({ useEditor: () => ed }));
vi.mock('../src/hooks/useActiveSchema', () => ({ useActiveSchema: () => active.schema }));
vi.mock('../src/store/useCursor', () => ({
  useCursor: () => ({ line: 3, column: 7, setLiveCursor: () => {} }),
}));
vi.mock('../src/store/useSchema', () => ({
  useSchema: () => ({
    schemaLoadErrors: {},
    ensureSchema: vi.fn(),
    customSchemasRestored: true,
    schematron: null,
  }),
}));
vi.mock('../src/components/SchemaIntake/useSchemaIntake', () => ({
  useSchemaIntake: () => ({ pickSchemaFile: vi.fn(), openFileHandle: vi.fn() }),
}));
vi.mock('../src/store/useWorkspace', () => ({ useWorkspace: () => ws }));
vi.mock('../src/hooks/useBatchValidation', () => ({ useBatchValidation: () => vi.fn() }));
vi.mock('../src/components/Toast/useToast', () => ({
  useToast: () => ({ error: vi.fn(), warning: vi.fn(), success: vi.fn() }),
}));
vi.mock('../src/hooks/useSchematronStatus', () => ({
  useSchematronStatus: () => ({
    ruleSets: status.ruleSets,
    engine: { status: 'idle', version: 0, error: null },
  }),
  useXPath2Engine: () => ({ status: 'idle', version: 0, error: null }),
}));

const schema = {
  id: 'tei_lite',
  name: 'TEI Lite',
  elements: [{ name: 'p' }, { name: 'div' }],
  elementMap: new Map(),
  grammar: {},
} as unknown as SchemaInfo;

const err = (message: string, line: number): ValidationError => ({
  message,
  line,
  column: 1,
  severity: 'error',
});

beforeEach(() => {
  localStorage.clear();
  reloadPreferences();
  active.schema = schema;
  ed.getActiveDocument = () => ({
    id: 'd1',
    schemaId: 'tei_lite',
    schemaSource: 'declared',
    content: '',
    errors: [],
  });
  ed.state = {
    errors: [],
    isValidating: false,
    fileName: 'a.xml',
    isDirty: false,
    content: '',
    outlineFontSize: 13,
  };
  ws.batch = { results: null, running: false, done: 0, total: 0, cancelled: false, skipped: 0 };
  status.ruleSets = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setLocale('en');
});

describe('status bar', () => {
  it('shows the verdict, cursor and schema in Korean', () => {
    setLocale('ko');
    render(<StatusBar />);
    expect(screen.getByTestId('statusbar-verdict')).toHaveTextContent('유효');
    expect(screen.getByText('3행, 7열')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: '편집기 상태' })).toBeInTheDocument();
  });

  it('counts errors in Korean and switches the open problems dialog en → ko → en', () => {
    ed.state.errors = [err('Unknown element <foo>', 2), err('Unknown element <foo>', 5)];
    render(<StatusBar />);
    expect(screen.getByText('2 errors: Unknown element <foo>')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 2 problems (1 kind)' }));
    expect(screen.getByRole('heading', { name: 'Problems (2 in 1 kind)' })).toBeInTheDocument();

    act(() => setLocale('ko'));
    expect(screen.getByText('오류 2건: 알 수 없는 요소 <foo>')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '문제 (2건, 1종류)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '문제 목록 닫기' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '이 문서의 문제' })).toBeInTheDocument();
    // Grouped row: the count is in Korean, the grouping is unchanged.
    expect(screen.getByLabelText('2회')).toBeInTheDocument();

    act(() => setLocale('en'));
    expect(screen.getByRole('heading', { name: 'Problems (2 in 1 kind)' })).toBeInTheDocument();
  });

  it('reference warnings and the assumed schema are labelled in Korean', () => {
    setLocale('ko');
    ed.state.errors = [{ ...err('dangling', 4), severity: 'warning', advisory: 'reference' }];
    ed.getActiveDocument = () => ({
      id: 'd1',
      schemaId: 'tei_lite',
      schemaSource: 'default',
      content: '',
      errors: [],
    });
    render(<StatusBar />);
    expect(screen.getByTestId('statusbar-references')).toHaveTextContent('참조 경고 1건');
    expect(screen.getByTestId('statusbar-schema')).toHaveTextContent(
      'TEI Lite (2) — 가정함, 선언 없음',
    );
  });
});

describe('right panel and Problems panel', () => {
  it('tabs are Korean', () => {
    setLocale('ko');
    render(<RightPanel />);
    for (const name of ['개요', '미리 보기', '문제', 'AI (데모)'])
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  });

  it('summary, counts and levels are Korean', () => {
    setLocale('ko');
    ws.batch = {
      results: [
        {
          path: 'a.xml',
          fileName: 'a.xml',
          schemaId: 'tei_lite',
          errors: [err('Unknown element <foo>', 3)],
          errorCount: 1,
          warningCount: 0,
          checkingLevel: 'limited',
        },
        {
          path: 'b.xml',
          fileName: 'b.xml',
          schemaId: 'tei_lite',
          errors: [],
          errorCount: 0,
          warningCount: 0,
          checkingLevel: 'full',
        },
      ],
      running: false,
      done: 2,
      total: 2,
      cancelled: false,
      skipped: 0,
    };
    render(<ProblemsPanel />);
    expect(screen.getByRole('button', { name: '프로젝트 폴더 검사' })).toBeInTheDocument();
    expect(screen.getByText(/파일 2개 검사함/)).toBeInTheDocument();
    expect(screen.getByText('오류 1건')).toBeInTheDocument();
    expect(screen.getByTestId('problems-levels')).toHaveTextContent(
      '검사 수준: 전체 검사 1개, 제한 검사 1개.',
    );
    expect(screen.getByRole('list', { name: 'a.xml의 문제' })).toBeInTheDocument();
  });
});

describe('diagnostics list', () => {
  it('default location and tooltip follow the language', () => {
    setLocale('ko');
    render(
      <GroupedDiagnosticList
        errors={[err('Unknown element <bar>', 4)]}
        onSelect={() => {}}
        label="x"
      />,
    );
    const row = screen.getByRole('button', { name: /4행, 1열/ });
    expect(row).toHaveAttribute('title', '4행으로 이동');
  });
});

describe('Schematron', () => {
  const ruleSet = {
    source: 'project',
    enabled: true,
    schema: { name: 'house.sch', phase: null },
    summary: {
      name: 'house.sch',
      semantics: '1.0',
      queryBinding: null,
      active: 4,
      skipped: 1,
      skips: [{ where: 'rule tei:p', reason: 'not supported', count: 2 }],
      pending: 0,
      needsXPath2: false,
      engineStatus: 'not-needed',
    },
  };

  it('counts button and rules dialog are Korean, and switch while open', () => {
    status.ruleSets = [ruleSet];
    setLocale('ko');
    render(<SchematronCountsButton />);
    const button = screen.getByTestId('schematron-counts');
    expect(button).toHaveTextContent('Schematron: 활성 4 · 건너뜀 1');
    fireEvent.click(button);
    expect(screen.getByRole('heading', { name: 'Schematron 규칙' })).toBeInTheDocument();
    expect(screen.getByText('프로젝트 규칙: house.sch')).toBeInTheDocument();
    expect(screen.getByText('XPath 1.0 규칙 (queryBinding 없음)', { exact: false })).toBeTruthy();
    expect(screen.getByTestId('schematron-skip')).toHaveTextContent('검사 2개: not supported');

    act(() => setLocale('en'));
    expect(screen.getByRole('heading', { name: 'Schematron rules' })).toBeInTheDocument();
    expect(screen.getByText('Project rules: house.sch')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('the English formatter used by the problem report stays English', () => {
    setLocale('ko');
    expect(formatRuleSetCounts({ active: 3, skipped: 2 })).toBe('3 active · 2 skipped');
    expect(localizedRuleSetCounts(t, { active: 3, skipped: 2 })).toBe('활성 3 · 건너뜀 2');
    expect(localizedSemanticsLabel(t, { semantics: '2.0', queryBinding: 'xslt2' })).toBe(
      'XPath 2.0 규칙 (queryBinding "xslt2")',
    );
  });
});

describe('problem report dialog', () => {
  it('UI is Korean, the report text stays English', () => {
    vi.stubGlobal('__APP_VERSION__', '0.0.0-test');
    setLocale('ko');
    render(<ProblemReportDialog open onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: '문제 보고' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '보고 내용 복사' })).toBeInTheDocument();
    const details = screen.getByLabelText('함께 보낼 세부 정보') as HTMLTextAreaElement;
    expect(/[가-힣]/.test(details.value)).toBe(false);
  });
});

describe('editor chrome and preview', () => {
  it('breadcrumb placeholder is Korean', () => {
    setLocale('ko');
    render(<BreadcrumbBar />);
    expect(screen.getByText('문서 경로 없음')).toBeInTheDocument();
  });

  it('preview parse errors follow the language (cache keyed by it)', () => {
    const broken = '<TEI><p></TEI>';
    const en = teiToHtmlCached(broken);
    expect(en).toContain('XML Parse Error');
    const ko = teiToHtmlCached(
      broken,
      { parseError: (d) => `XML 구문 분석 오류: ${d}`, unparsable: 'x' },
      'ko',
    );
    expect(ko).toContain('XML 구문 분석 오류');
  });
});
