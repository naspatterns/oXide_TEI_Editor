/**
 * Snippets (v0.8.0, plan R6 item 4): insert, create, edit, delete. A modal
 * dialog loaded on demand.
 *
 * Built-in snippets (common TEI structures) are read-only; "Copy" starts a
 * new user snippet from one. User snippets live in IndexedDB
 * (file/snippetStore.ts): every save/delete reports success or the reason it
 * failed, shown here. Editing and the delete question happen INSIDE this
 * dialog, so two dialogs never share one Escape.
 *
 * Snippet text is shown as text (never as HTML) and inserted as text.
 */
import { useCallback, useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import {
  BUILT_IN_SNIPPETS,
  deleteSnippet,
  loadSnippets,
  saveSnippet,
  SNIPPET_PROBLEM_TEXT,
  type Snippet,
} from '../../file/snippetStore';
import './InsertDialogs.css';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Insert this snippet body at the editor's selection. */
  onInsert: (body: string) => void;
}

type Mode =
  | { kind: 'list' }
  | { kind: 'edit'; id?: string; name: string; body: string }
  | { kind: 'delete'; snippet: Snippet };

export default function SnippetsDialog({ open, onClose, onInsert }: Props) {
  const [mode, setMode] = useState<Mode>({ kind: 'list' });
  // Escape: back to the list from a form, else close.
  const onEscape = useCallback(() => {
    if (mode.kind === 'list') onClose();
    else setMode({ kind: 'list' });
  }, [mode.kind, onClose]);
  const dialogRef = useDialogFocus(open, onEscape);
  const titleId = useId();
  const listId = useId();
  const [userSnippets, setUserSnippets] = useState<Snippet[]>([]);
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const refresh = useCallback(async () => {
    const result = await loadSnippets();
    setUserSnippets(result.snippets);
    if (result.failed) {
      setMessage({
        kind: 'error',
        text: 'Your snippets could not be read: the browser storage is not available. Built-in snippets still work.',
      });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadSnippets().then((result) => {
      if (cancelled) return;
      setUserSnippets(result.snippets);
      setMessage(
        result.failed
          ? {
              kind: 'error',
              text: 'Your snippets could not be read: the browser storage is not available. Built-in snippets still work.',
            }
          : null,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const all = useMemo(() => [...userSnippets, ...BUILT_IN_SNIPPETS], [userSnippets]);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q === ''
      ? all
      : all.filter((s) => s.name.toLowerCase().includes(q) || s.body.toLowerCase().includes(q));
  }, [all, query]);
  const current = Math.min(active, Math.max(0, results.length - 1));

  // Switching between the list, the form and the delete question moves focus
  // to that part's first control (the dialog keeps it trapped).
  useEffect(() => {
    if (!open) return;
    dialogRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [mode.kind, open, dialogRef]);

  if (!open) return null;

  const optionId = (i: number) => `${listId}-opt-${i}`;
  const move = (to: number) => {
    const next = Math.max(0, Math.min(results.length - 1, to));
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' });
  };
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      move(current + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      move(current - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const s = results[current];
      if (s) onInsert(s.body);
    }
  };

  const save = async () => {
    if (mode.kind !== 'edit') return;
    const result = await saveSnippet({ id: mode.id, name: mode.name, body: mode.body });
    if (!result.ok) {
      setMessage({ kind: 'error', text: SNIPPET_PROBLEM_TEXT[result.reason] });
      return;
    }
    setMessage({ kind: 'info', text: `Saved “${mode.name.trim()}”.` });
    setMode({ kind: 'list' });
    await refresh();
  };

  const remove = async (snippet: Snippet) => {
    const result = await deleteSnippet(snippet.id);
    setMessage(
      result.ok
        ? { kind: 'info', text: `Deleted “${snippet.name}”.` }
        : { kind: 'error', text: SNIPPET_PROBLEM_TEXT[result.reason] },
    );
    setMode({ kind: 'list' });
    await refresh();
  };

  const selected = results[current];

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="alert-dialog insert-dialog snippets-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="snippets-dialog"
      >
        <h2 id={titleId} className="dialog-title">
          {mode.kind === 'edit' ? (mode.id ? 'Edit snippet' : 'New snippet') : 'Snippets'}
        </h2>
        {message && (
          <p
            className={`insert-dialog-message ${message.kind}`}
            role={message.kind === 'error' ? 'alert' : 'status'}
            data-testid="snippets-message"
          >
            {message.text}
          </p>
        )}

        {mode.kind === 'list' && (
          <>
            <div className="insert-dialog-controls">
              <input
                type="search"
                className="insert-dialog-search"
                data-autofocus
                value={query}
                placeholder="Search snippets"
                aria-label="Search snippets"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={results.length > 0 ? optionId(current) : undefined}
                aria-autocomplete="list"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onSearchKey}
              />
              <button type="button" onClick={() => setMode({ kind: 'edit', name: '', body: '' })}>
                New…
              </button>
            </div>
            <ul id={listId} className="insert-dialog-list" role="listbox" aria-label="Snippets">
              {results.map((s, i) => (
                <li
                  key={s.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === current}
                  className={`insert-dialog-item${i === current ? ' active' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setActive(i)}
                  onDoubleClick={() => onInsert(s.body)}
                >
                  <span className="insert-dialog-item-text">
                    <span className="insert-dialog-item-name">
                      {s.name}
                      {s.builtIn && <span className="insert-dialog-badge">built-in</span>}
                    </span>
                    <span className="insert-dialog-item-meta snippet-preview">
                      {s.body.split('\n')[0]}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {results.length === 0 && (
              <p className="insert-dialog-empty">No snippet matches “{query}”.</p>
            )}
            {selected && (
              <pre className="snippet-body-preview" aria-label={`Text of ${selected.name}`}>
                {selected.body}
              </pre>
            )}
            <p className="insert-dialog-hint">
              ${'{cursor}'} marks where the caret goes, ${'{selection}'} is replaced by the selected
              text.
            </p>
            <div className="dialog-actions">
              {selected && !selected.builtIn && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setMode({
                        kind: 'edit',
                        id: selected.id,
                        name: selected.name,
                        body: selected.body,
                      })
                    }
                  >
                    Edit…
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode({ kind: 'delete', snippet: selected })}
                  >
                    Delete…
                  </button>
                </>
              )}
              {selected?.builtIn && (
                <button
                  type="button"
                  onClick={() =>
                    setMode({ kind: 'edit', name: `${selected.name} (copy)`, body: selected.body })
                  }
                >
                  Copy…
                </button>
              )}
              <button type="button" onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="dialog-primary"
                disabled={!selected}
                onClick={() => selected && onInsert(selected.body)}
              >
                Insert
              </button>
            </div>
          </>
        )}

        {mode.kind === 'edit' && (
          <form
            className="snippet-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="snippet-form-label">
              Name
              <input
                type="text"
                data-autofocus
                value={mode.name}
                maxLength={200}
                onChange={(e) => setMode({ ...mode, name: e.target.value })}
              />
            </label>
            <label className="snippet-form-label">
              Text
              <textarea
                value={mode.body}
                rows={8}
                spellCheck={false}
                onChange={(e) => setMode({ ...mode, body: e.target.value })}
              />
            </label>
            <div className="dialog-actions">
              <button type="button" onClick={() => setMode({ kind: 'list' })}>
                Cancel
              </button>
              <button type="submit" className="dialog-primary">
                Save
              </button>
            </div>
          </form>
        )}

        {mode.kind === 'delete' && (
          <div className="snippet-delete" role="group" aria-label="Delete snippet">
            <p>Delete the snippet “{mode.snippet.name}”? This cannot be undone.</p>
            <div className="dialog-actions">
              <button type="button" data-autofocus onClick={() => setMode({ kind: 'list' })}>
                Keep
              </button>
              <button
                type="button"
                className="dialog-danger"
                onClick={() => void remove(mode.snippet)}
              >
                Delete
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
