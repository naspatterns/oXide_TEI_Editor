import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useEditor } from '../../store/useEditor';
import { useT } from '../../i18n/i18n';
import './SearchPanel.css';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface SearchResult {
  line: number;
  tagName: string;
  preview: string;
  matchStart: number;
  matchEnd: number;
}

/**
 * Search panel for finding XML tags in the document
 */
export function SearchPanel({ open, onClose }: Props) {
  const { state, scrollToLine } = useEditor();
  const t = useT();
  const [query, setQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'tag' | 'attr' | 'text'>('tag');
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when panel opens
  useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus();
    }
  }, [open]);

  // Search for matches in the content
  const results = useMemo(() => {
    if (!query.trim()) return [];

    const lines = state.content.split('\n');
    const matches: SearchResult[] = [];

    lines.forEach((line, idx) => {
      const lineNum = idx + 1;
      let pattern: RegExp;

      try {
        switch (searchMode) {
          case 'tag':
            // Search for tag names: <tagName or </tagName
            pattern = new RegExp(`</?${query}[\\s>/]`, 'gi');
            break;
          case 'attr':
            // Search for attribute values
            pattern = new RegExp(`${query}\\s*=\\s*["'][^"']*["']`, 'gi');
            break;
          case 'text':
            // Search in text content (simple substring)
            pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
            break;
        }
      } catch {
        // Invalid regex - fall back to substring
        pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      }

      let match;
      while ((match = pattern.exec(line)) !== null) {
        // Extract tag name from the match
        let tagName = query;
        if (searchMode === 'tag') {
          const tagMatch = line.slice(match.index).match(/<\/?([a-zA-Z_][\w.:_-]*)/);
          if (tagMatch) tagName = tagMatch[1];
        }

        // Create a preview with context
        const start = Math.max(0, match.index - 20);
        const end = Math.min(line.length, match.index + match[0].length + 30);
        let preview = line.slice(start, end).trim();
        if (start > 0) preview = '...' + preview;
        if (end < line.length) preview = preview + '...';

        matches.push({
          line: lineNum,
          tagName,
          preview,
          matchStart: match.index,
          matchEnd: match.index + match[0].length,
        });

        // Limit to prevent performance issues
        if (matches.length >= 100) break;
      }

      if (matches.length >= 100) return;
    });

    return matches;
  }, [state.content, query, searchMode]);

  const handleResultClick = useCallback(
    (result: SearchResult) => {
      scrollToLine(result.line);
    },
    [scrollToLine],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Claimed: in embed mode an unclaimed Escape goes to the host (v0.11.1).
        e.preventDefault();
        onClose();
      }
    },
    [onClose],
  );

  if (!open) return null;

  return (
    <div className="search-panel" onKeyDown={handleKeyDown}>
      <div className="search-panel-header">
        <h3>{t('app.search.title')}</h3>
        <button className="search-panel-close" onClick={onClose}>
          ×
        </button>
      </div>

      <div className="search-panel-controls">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('app.search.placeholder')}
          className="search-input"
        />
        <div className="search-mode-group">
          <button
            className={`search-mode-btn ${searchMode === 'tag' ? 'search-mode-active' : ''}`}
            onClick={() => setSearchMode('tag')}
            title={t('app.search.tagTip')}
          >
            {t('app.search.tag')}
          </button>
          <button
            className={`search-mode-btn ${searchMode === 'attr' ? 'search-mode-active' : ''}`}
            onClick={() => setSearchMode('attr')}
            title={t('app.search.attrTip')}
          >
            {t('app.search.attr')}
          </button>
          <button
            className={`search-mode-btn ${searchMode === 'text' ? 'search-mode-active' : ''}`}
            onClick={() => setSearchMode('text')}
            title={t('app.search.textTip')}
          >
            {t('app.search.text')}
          </button>
        </div>
      </div>

      <div className="search-panel-results">
        {query && results.length === 0 ? (
          <div className="search-no-results">{t('app.search.noMatches')}</div>
        ) : (
          results.map((result, idx) => (
            <div
              key={`${result.line}-${result.matchStart}-${idx}`}
              className="search-result-item"
              onClick={() => handleResultClick(result)}
            >
              <span className="search-result-line">{t('app.search.line', result.line)}</span>
              <span className="search-result-tag">
                {'<'}
                {result.tagName}
                {'>'}
              </span>
              <span className="search-result-preview">{result.preview}</span>
            </div>
          ))
        )}
        {results.length >= 100 && <div className="search-truncated">{t('app.search.limited')}</div>}
      </div>

      <div className="search-panel-footer">
        <span className="search-count">{t('app.search.count', results.length)}</span>
      </div>
    </div>
  );
}
