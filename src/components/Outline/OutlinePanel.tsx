import {
  memo,
  useMemo,
  useState,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useRef,
} from 'react';
import { useEditor } from '../../store/useEditor';
import {
  type OutlineRow,
  annotateTreeWithErrors,
  flattenOutline,
  parseXmlToTreeTolerant,
} from './outlineModel';
import { useSettledValue } from '../../hooks/useSettledValue';
import { useT } from '../../i18n/i18n';
import { useDiagnosticText } from '../../i18n/diagnosticText';
import './OutlinePanel.css';

const MIN_FONT_SIZE = 10;
const MAX_FONT_SIZE = 24;
const FONT_STEP = 2;
/** Rows rendered above and below the visible ones. */
const OVERSCAN = 12;

/** Fixed row height for a font size (rows are one line, never wrapped). */
function rowHeightFor(fontSize: number): number {
  return Math.max(22, Math.round(fontSize * 1.5) + 6);
}

/** One row of the tree (absolutely placed by the windowed list). */
const TreeRow = memo(function TreeRow({
  row,
  index,
  top,
  height,
  active,
  rowId,
  onToggle,
  onActivate,
}: {
  row: OutlineRow;
  index: number;
  top: number;
  height: number;
  active: boolean;
  rowId: string;
  onToggle: (index: number) => void;
  onActivate: (index: number) => void;
}) {
  const { node, depth, hasChildren, expanded } = row;
  const t = useT();
  const diag = useDiagnosticText();

  // Get display info
  const attrPreview =
    node.attributes['xml:id'] || node.attributes['n'] || node.attributes['type'] || '';

  // Compute node class based on error/warning state
  const nodeClass = [
    'tree-node-header',
    node.hasError ? 'tree-node-error' : '',
    node.hasWarning ? 'tree-node-warning' : '',
    active ? 'tree-node-active' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // Tooltip text (include error messages if present)
  const tooltipText = node.errorMessages?.length
    ? t('panels.lineMessage', node.line, node.errorMessages.map(diag).join(', '))
    : t('panels.line', node.line);

  return (
    <div
      id={rowId}
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={hasChildren ? expanded : undefined}
      aria-selected={active}
      className={nodeClass}
      style={{
        position: 'absolute',
        top,
        height,
        left: 0,
        right: 0,
        paddingLeft: `${depth * 16 + 4}px`,
      }}
      onClick={() => onActivate(index)}
      title={tooltipText}
      data-line={node.line}
      data-column={node.column}
    >
      {/* Error/warning icon */}
      {(node.hasError || node.hasWarning) && (
        <span className={`tree-node-status-icon ${node.hasError ? 'error' : 'warning'}`}>
          {node.hasError ? '⚠' : '⚡'}
        </span>
      )}
      {hasChildren ? (
        <span
          className={`tree-toggle ${expanded ? 'expanded' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(index);
          }}
        >
          ▶
        </span>
      ) : (
        <span className="tree-toggle-placeholder" />
      )}
      <span className="tree-node-name">{`<${node.name}>`}</span>
      {attrPreview && <span className="tree-node-attr">{attrPreview}</span>}
      {node.textContent && <span className="tree-node-text">{node.textContent}</span>}
    </div>
  );
});

export function OutlinePanel() {
  const { state, multiTabState, scrollToLine, setOutlineFontSize } = useEditor();
  const t = useT();
  const diag = useDiagnosticText();

  // The tree follows the text once typing pauses (v0.7.1): parsing a large
  // document on every keystroke — even deferred — was a long task per key.
  // useDeferredValue still keeps the re-render itself off urgent updates.
  const settledContent = useSettledValue(state.content, multiTabState.activeDocumentId);
  const deferredContent = useDeferredValue(settledContent);
  const deferredErrors = useDeferredValue(state.errors);

  // Parse keyed on CONTENT only — an error-only change (which happens on every
  // lint pass) must not trigger a full O(doc) re-parse.
  const parsed = useMemo(() => parseXmlToTreeTolerant(deferredContent), [deferredContent]);

  // Annotate keyed on the parse result + errors. annotateTreeWithErrors walks
  // iteratively (O(nodes)), so re-annotating on an error change is cheap.
  const { tree, parseIssues } = useMemo(
    () => ({
      // Schematron checks that could not run are not places in the text (v0.7.0).
      tree: parsed.root
        ? annotateTreeWithErrors(
            parsed.root,
            deferredErrors.filter((e) => e.notice !== 'skipped'),
          )
        : null,
      parseIssues: parsed.parseErrors,
    }),
    [parsed, deferredErrors],
  );

  // Expand/collapse choices by row key (child-index path).
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const rows = useMemo(() => (tree ? flattenOutline(tree, overrides) : []), [tree, overrides]);

  // ── Windowing (v0.7.1): only the rows in view (+ overscan) are in the DOM.
  const rowHeight = rowHeightFor(state.outlineFontSize);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 600 });
  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (el) setViewport({ top: el.scrollTop, height: el.clientHeight });
  }, []);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, tree]);
  const first = Math.max(0, Math.floor(viewport.top / rowHeight) - OVERSCAN);
  const last = Math.min(
    rows.length,
    Math.ceil((viewport.top + viewport.height) / rowHeight) + OVERSCAN,
  );

  // ── Keyboard: the tree is one tab stop; arrows move the active row
  // (aria-activedescendant, so a row need not be rendered to be "focused").
  const [activeIndex, setActiveIndex] = useState(0);
  const current = Math.min(activeIndex, Math.max(0, rows.length - 1));
  const idBase = useId();
  const rowId = (index: number) => `${idBase}-row-${index}`;

  const reveal = useCallback(
    (index: number) => {
      const row = rows[index];
      if (row) scrollToLine(row.node.line, row.node.column);
    },
    [rows, scrollToLine],
  );

  const toggle = useCallback(
    (index: number) => {
      const row = rows[index];
      if (!row?.hasChildren) return;
      setOverrides((prev) => new Map(prev).set(row.key, !row.expanded));
    },
    [rows],
  );

  const activate = useCallback(
    (index: number) => {
      setActiveIndex(index);
      reveal(index);
    },
    [reveal],
  );

  /** Make row `index` the active one and scroll it into view. */
  const moveTo = useCallback(
    (index: number) => {
      const target = Math.max(0, Math.min(rows.length - 1, index));
      setActiveIndex(target);
      const el = scrollRef.current;
      if (!el) return;
      const top = target * rowHeight;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + rowHeight > el.scrollTop + el.clientHeight)
        el.scrollTop = top + rowHeight - el.clientHeight;
    },
    [rows.length, rowHeight],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const row = rows[current];
      if (!row) return;
      const page = Math.max(1, Math.floor(viewport.height / rowHeight) - 1);
      switch (e.key) {
        case 'ArrowDown':
          moveTo(current + 1);
          break;
        case 'ArrowUp':
          moveTo(current - 1);
          break;
        case 'PageDown':
          moveTo(current + page);
          break;
        case 'PageUp':
          moveTo(current - page);
          break;
        case 'Home':
          moveTo(0);
          break;
        case 'End':
          moveTo(rows.length - 1);
          break;
        case 'ArrowRight':
          if (row.hasChildren && !row.expanded) toggle(current);
          else if (row.expanded) moveTo(current + 1);
          break;
        case 'ArrowLeft':
          if (row.expanded) toggle(current);
          else if (row.parentIndex >= 0) moveTo(row.parentIndex);
          break;
        case 'Enter':
        case ' ':
          reveal(current);
          break;
        default:
          return;
      }
      e.preventDefault();
    },
    [rows, current, viewport.height, rowHeight, moveTo, toggle, reveal],
  );

  const adjustOutlineFont = useCallback(
    (delta: number) => {
      const newSize = Math.max(
        MIN_FONT_SIZE,
        Math.min(MAX_FONT_SIZE, state.outlineFontSize + delta),
      );
      setOutlineFontSize(newSize);
    },
    [state.outlineFontSize, setOutlineFontSize],
  );

  return (
    <div
      className="outline-panel"
      style={{ '--outline-font-size': `${state.outlineFontSize}px` } as React.CSSProperties}
    >
      <div className="outline-header">
        <span className="outline-title">{t('panels.outline')}</span>
        <div className="outline-font-control">
          <button
            className="font-btn"
            onClick={() => adjustOutlineFont(-FONT_STEP)}
            disabled={state.outlineFontSize <= MIN_FONT_SIZE}
            title={t('panels.outline.fontSmaller')}
          >
            A−
          </button>
          <span className="font-size-value">{state.outlineFontSize}</span>
          <button
            className="font-btn"
            onClick={() => adjustOutlineFont(FONT_STEP)}
            disabled={state.outlineFontSize >= MAX_FONT_SIZE}
            title={t('panels.outline.fontLarger')}
          >
            A+
          </button>
        </div>
      </div>
      <div className="outline-content" ref={scrollRef} onScroll={measure}>
        {tree ? (
          <div
            className="outline-tree"
            role="tree"
            aria-label={t('panels.outline.tree')}
            tabIndex={0}
            aria-activedescendant={rows.length > 0 ? rowId(current) : undefined}
            onKeyDown={handleKeyDown}
            style={{ position: 'relative', height: rows.length * rowHeight }}
          >
            {rows.slice(first, last).map((row, i) => (
              <TreeRow
                key={row.key}
                row={row}
                index={first + i}
                top={(first + i) * rowHeight}
                height={rowHeight}
                active={first + i === current}
                rowId={rowId(first + i)}
                onToggle={toggle}
                onActivate={activate}
              />
            ))}
          </div>
        ) : parseIssues.length > 0 ? (
          // Show parse issues list when no tree is available
          <div className="outline-parse-issues">
            <div className="parse-issues-header">
              {t('panels.outline.parseIssues', parseIssues.length)}
            </div>
            {parseIssues.slice(0, 10).map((issue, i) => (
              <div
                key={i}
                className="parse-issue-item"
                onClick={() => scrollToLine(issue.line)}
                title={diag(issue.message)}
              >
                <span className="issue-line">{t('panels.lineShort', issue.line)}</span>
                <span className="issue-message">{diag(issue.message)}</span>
              </div>
            ))}
            {parseIssues.length > 10 && (
              <div className="parse-issues-more">
                {t('panels.outline.moreIssues', parseIssues.length - 10)}
              </div>
            )}
          </div>
        ) : (
          <div className="outline-error">
            {t('panels.outline.unparsable')}
            <br />
            {t('panels.outline.fixFirst')}
          </div>
        )}
      </div>
    </div>
  );
}
