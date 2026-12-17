import { useCallback, useState } from 'react';
import { useWorkspace } from '../../store/useWorkspace';
import { useSchemaIntake } from '../SchemaIntake/useSchemaIntake';
import { useToast } from '../Toast/useToast';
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
          `Could not open ${handle.name}: ${error instanceof Error ? error.message : 'unknown error'}`,
          8000,
        );
      }
    },
    [openFileHandle, toast],
  );

  // Use a schema file from the tree for the active document
  const handleUseAsSchema = useCallback(
    async (node: FileTreeNode) => {
      try {
        const content = await readFileContent(node.handle as FileSystemFileHandle);
        await loadSchemaText(content, node.name, { assign: 'active', workspacePath: node.path });
      } catch (error) {
        toast.error(
          `Could not read ${node.name}: ${error instanceof Error ? error.message : 'unknown error'}`,
          8000,
        );
      }
    },
    [loadSchemaText, toast],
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
              label: 'Open',
              icon: '📄',
              action: () => handleOpenFile(contextNode.path, contextNode.handle),
            } as MenuItem,
            ...(/\.rng$/i.test(contextNode.name)
              ? [
                  {
                    id: 'use-as-schema',
                    label: 'Use as Schema',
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
        label: 'Copy Path',
        icon: '📋',
        action: handleCopyPath,
      },
      {
        id: 'copy-name',
        label: 'Copy Name',
        icon: '📝',
        action: () => navigator.clipboard.writeText(contextNode.name),
      },
    ];
  }, [contextNode, handleCopyPath, handleOpenFile, handleUseAsSchema]);

  // Handle opening a single file (without workspace)
  const handleOpenSingleFile = useCallback(async () => {
    try {
      const { content, fileName, fileHandle } = await openFile();
      if (fileHandle) await openFileHandle(fileHandle, { content });
      else openDocument(content, fileName, null, null);
    } catch (error) {
      if (!isUserCancelledError(error)) {
        toast.error(
          `Could not open file: ${error instanceof Error ? error.message : 'unknown error'}`,
          8000,
        );
      }
    }
  }, [openDocument, openFileHandle, toast]);

  // Not supported in this browser (directory picker)
  if (!isSupported) {
    return (
      <div className="file-explorer">
        <div className="file-explorer-header">
          <span className="file-explorer-title">EXPLORER</span>
        </div>
        <div className="file-explorer-empty">
          <div className="file-explorer-welcome">
            <div className="welcome-icon">📂</div>
            <p className="welcome-text">Open a file to get started</p>
            <p className="welcome-hint">
              Project folders are supported in Chrome and Edge browsers
            </p>
          </div>
          <div className="file-explorer-buttons">
            <button className="file-explorer-btn primary" onClick={handleOpenSingleFile}>
              <span className="btn-icon">📄</span>
              <span className="btn-label">Open File</span>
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
          <span className="file-explorer-title">EXPLORER</span>
        </div>
        <div className="file-explorer-empty">
          <div className="file-explorer-welcome">
            <div className="welcome-icon">📂</div>
            <p className="welcome-text">Open a project or file</p>
            <p className="welcome-hint">
              Choose a project folder to browse multiple files, or open a single document
            </p>
          </div>
          <div className="file-explorer-buttons">
            <button className="file-explorer-btn primary" onClick={openWorkspace}>
              <span className="btn-icon">📁</span>
              <span className="btn-label">Open Project</span>
            </button>
            <button className="file-explorer-btn secondary" onClick={handleOpenSingleFile}>
              <span className="btn-icon">📄</span>
              <span className="btn-label">Open File</span>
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
          <span className="file-explorer-title">EXPLORER</span>
        </div>
        <div className="file-explorer-loading">
          <span>Loading...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="file-explorer">
      <div className="file-explorer-header">
        <span className="file-explorer-title">EXPLORER</span>
        <div className="file-explorer-actions">
          <button
            className="file-explorer-action-btn"
            onClick={refreshFileTree}
            aria-label="Refresh file list"
            title="Refresh"
          >
            ↻
          </button>
          <button
            className="file-explorer-action-btn"
            onClick={closeWorkspace}
            aria-label="Close project"
            title="Close Project"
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
        aria-label={`Files in ${state.rootName ?? 'project'}`}
      >
        {state.fileTree.length === 0 ? (
          <div className="file-explorer-empty-tree">
            <p>No XML files found</p>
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
