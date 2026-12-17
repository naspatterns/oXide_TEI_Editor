import { useCallback, useState } from 'react';
import { useEditor } from '../../store/useEditor';
import { useFileDrop } from '../../hooks/useFileDrop';
import { useConfirmedTabClose } from '../../hooks/useConfirmedTabClose';
import { ContextMenu, type MenuItem, type MenuDivider } from '../ContextMenu/ContextMenu';
import { useContextMenu } from '../ContextMenu/useContextMenu';
import { ConfirmDialog } from '../FileDialog/ConfirmDialog';
import './EditorTabBar.css';

const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 24;
const FONT_STEP = 2;

export function EditorTabBar() {
  const { multiTabState, setActiveTab, closeTab, getDocument, setEditorFontSize } = useEditor();
  const { tabOrder, activeDocumentId } = multiTabState;
  const { isDragOver, dragProps } = useFileDrop();

  const {
    pending: closeConfirm,
    requestClose,
    confirm: confirmClose,
    cancel: cancelClose,
  } = useConfirmedTabClose();

  // Context menu state
  const contextMenu = useContextMenu();
  const [contextTabId, setContextTabId] = useState<string | null>(null);

  // Tab closing with dirty-document confirmation (shared with App-level
  // Close Tab entry points)

  const handleTabClick = useCallback(
    (id: string) => {
      setActiveTab(id);
    },
    [setActiveTab],
  );

  // Tabs pattern: one tab stop, arrows move between tabs (and activate),
  // Delete closes the focused tab (through the dirty guard).
  const handleTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>, id: string) => {
      if (e.target !== e.currentTarget) return; // a key on the close button
      const index = tabOrder.indexOf(id);
      let target: string | undefined;
      switch (e.key) {
        case 'ArrowRight':
          target = tabOrder[(index + 1) % tabOrder.length];
          break;
        case 'ArrowLeft':
          target = tabOrder[(index - 1 + tabOrder.length) % tabOrder.length];
          break;
        case 'Home':
          target = tabOrder[0];
          break;
        case 'End':
          target = tabOrder[tabOrder.length - 1];
          break;
        case 'Enter':
        case ' ':
          e.preventDefault();
          setActiveTab(id);
          return;
        case 'Delete':
          e.preventDefault();
          requestClose(id);
          return;
        default:
          return;
      }
      e.preventDefault();
      if (!target || target === id) return;
      setActiveTab(target);
      e.currentTarget.parentElement
        ?.querySelector<HTMLElement>(`[data-tab-id="${target}"]`)
        ?.focus();
    },
    [tabOrder, setActiveTab, requestClose],
  );

  const handleTabContextMenu = useCallback(
    (e: React.MouseEvent, id: string) => {
      setContextTabId(id);
      contextMenu.open(e);
    },
    [contextMenu],
  );

  const handleCloseTab = useCallback(
    (e: React.MouseEvent, id: string) => {
      e.stopPropagation();
      requestClose(id);
    },
    [requestClose],
  );

  const handleCloseOthers = useCallback(() => {
    if (!contextTabId) return;
    tabOrder
      .filter((id) => id !== contextTabId)
      .forEach((id) => {
        const doc = getDocument(id);
        if (!doc?.isDirty) {
          closeTab(id);
        }
      });
  }, [contextTabId, tabOrder, closeTab, getDocument]);

  const handleCloseAll = useCallback(() => {
    tabOrder.forEach((id) => {
      const doc = getDocument(id);
      if (!doc?.isDirty) {
        closeTab(id);
      }
    });
  }, [tabOrder, closeTab, getDocument]);

  const handleCopyPath = useCallback(() => {
    if (!contextTabId) return;
    const doc = getDocument(contextTabId);
    if (doc?.filePath) {
      navigator.clipboard.writeText(doc.filePath);
    }
  }, [contextTabId, getDocument]);

  const adjustEditorFont = useCallback(
    (delta: number) => {
      const newSize = Math.max(
        MIN_FONT_SIZE,
        Math.min(MAX_FONT_SIZE, multiTabState.editorFontSize + delta),
      );
      setEditorFontSize(newSize);
    },
    [multiTabState.editorFontSize, setEditorFontSize],
  );

  // Build context menu items
  const contextMenuItems: (MenuItem | MenuDivider)[] = contextTabId
    ? [
        {
          id: 'close',
          label: 'Close',
          shortcut: 'Ctrl+W',
          icon: '✕',
          action: () => requestClose(contextTabId),
        },
        {
          id: 'close-others',
          label: 'Close Others',
          icon: '⊟',
          action: handleCloseOthers,
          disabled: tabOrder.length <= 1,
        },
        {
          id: 'close-all',
          label: 'Close All',
          icon: '⊠',
          action: handleCloseAll,
        },
        { type: 'divider' as const },
        {
          id: 'copy-path',
          label: 'Copy Path',
          icon: '📋',
          action: handleCopyPath,
          disabled: !getDocument(contextTabId)?.filePath,
        },
      ]
    : [];

  // No tabs open
  if (tabOrder.length === 0) {
    return null;
  }

  return (
    <div className={`editor-tab-bar ${isDragOver ? 'drag-over' : ''}`} {...dragProps}>
      <div className="editor-tabs" role="tablist" aria-label="Open documents">
        {tabOrder.map((id) => {
          const doc = getDocument(id);
          if (!doc) return null;

          const isActive = id === activeDocumentId;

          return (
            <div
              key={id}
              className={`editor-tab ${isActive ? 'active' : ''}`}
              onClick={() => handleTabClick(id)}
              onContextMenu={(e) => handleTabContextMenu(e, id)}
              onKeyDown={(e) => handleTabKeyDown(e, id)}
              title={doc.filePath || doc.fileName}
              role="tab"
              aria-selected={isActive}
              aria-label={doc.isDirty ? `${doc.fileName} (unsaved changes)` : doc.fileName}
              tabIndex={isActive ? 0 : -1}
              data-tab-id={id}
            >
              <span className="tab-dirty-indicator">{doc.isDirty ? '●' : ''}</span>
              <span className="tab-name">{doc.fileName}</span>
              <button
                className="tab-close-btn"
                onClick={(e) => handleCloseTab(e, id)}
                title="Close tab"
                aria-label={`Close ${doc.fileName}`}
                tabIndex={-1}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      <div className="editor-font-control">
        <button
          className="font-btn"
          onClick={() => adjustEditorFont(-FONT_STEP)}
          disabled={multiTabState.editorFontSize <= MIN_FONT_SIZE}
          title="Decrease editor font size"
          aria-label="Decrease editor font size"
        >
          A−
        </button>
        <span className="font-size-value">{multiTabState.editorFontSize}</span>
        <button
          className="font-btn"
          onClick={() => adjustEditorFont(FONT_STEP)}
          disabled={multiTabState.editorFontSize >= MAX_FONT_SIZE}
          title="Increase editor font size"
          aria-label="Increase editor font size"
        >
          A+
        </button>
      </div>

      {/* Context Menu */}
      {contextMenu.isOpen && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems}
          onClose={contextMenu.close}
        />
      )}

      {/* Close Confirmation Dialog */}
      <ConfirmDialog
        open={closeConfirm !== null}
        title="Unsaved Changes"
        message={`"${closeConfirm?.fileName}" has unsaved changes. Close anyway?`}
        confirmLabel="Close"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={confirmClose}
        onCancel={cancelClose}
      />
    </div>
  );
}
