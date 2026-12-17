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
  MAX_SNIPPET_BODY,
  MAX_SNIPPET_NAME,
  MAX_SNIPPETS,
  saveSnippet,
  type Snippet,
  type SnippetProblem,
} from '../../file/snippetStore';
import { useT } from '../../i18n/i18n';
import './InsertDialogs.css';

type T = ReturnType<typeof useT>;

/** Why a snippet could not be saved or deleted, in the UI language. */
function problemText(reason: SnippetProblem, t: T): string {
  switch (reason) {
    case 'empty-name':
      return t('files.snippets.problem.emptyName');
    case 'too-large':
      return t('files.snippets.problem.tooLarge', MAX_SNIPPET_NAME, MAX_SNIPPET_BODY);
    case 'too-many':
      return t('files.snippets.problem.tooMany', MAX_SNIPPETS);
    case 'not-found':
      return t('files.snippets.problem.notFound');
    case 'storage':
      return t('files.snippets.problem.storage');
  }
}

/** A built-in snippet's name in the UI language (the store keeps English). */
function builtInName(snippet: Snippet, t: T): string {
  switch (snippet.id) {
    case 'builtin:div':
      return t('files.snippet.div');
    case 'builtin:lg':
      return t('files.snippet.lg');
    case 'builtin:note':
      return t('files.snippet.note');
    case 'builtin:choice-sic':
      return t('files.snippet.choiceSic');
    case 'builtin:choice-abbr':
      return t('files.snippet.choiceAbbr');
    case 'builtin:name-person':
      return t('files.snippet.namePerson');
    case 'builtin:gap':
      return t('files.snippet.gap');
    case 'builtin:pb':
      return t('files.snippet.pb');
    default:
      return snippet.name;
  }
}

/** A notice in the dialog; its text is made at render, in the UI language. */
type Message = { kind: 'error' | 'info'; text: (t: T) => string };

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
  const t = useT();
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
  const [message, setMessage] = useState<Message | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const refresh = useCallback(async () => {
    const result = await loadSnippets();
    setUserSnippets(result.snippets);
    if (result.failed) {
      setMessage({ kind: 'error', text: (tr) => tr('files.snippets.readFailed') });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadSnippets().then((result) => {
      if (cancelled) return;
      setUserSnippets(result.snippets);
      setMessage(
        result.failed ? { kind: 'error', text: (tr) => tr('files.snippets.readFailed') } : null,
      );
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Built-in snippets are shown (and searched) by their name in the UI language.
  const all = useMemo(
    () => [...userSnippets, ...BUILT_IN_SNIPPETS.map((s) => ({ ...s, name: builtInName(s, t) }))],
    [userSnippets, t],
  );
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
      const { reason } = result;
      setMessage({ kind: 'error', text: (tr) => problemText(reason, tr) });
      return;
    }
    const name = mode.name.trim();
    setMessage({ kind: 'info', text: (tr) => tr('files.snippets.saved', name) });
    setMode({ kind: 'list' });
    await refresh();
  };

  const remove = async (snippet: Snippet) => {
    const result = await deleteSnippet(snippet.id);
    setMessage(
      result.ok
        ? { kind: 'info', text: (tr) => tr('files.snippets.deleted', snippet.name) }
        : { kind: 'error', text: (tr) => problemText(result.reason, tr) },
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
          {mode.kind === 'edit'
            ? mode.id
              ? t('files.snippets.editTitle')
              : t('files.snippets.newTitle')
            : t('files.snippets.title')}
        </h2>
        {message && (
          <p
            className={`insert-dialog-message ${message.kind}`}
            role={message.kind === 'error' ? 'alert' : 'status'}
            data-testid="snippets-message"
          >
            {message.text(t)}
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
                placeholder={t('files.snippets.search')}
                aria-label={t('files.snippets.search')}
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
                {t('files.snippets.new')}
              </button>
            </div>
            <ul
              id={listId}
              className="insert-dialog-list"
              role="listbox"
              aria-label={t('files.snippets.title')}
            >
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
                      {s.builtIn && (
                        <span className="insert-dialog-badge">{t('files.snippets.builtIn')}</span>
                      )}
                    </span>
                    <span className="insert-dialog-item-meta snippet-preview">
                      {s.body.split('\n')[0]}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {results.length === 0 && (
              <p className="insert-dialog-empty">{t('files.snippets.noMatch', query)}</p>
            )}
            {selected && (
              <pre
                className="snippet-body-preview"
                aria-label={t('files.snippets.textOf', selected.name)}
              >
                {selected.body}
              </pre>
            )}
            <p className="insert-dialog-hint">{t('files.snippets.hint')}</p>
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
                    {t('files.snippets.edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode({ kind: 'delete', snippet: selected })}
                  >
                    {t('files.snippets.delete')}
                  </button>
                </>
              )}
              {selected?.builtIn && (
                <button
                  type="button"
                  onClick={() =>
                    setMode({
                      kind: 'edit',
                      name: t('files.snippets.copyName', selected.name),
                      body: selected.body,
                    })
                  }
                >
                  {t('files.snippets.copy')}
                </button>
              )}
              <button type="button" onClick={onClose}>
                {t('files.insert.close')}
              </button>
              <button
                type="button"
                className="dialog-primary"
                disabled={!selected}
                onClick={() => selected && onInsert(selected.body)}
              >
                {t('files.insert.insert')}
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
              {t('files.snippets.name')}
              <input
                type="text"
                data-autofocus
                value={mode.name}
                maxLength={200}
                onChange={(e) => setMode({ ...mode, name: e.target.value })}
              />
            </label>
            <label className="snippet-form-label">
              {t('files.snippets.text')}
              <textarea
                value={mode.body}
                rows={8}
                spellCheck={false}
                onChange={(e) => setMode({ ...mode, body: e.target.value })}
              />
            </label>
            <div className="dialog-actions">
              <button type="button" onClick={() => setMode({ kind: 'list' })}>
                {t('files.dialog.cancel')}
              </button>
              <button type="submit" className="dialog-primary">
                {t('files.snippets.save')}
              </button>
            </div>
          </form>
        )}

        {mode.kind === 'delete' && (
          <div className="snippet-delete" role="group" aria-label={t('files.snippets.deleteLabel')}>
            <p>{t('files.snippets.deleteQuestion', mode.snippet.name)}</p>
            <div className="dialog-actions">
              <button type="button" data-autofocus onClick={() => setMode({ kind: 'list' })}>
                {t('files.snippets.keep')}
              </button>
              <button
                type="button"
                className="dialog-danger"
                onClick={() => void remove(mode.snippet)}
              >
                {t('files.snippets.deleteConfirm')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
