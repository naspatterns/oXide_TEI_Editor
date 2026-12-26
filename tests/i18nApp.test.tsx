/**
 * UI translation, app area (v0.10.1): the menu bar and toolbar, the schema
 * and rules controls, tag/XPath search, the wrap dialog, Help, the command
 * palette and the context menu show Korean when Korean is chosen — and
 * follow a language switch while mounted, open menus and dialogs included.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act, fireEvent, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { setLocale, translate } from '../src/i18n/i18n';
import { reloadPreferences } from '../src/settings/preferences';
import { ToastProvider } from '../src/components/Toast/Toast';
import { SchemaProvider } from '../src/store/SchemaContext';
import { WorkspaceProvider } from '../src/store/WorkspaceContext';
import { EditorProvider } from '../src/store/EditorContext';
import { CursorProvider } from '../src/store/CursorContext';
import { SchemaIntakeProvider } from '../src/components/SchemaIntake/SchemaIntake';
import { Toolbar } from '../src/components/Toolbar/Toolbar';
import { HelpDialog } from '../src/components/Toolbar/HelpDialog';
import { CustomSchemasDialog } from '../src/components/Toolbar/CustomSchemasDialog';
import { WrapTagDialog } from '../src/components/Toolbar/WrapTagDialog';
import { CommandPalette, type Command } from '../src/components/CommandPalette/CommandPalette';
import { ContextMenu } from '../src/components/ContextMenu/ContextMenu';
import { SHORTCUT_SECTIONS } from '../src/components/Toolbar/helpShortcuts';
import { APP_SHORTCUTS } from '../src/utils/appShortcuts';
import { evaluateXPath } from '../src/components/Toolbar/xpathEvaluator';
import type { SchemaInfo } from '../src/types/schema';

const idb = vi.hoisted(() => ({ data: new Map<string, unknown>() }));
vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async (k: string) => idb.data.get(k)),
  set: vi.fn(async (k: string, v: unknown) => void idb.data.set(k, v)),
  del: vi.fn(async (k: string) => void idb.data.delete(k)),
  keys: vi.fn(async () => [...idb.data.keys()]),
  update: vi.fn(async (k: string, updater: (old: unknown) => unknown) => {
    idb.data.set(k, updater(idb.data.get(k)));
  }),
}));

beforeEach(() => {
  idb.data.clear();
  localStorage.clear();
  reloadPreferences();
});
afterEach(async () => {
  cleanup();
  await setLocale('en');
});

function Providers({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <SchemaProvider>
        <WorkspaceProvider>
          <EditorProvider>
            <CursorProvider>
              <SchemaIntakeProvider>{children}</SchemaIntakeProvider>
            </CursorProvider>
          </EditorProvider>
        </WorkspaceProvider>
      </SchemaProvider>
    </ToastProvider>
  );
}

const noop = () => {};
function renderToolbar() {
  return render(
    <Providers>
      <Toolbar
        onNewDocument={noop}
        onNewEmptyTab={noop}
        onOpenFile={noop}
        onSave={noop}
        onSaveAs={noop}
        onCloseTab={noop}
        onUndo={noop}
        onRedo={noop}
        onFind={noop}
        onReplace={noop}
        onToggleExplorer={noop}
        onToggleTheme={noop}
        onCommandPalette={noop}
        onKeyboardShortcuts={noop}
        onReportProblem={noop}
        onAbout={noop}
        onSpecialCharacters={noop}
        onSnippets={noop}
        onCopyLink={noop}
      />
    </Providers>,
  );
}

describe('toolbar and menus (app area)', () => {
  it('shows the menu bar, toolbar and schema controls in Korean', async () => {
    await setLocale('ko');
    renderToolbar();
    for (const name of ['파일', '편집', '보기', '삽입', '도움말'])
      expect(screen.getByRole('menuitem', { name })).toBeTruthy();
    expect(screen.getByText('스키마')).toBeTruthy();
    expect(screen.getByRole('button', { name: '감싸기' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '코드' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '불러오기…' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '규칙...' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: '현재 문서의 스키마' })).toBeTruthy();

    // Tag search panel.
    fireEvent.click(screen.getByRole('button', { name: '검색' }));
    expect(screen.getByRole('heading', { name: '검색' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '태그' })).toBeTruthy();
    expect(screen.getByText('0건 일치')).toBeTruthy();
  });

  it('an open menu follows a language switch (en → ko) without a reload', async () => {
    renderToolbar();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Help' }));
    const menu = screen.getByRole('menu', { name: 'Help' });
    expect(within(menu).getByRole('menuitem', { name: 'Keyboard Shortcuts' })).toBeTruthy();

    await act(() => setLocale('ko'));
    const ko = screen.getByRole('menu', { name: '도움말' });
    expect(within(ko).getByRole('menuitem', { name: '단축키' })).toBeTruthy();
    expect(within(ko).getByRole('menuitem', { name: '문제 보고…' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: '파일' })).toBeTruthy();
  });

  it('XPath search controls in Korean; the evaluator says which of its errors it is', async () => {
    await setLocale('ko');
    renderToolbar();
    const input = screen.getByPlaceholderText('//p, //div[@type], ...');
    fireEvent.change(input, { target: { value: '//p' } });
    expect(screen.getByTitle('지우기')).toBeTruthy();
    // The English `error` stays (tests, report); the UI shows its own text by kind.
    expect(evaluateXPath('<a><b></a>', '//b')).toMatchObject({
      error: 'Invalid XML document',
      errorKind: 'xml',
    });
  });

  it('the wrap dialog in Korean', async () => {
    await setLocale('ko');
    render(
      <Providers>
        <WrapTagDialog open onClose={noop} onWrap={noop} selectedText="text" />
      </Providers>,
    );
    expect(screen.getByText('선택 영역을 태그로 감싸기')).toBeTruthy();
    expect(screen.getByPlaceholderText('태그 이름을 입력하거나 걸러 보세요...')).toBeTruthy();
    expect(screen.getByRole('button', { name: '취소' })).toBeTruthy();
  });
});

describe('Help (app area)', () => {
  it('an open Help dialog switches language (en → ko)', async () => {
    render(<HelpDialog open onClose={noop} />);
    expect(screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toBeTruthy();
    expect(screen.getByText('Fold block')).toBeTruthy();

    await act(() => setLocale('ko'));
    const dialog = screen.getByRole('dialog', { name: '단축키' });
    expect(within(dialog).getByText('블록 접기')).toBeTruthy();
    expect(within(dialog).getByText('편집기')).toBeTruthy();
    expect(within(dialog).getByText('파일과 탭')).toBeTruthy();
    expect(within(dialog).getByText('새 문서(템플릿에서)')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '닫기' })).toBeTruthy();
    expect(within(dialog).queryByText('Fold block')).toBeNull();
  });

  it('every shortcut keeps its English description (lookups, tests) next to its key', () => {
    for (const s of SHORTCUT_SECTIONS.flatMap((x) => x.shortcuts))
      expect(s.description).toBe(translate('en', s.descriptionKey));
    for (const s of APP_SHORTCUTS) expect(s.description).toBe(translate('en', s.descriptionKey));
  });
});

describe('dialogs and palette (app area)', () => {
  it('the uploaded-schemas dialog in Korean', async () => {
    await setLocale('ko');
    const schema = {
      id: 'custom_poem',
      name: 'poem',
      sourceFileName: 'poem.rng',
      elements: [{ name: 'a' }, { name: 'b' }],
    } as unknown as SchemaInfo;
    render(
      <CustomSchemasDialog
        open
        schemas={[schema]}
        usage={{ custom_poem: 1 }}
        onRemove={noop}
        onClose={noop}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: '올린 스키마' });
    expect(within(dialog).getByText('poem.rng · 요소 2개 · 열린 문서 1개가 사용 중')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '스키마 poem 지우기' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '닫기' })).toBeTruthy();
  });

  it('the command palette groups and searches by the Korean category name', async () => {
    await setLocale('ko');
    // jsdom has no layout: the palette scrolls the selected command into view.
    Element.prototype.scrollIntoView ??= () => {};
    const commands: Command[] = [
      { id: 'a', label: '저장', category: 'File', action: noop },
      { id: 'b', label: '단축키', category: 'Help', action: noop },
    ];
    render(<CommandPalette open onClose={noop} commands={commands} />);
    expect(screen.getByRole('listbox', { name: '명령' })).toBeTruthy();
    expect(screen.getByText('파일')).toBeTruthy();
    expect(screen.getByText('도움말')).toBeTruthy();
    expect(screen.getByText('↵ 선택')).toBeTruthy();
    const search = screen.getByRole('textbox', { name: '명령 검색' });
    fireEvent.change(search, { target: { value: '도움' } });
    expect(screen.queryByText('저장')).toBeNull();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('일치하는 명령이 없습니다')).toBeTruthy();
  });

  it('the context menu has a Korean name', async () => {
    await setLocale('ko');
    render(<ContextMenu x={0} y={0} items={[]} onClose={noop} />);
    expect(screen.getByRole('menu', { name: '컨텍스트 메뉴' })).toBeTruthy();
  });

  it('counted messages choose their own English wording', () => {
    expect(translate('en', 'app.search.count', 1)).toBe('1 match');
    expect(translate('en', 'app.search.count', 3)).toBe('3 matches');
    expect(translate('en', 'app.customSchemas.meta', 'x.rng', 1, 2)).toBe(
      'x.rng · 1 element · used by 2 open documents',
    );
    expect(translate('en', 'app.intake.schemaLoaded', 'poem', 7, 6, null, 1)).toBe(
      'Schema loaded: poem — 7 elements from 6 files',
    );
    expect(translate('ko', 'app.recovery.recovered', 3)).toBe('문서 3개를 복구했습니다');
  });
});
