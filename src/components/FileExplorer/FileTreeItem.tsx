import { memo, useCallback, useState } from 'react';
import { useWorkspace } from '../../store/useWorkspace';
import type { FileTreeNode } from '../../types/workspace';
import { setDragData, INTERNAL_DRAG_TYPE } from '../../utils/dragDropUtils';

interface FileTreeItemProps {
  node: FileTreeNode;
  depth: number;
  onFileClick: (path: string, handle: FileSystemHandle) => void;
  onContextMenu?: (e: React.MouseEvent, node: FileTreeNode) => void;
}

/** Get icon for file based on extension */
function getFileIcon(fileName: string): string {
  const ext = fileName.toLowerCase().slice(fileName.lastIndexOf('.'));
  switch (ext) {
    case '.xml':
      return '📄';
    case '.tei':
      return '📜';
    case '.rng':
      return '📋';
    default:
      return '📄';
  }
}

export const FileTreeItem = memo(function FileTreeItem({
  node,
  depth,
  onFileClick,
  onContextMenu,
}: FileTreeItemProps) {
  const { toggleDirectory } = useWorkspace();
  const [isDragging, setIsDragging] = useState(false);

  const handleClick = useCallback(() => {
    if (node.type === 'directory') {
      toggleDirectory(node.path);
    } else {
      onFileClick(node.path, node.handle);
    }
  }, [node, toggleDirectory, onFileClick]);

  // Tree pattern: Enter/Space activate, Right/Left expand/collapse, Up/Down
  // move between the visible rows.
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return;
      const row = e.currentTarget;
      const move = (delta: number) => {
        const rows = Array.from(
          row.closest('[role="tree"]')?.querySelectorAll<HTMLElement>('.file-tree-item') ?? [],
        );
        rows[rows.indexOf(row) + delta]?.focus();
      };
      switch (e.key) {
        case 'Enter':
        case ' ':
          e.preventDefault();
          handleClick();
          break;
        case 'ArrowDown':
          e.preventDefault();
          move(1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          move(-1);
          break;
        case 'ArrowRight':
          if (node.type !== 'directory') return;
          e.preventDefault();
          if (node.isExpanded) move(1);
          else toggleDirectory(node.path);
          break;
        case 'ArrowLeft':
          if (node.type !== 'directory' || !node.isExpanded) return;
          e.preventDefault();
          toggleDirectory(node.path);
          break;
        default:
          break;
      }
    },
    [node, handleClick, toggleDirectory],
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onContextMenu?.(e, node);
    },
    [node, onContextMenu],
  );

  // ─── Drag Handlers (only for files) ───

  const handleDragStart = useCallback(
    (e: React.DragEvent) => {
      if (node.type === 'directory') {
        e.preventDefault();
        return;
      }

      // Store drag data and get ID
      const dragId = setDragData({
        filePath: node.path,
        fileHandle: node.handle as FileSystemFileHandle,
        fileName: node.name,
      });

      e.dataTransfer.setData(INTERNAL_DRAG_TYPE, dragId);
      e.dataTransfer.effectAllowed = 'copy';
      setIsDragging(true);
    },
    [node],
  );

  const handleDragEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  const isFolder = node.type === 'directory';
  const icon = isFolder ? (node.isExpanded ? '📂' : '📁') : getFileIcon(node.name);

  return (
    <div className="file-tree-item-container" role="none">
      <div
        className={`file-tree-item ${isFolder ? 'folder' : 'file'} ${isDragging ? 'dragging' : ''}`}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
        role="treeitem"
        tabIndex={0}
        aria-level={depth + 1}
        aria-expanded={isFolder ? Boolean(node.isExpanded) : undefined}
        aria-label={node.name}
        title={node.path}
        draggable={!isFolder}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        {isFolder && (
          <span className={`tree-chevron ${node.isExpanded ? 'expanded' : ''}`} aria-hidden="true">
            ▶
          </span>
        )}
        <span className="file-icon" aria-hidden="true">
          {icon}
        </span>
        <span className="file-name">{node.name}</span>
      </div>

      {isFolder && node.isExpanded && node.children && (
        <div className="file-tree-children" role="group">
          {node.children.map((child) => (
            <FileTreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              onFileClick={onFileClick}
              onContextMenu={onContextMenu}
            />
          ))}
        </div>
      )}
    </div>
  );
});
