import { useCallback, useState } from 'react';
import { useWorkspace } from '../../store/useWorkspace';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { useToast } from '../Toast/useToast';
import { useT } from '../../i18n/i18n';
import { openFile, readFileContent, isUserCancelledError } from '../../file/fileSystemAccess';
import { ContextMenu, type MenuItem, type MenuDivider } from '../ContextMenu/ContextMenu';
import { useContextMenu } from '../ContextMenu/useContextMenu';
import { FileTreeItem } from './FileTreeItem';
import type { FileTreeNode } from '../../types/workspace';
import './FileExplorer.css';

export function FileExplorer() {
  const { state, isSupported, openWorkspace, closeWorkspace, refreshFileTree } = useWorkspace();
  const { openDocument, openFileHandle, loadSchemaText } = useSchemaIntake();
  const toast = useToast();
  const t = useT();

  // Context menu state
  const contextMenu = useContextMenu();
  const [contextNode, setContextNode] = useState<FileTreeNode | null>(null);

  // Handle opening a file from the tree. openDocument resolves the schema
  // the document declares (looking in this workspace first) and asks before
  // turning a RELAX NG schema file into a document tab.
  const handleOpenFile = useCallback(
    async (path: string, handle: FileSystemHandle) => {
      if (handle.kind !== 'file') return;

      try {
        // An already-open file (also one opened through the picker) is
        // switched to, never opened in a second tab.
        await openFileHandle(handle as FileSystemFileHandle, { filePath: path });
      } catch (error) {
        toast.error(
          t(
            'files.explorer.openFailed',
            handle.name,
            error instanceof Error ? error.message : t('intake.unknownError'),
          ),
          8000,
        );
      }
    },
    [openFileHandle, toast, t],
  );

  // Use a schema file from the tree for the active document
  const handleUseAsSchema = useCallback(
    async (node: FileTreeNode) => {
      try {
        const content = await readFileContent(node.handle as FileSystemFileHandle);
        await loadSchemaText(content, node.name, { assign: 'active', workspacePath: node.path });
      } catch (error) {
        toast.error(
          t(
            'files.explorer.readFailed',
            node.name,
            error instanceof Error ? error.message : t('intake.unknownError'),
          ),
          8000,
        );
      }
    },
    [loadSchemaText, toast, t],
  );

  // Handle file tree item context menu
  const handleTreeContextMenu = useCallback(
    (e: React.MouseEvent, node: FileTreeNode) => {
      setContextNode(node);
      contextMenu.open(e);
    },
    [contextMenu],
  );

  // Copy file/folder path
  const handleCopyPath = useCallback(() => {
    if (contextNode) {
      navigator.clipboard.writeText(contextNode.path);
    }
  }, [contextNode]);

  // Build context menu items for file tree
  const getContextMenuItems = useCallback((): (MenuItem | MenuDivider)[] => {
    if (!contextNode) return [];

    const isFile = contextNode.type === 'file';

    return [
      ...(isFile
        ? [
            {
              id: 'open',
              label: t('files.explorer.menuOpen'),
              icon: '📄',
              action: () => handleOpenFile(contextNode.path, contextNode.handle),
            } as MenuItem,
            ...(/\.rng$/i.test(contextNode.name)
              ? [
                  {
                    id: 'use-as-schema',
                    label: t('files.explorer.menuUseAsSchema'),
                    icon: '📋',
                    action: () => handleUseAsSchema(contextNode),
                  } as MenuItem,
                ]
              : []),
            { type: 'divider' as const } as MenuDivider,
          ]
        : []),
      {
        id: 'copy-path',
        label: t('files.explorer.menuCopyPath'),
        icon: '📋',
        action: handleCopyPath,
      },
      {
        id: 'copy-name',
        label: t('files.explorer.menuCopyName'),
        icon: '📝',
        action: () => navigator.clipboard.writeText(contextNode.name),
      },
    ];
  }, [contextNode, handleCopyPath, handleOpenFile, handleUseAsSchema, t]);

  // Handle opening a single file (without workspace)
  const handleOpenSingleFile = useCallback(async () => {
    try {
      const { content, fileName, fileHandle } = await openFile();
      if (fileHandle) await openFileHandle(fileHandle, { content });
      else openDocument(content, fileName, null, null);
    } catch (error) {
      if (!isUserCancelledError(error)) {
        toast.error(
          t(
            'files.explorer.openFileFailed',
            error instanceof Error ? error.message : t('intake.unknownError'),
          ),
          8000,
        );
      }
    }
  }, [openDocument, openFileHandle, toast, t]);

  // Not supported in this browser (directory picker)
  if (!isSupported) {
    return (
      <div className="file-explorer">
        <div className="file-explorer-header">
          <span className="file-explorer-title">{t('files.explorer.title')}</span>
        </div>
        <div className="file-explorer-empty">
          <div className="file-explorer-welcome">
            <div className="welcome-icon">📂</div>
            <p className="welcome-text">{t('files.explorer.getStarted')}</p>
            <p className="welcome-hint">{t('files.explorer.foldersHint')}</p>
          </div>
          <div className="file-explorer-buttons">
            <button className="file-explorer-btn primary" onClick={handleOpenSingleFile}>
              <span className="btn-icon">📄</span>
              <span className="btn-label">{t('files.explorer.openFile')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // No workspace open - show welcome screen with two options
  if (!state.rootHandle) {
    return (
      <div className="file-explorer">
        <div className="file-explorer-header">
          <span className="file-explorer-title">{t('files.explorer.title')}</span>
        </div>
        <div className="file-explorer-empty">
          <div className="file-explorer-welcome">
            <div className="welcome-icon">📂</div>
            <p className="welcome-text">{t('files.explorer.welcome')}</p>
            <p className="welcome-hint">{t('files.explorer.welcomeHint')}</p>
          </div>
          <div className="file-explorer-buttons">
            <button className="file-explorer-btn primary" onClick={openWorkspace}>
              <span className="btn-icon">📁</span>
              <span className="btn-label">{t('files.explorer.openProject')}</span>
            </button>
            <button className="file-explorer-btn secondary" onClick={handleOpenSingleFile}>
              <span className="btn-icon">📄</span>
              <span className="btn-label">{t('files.explorer.openFile')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Loading
  if (state.isLoading) {
    return (
      <div className="file-explorer">
        <div className="file-explorer-header">
          <span className="file-explorer-title">{t('files.explorer.title')}</span>
        </div>
        <div className="file-explorer-loading">
          <span>{t('files.explorer.loading')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="file-explorer">
      <div className="file-explorer-header">
        <span className="file-explorer-title">{t('files.explorer.title')}</span>
        <div className="file-explorer-actions">
          <button
            className="file-explorer-action-btn"
            onClick={refreshFileTree}
            aria-label={t('files.explorer.refreshLabel')}
            title={t('files.explorer.refresh')}
          >
            ↻
          </button>
          <button
            className="file-explorer-action-btn"
            onClick={closeWorkspace}
            aria-label={t('files.explorer.closeLabel')}
            title={t('files.explorer.closeTitle')}
          >
            ✕
          </button>
        </div>
      </div>

      <div className="file-explorer-workspace-name">
        <span className="folder-icon">📁</span>
        <span className="workspace-name">{state.rootName}</span>
      </div>

      <div
        className="file-explorer-tree"
        role="tree"
        aria-label={t('files.explorer.treeLabel', state.rootName)}
      >
        {state.fileTree.length === 0 ? (
          <div className="file-explorer-empty-tree">
            <p>{t('files.explorer.noFiles')}</p>
          </div>
        ) : (
          state.fileTree.map((node) => (
            <FileTreeItem
              key={node.path}
              node={node}
              depth={0}
              onFileClick={handleOpenFile}
              onContextMenu={handleTreeContextMenu}
            />
          ))
        )}
      </div>

      {/* Context Menu */}
      {contextMenu.isOpen && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={getContextMenuItems()}
          onClose={contextMenu.close}
        />
      )}
    </div>
  );
}
