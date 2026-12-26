/**
 * UI language, files area (v0.10.1): the file explorer, the file dialogs,
 * the insert dialogs, the AI demo panel, notifications and the messages made
 * outside React (save / drop / tree-scan notices) follow the UI language —
 * and an open dialog switches with it, without being reopened.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { setLocale } from '../src/i18n/i18n';
import { reloadPreferences } from '../src/settings/preferences';
import { FileExplorer } from '../src/components/FileExplorer/FileExplorer';
import { NewDocumentDialog } from '../src/components/FileDialog/NewDocumentDialog';
import { RecoveryDialog } from '../src/components/FileDialog/RecoveryDialog';
import { AlertDialog } from '../src/components/FileDialog/AlertDialog';
import { ConfirmDialog } from '../src/components/FileDialog/ConfirmDialog';
import CharacterPalette from '../src/components/Insert/CharacterPalette';
import SnippetsDialog from '../src/components/Insert/SnippetsDialog';
import { AIPanel } from '../src/components/AI/AIPanel';
import { ToastProvider } from '../src/components/Toast/Toast';
import { useToast } from '../src/components/Toast/useToast';
import { useDroppedFiles } from '../src/hooks/useDroppedFiles';
import { describeTreeScanProblems } from '../src/file/fileSystemAccess';
import type { FileTreeNode } from '../src/types/workspace';
import type { AIMessage } from '../src/ai/types';

const ws = vi.hoisted(() => ({
  state: {
    rootHandle: null as unknown,
    rootName: 'corpus' as string | null,
    fileTree: [] as unknown[],
    isLoading: false,
  },
  isSupported: true,
  openWorkspace: vi.fn(),
  closeWorkspace: vi.fn(),
  refreshFileTree: vi.fn(),
  toggleDirectory: vi.fn(),
}));
const intake = vi.hoisted(() => ({
  openDocument: vi.fn(),
  openFileHandle: vi.fn(),
  loadSchemaText: vi.fn(),
  openDroppedFiles: vi.fn(() => ({ opened: 2, lastOpened: 'b.xml' })),
}));
const ai = vi.hoisted(() => ({
  state: { authStatus: 'mock', messages: [] as AIMessage[], isLoading: false, error: null },
  sendMessage: vi.fn(),
  clearMessages: vi.fn(),
}));
vi.mock('../src/store/useWorkspace', () => ({ useWorkspace: () => ws }));
vi.mock('../src/components/SchemaIntake/useSchemaIntake', () => ({
  useSchemaIntake: () => intake,
}));
vi.mock('../src/store/useEditor', () => ({
  useEditor: () => ({
    state: { content: '', errors: [] },
    getSelection: () => '',
    createNewTab: vi.fn(),
  }),
}));
vi.mock('../src/ai/useAI', () => ({ useAI: () => ai }));
vi.mock('../src/hooks/useActiveSchema', () => ({ useActiveSchema: () => null }));
vi.mock('../src/store/useCursor', () => ({ useCursor: () => ({ line: 1, column: 1 }) }));
vi.mock('idb-keyval', () => ({
  createStore: () => 'own store',
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => {}),
  del: vi.fn(async () => {}),
  keys: vi.fn(async () => []),
  update: vi.fn(async () => {}),
}));

// jsdom has no scrolling.
Element.prototype.scrollIntoView = vi.fn();

beforeEach(() => {
  localStorage.clear();
  reloadPreferences();
  void setLocale('ko');
});
afterEach(() => {
  cleanup();
  void setLocale('en');
  localStorage.clear();
  reloadPreferences();
});

describe('files area in Korean', () => {
  it('file explorer: welcome screen and the open project', () => {
    ws.state.rootHandle = null;
    const { unmount } = render(<FileExplorer />, { wrapper: ToastProvider });
    expect(screen.getByText('탐색기')).toBeInTheDocument();
    expect(screen.getByText('프로젝트나 파일 열기')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /프로젝트 열기/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /파일 열기/ })).toBeInTheDocument();
    unmount();

    ws.state.rootHandle = {};
    ws.state.fileTree = [];
    render(<FileExplorer />, { wrapper: ToastProvider });
    expect(screen.getByRole('tree', { name: 'corpus의 파일' })).toBeInTheDocument();
    expect(screen.getByText('XML 파일이 없습니다')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '파일 목록 새로 고침' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '프로젝트 닫기' })).toBeInTheDocument();
  });

  it('file explorer: the context menu of a file', () => {
    const file: FileTreeNode = {
      name: 'schema.rng',
      path: 'schema.rng',
      type: 'file',
      handle: { kind: 'file', name: 'schema.rng' } as FileSystemHandle,
    };
    ws.state.rootHandle = {};
    ws.state.fileTree = [file];
    render(<FileExplorer />, { wrapper: ToastProvider });
    fireEvent.contextMenu(screen.getByRole('treeitem', { name: 'schema.rng' }));
    for (const label of ['열기', '스키마로 사용', '경로 복사', '이름 복사']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('new document dialog switches language while open', () => {
    void setLocale('en');
    render(<NewDocumentDialog open onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'New TEI Document' })).toBeInTheDocument();
    expect(screen.getByText('Verse')).toBeInTheDocument();
    act(() => void setLocale('ko'));
    expect(screen.getByRole('dialog', { name: '새 TEI 문서' })).toBeInTheDocument();
    expect(screen.getByText('운문')).toBeInTheDocument();
    expect(screen.getByText('연(lg)과 번호를 매긴 행(l)으로 이루어진 시')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '만들기' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '취소' })).toBeInTheDocument();
    act(() => void setLocale('en'));
    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
  });

  it('recovery prompt', () => {
    render(
      <RecoveryDialog
        snapshots={[
          {
            documents: [
              { fileName: 'a.xml', content: '<a/>' },
              { fileName: null, content: '<b/>' },
            ],
            timestamp: 0,
            sourceKey: 'k',
            instanceId: 'i',
          },
        ]}
        onRecover={async () => ({ failed: [], persisted: true })}
        onClose={() => {}}
      />,
    );
    const dialog = screen.getByRole('alertdialog', { name: '문서 2개 복구' });
    expect(dialog).toHaveAccessibleDescription(
      /자동 저장된 문서 2개를 찾았습니다: a\.xml, 제목 없음/,
    );
    expect(screen.getByRole('button', { name: '복구' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '버리기' })).toBeInTheDocument();
  });

  it('alert and confirm dialogs: default buttons', () => {
    render(<AlertDialog open message="x" onClose={() => {}} />);
    expect(screen.getByRole('button', { name: '확인' })).toBeInTheDocument();
    cleanup();
    render(<ConfirmDialog open message="y" onConfirm={() => {}} onCancel={() => {}} />);
    expect(screen.getByRole('button', { name: '확인' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '취소' })).toBeInTheDocument();
  });

  it('special-character palette: labels and group names', () => {
    render(<CharacterPalette open onClose={() => {}} onInsert={() => {}} />);
    expect(screen.getByRole('dialog', { name: '특수 문자 삽입' })).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: '영문 이름이나 코드 포인트로 문자 검색' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '결합 부호' })).toBeInTheDocument();
    expect(screen.getByText('문자 참조(&#x…;)로 삽입')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '삽입' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: /문자 검색/ }), {
      target: { value: 'zzzz-nothing' },
    });
    expect(screen.getByText('“zzzz-nothing”에 맞는 문자가 없습니다.')).toBeInTheDocument();
    expect(screen.getByText(/^0개 · ↑↓ 선택/)).toBeInTheDocument();
  });

  it('snippets dialog: built-in names, form and delete question switch with the language', async () => {
    render(<SnippetsDialog open onClose={() => {}} onInsert={() => {}} />);
    await act(async () => {}); // the user's snippets have been read
    expect(screen.getByRole('dialog', { name: '스니펫' })).toBeInTheDocument();
    expect(screen.getByText('쪽 나눔 (pb)')).toBeInTheDocument();
    expect(screen.getAllByText('기본 제공').length).toBeGreaterThan(0);
    // A built-in snippet's copy gets the Korean name.
    fireEvent.click(screen.getByRole('button', { name: '복사…' }));
    expect(screen.getByRole('dialog', { name: '새 스니펫' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue(
      '제목이 있는 구획 (div / head) (사본)',
    );
    act(() => void setLocale('en'));
    expect(screen.getByRole('dialog', { name: 'New snippet' })).toBeInTheDocument();
    // An empty name: the problem is worded in the language shown NOW.
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: ' ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Give the snippet a name.')).toBeInTheDocument();
    act(() => void setLocale('ko'));
    expect(screen.getByText('스니펫 이름을 입력하세요.')).toBeInTheDocument();
  });

  it('AI demo panel', () => {
    ai.state.messages = [];
    render(<AIPanel />);
    expect(screen.getByText('TEI 도우미')).toBeInTheDocument();
    expect(screen.getByText('빠른 작업:')).toBeInTheDocument();
    expect(screen.getByTestId('ai-demo-notice')).toHaveTextContent(/^데모 전용/);
    expect(screen.getByTitle('메시지 보내기 (Enter)')).toBeInTheDocument();
  });

  it('notifications region and dismiss button', () => {
    function Show() {
      const { info } = useToast();
      return <button onClick={() => info('hello')}>show</button>;
    }
    render(
      <ToastProvider>
        <Show />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByText('show'));
    expect(screen.getByRole('region', { name: '알림' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '알림 닫기' })).toBeInTheDocument();
  });

  it('messages made outside React: tree scan and dropped files', async () => {
    expect(describeTreeScanProblems({ unreadable: ['locked'], tooDeep: ['l1/l2/l3'] })).toBe(
      '파일 트리가 완전하지 않습니다: 폴더 1개를 읽지 못했습니다(locked); 폴더 1개는 너무 깊이 들어 있어 살펴보지 않았습니다(l1/l2/l3). 그 안의 파일은 표시되지 않고 검사되지도 않습니다.',
    );
    const { result } = renderHook(() => useDroppedFiles(), { wrapper: ToastProvider });
    await act(() =>
      result.current({
        files: [new File(['<a/>'], 'a.xml'), new File(['<b/>'], 'b.xml'), new File(['x'], 'x.png')],
      }),
    );
    expect(screen.getByText('파일 2개를 열었습니다')).toBeInTheDocument();
    expect(screen.getByText('XML이 아닌 파일 1개를 건너뛰었습니다')).toBeInTheDocument();
  });
});
