/**
 * Special-character palette (v0.8.0, plan R6 item 4). A modal dialog loaded
 * on demand (its own chunk with the character table).
 *
 * - Type to search by name ("macron", "dot below"), alias, group, code point
 *   ("U+0101") or the character itself.
 * - ↑/↓, PageUp/PageDown, Home/End move through the list; Enter (or a click)
 *   inserts the character at the editor's selection and closes the dialog.
 * - Enter while an IME composition is in progress only finishes the
 *   composition — nothing is inserted.
 * - The editor keeps its selection while the dialog is open (focus moves to
 *   the search field, CodeMirror's selection state is untouched); focus goes
 *   back to the editor on close (useDialogFocus).
 */
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { useT } from '../../i18n/i18n';
import {
  CHARACTER_GROUPS,
  CHARACTERS,
  characterReference,
  codePoints,
  needsVisibleSample,
  searchCharacters,
  type CharacterEntry,
  type CharacterGroup,
} from './characterTable';
import './InsertDialogs.css';

type T = ReturnType<typeof useT>;

/** A group's name in the UI language (the table keeps the English name). */
function groupLabel(group: CharacterGroup, t: T): string {
  switch (group) {
    case 'Indic transliteration':
      return t('files.charGroup.indicTransliteration');
    case 'Semitic transliteration':
      return t('files.charGroup.semiticTransliteration');
    case 'Latin letters':
      return t('files.charGroup.latinLetters');
    case 'Combining marks':
      return t('files.charGroup.combiningMarks');
    case 'Punctuation':
      return t('files.charGroup.punctuation');
    case 'Editorial signs':
      return t('files.charGroup.editorialSigns');
    case 'Spaces and joiners':
      return t('files.charGroup.spacesAndJoiners');
    case 'Indic punctuation':
      return t('files.charGroup.indicPunctuation');
    case 'East Asian punctuation':
      return t('files.charGroup.eastAsianPunctuation');
    case 'Greek':
      return t('files.charGroup.greek');
  }
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Insert this text at the editor's selection. */
  onInsert: (text: string) => void;
}

const PAGE = 8;

export default function CharacterPalette({ open, onClose, onInsert }: Props) {
  const t = useT();
  const dialogRef = useDialogFocus(open, onClose);
  const titleId = useId();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<CharacterGroup | ''>('');
  const [asReference, setAsReference] = useState(false);
  const [active, setActive] = useState(0);

  const results = useMemo(() => {
    const inGroup = group === '' ? CHARACTERS : CHARACTERS.filter((c) => c.group === group);
    return searchCharacters(query, inGroup);
  }, [query, group]);
  const current = Math.min(active, Math.max(0, results.length - 1));

  if (!open) return null;

  const insert = (entry: CharacterEntry | undefined) => {
    if (!entry) return;
    onInsert(asReference ? characterReference(entry.char) : entry.char);
  };
  const optionId = (i: number) => `${listId}-opt-${i}`;
  const move = (to: number) => {
    const next = Math.max(0, Math.min(results.length - 1, to));
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // IME: the Enter that ends a composition is not a command.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(current + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        move(current - 1);
        break;
      case 'PageDown':
        e.preventDefault();
        move(current + PAGE);
        break;
      case 'PageUp':
        e.preventDefault();
        move(current - PAGE);
        break;
      case 'Home':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          move(0);
        }
        break;
      case 'End':
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          move(results.length - 1);
        }
        break;
      case 'Enter':
        e.preventDefault();
        insert(results[current]);
        break;
    }
  };

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="alert-dialog insert-dialog character-palette"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="character-palette"
      >
        <h2 id={titleId} className="dialog-title">
          {t('files.palette.title')}
        </h2>
        <div className="insert-dialog-controls">
          <input
            type="search"
            className="insert-dialog-search"
            data-autofocus
            value={query}
            placeholder={t('files.palette.searchPlaceholder')}
            aria-label={t('files.palette.searchLabel')}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={results.length > 0 ? optionId(current) : undefined}
            aria-autocomplete="list"
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
          <select
            className="insert-dialog-select"
            aria-label={t('files.palette.groupLabel')}
            value={group}
            onChange={(e) => {
              setGroup(e.target.value as CharacterGroup | '');
              setActive(0);
            }}
          >
            <option value="">{t('files.palette.allGroups')}</option>
            {CHARACTER_GROUPS.map((g) => (
              <option key={g} value={g}>
                {groupLabel(g, t)}
              </option>
            ))}
          </select>
        </div>
        <label className="insert-dialog-option">
          <input
            type="checkbox"
            checked={asReference}
            onChange={(e) => setAsReference(e.target.checked)}
          />{' '}
          {t('files.palette.asReference')}
        </label>
        <ul
          id={listId}
          className="insert-dialog-list"
          role="listbox"
          aria-label={t('files.palette.listLabel')}
        >
          {results.map((entry, i) => (
            <li
              key={`${entry.group}:${entry.char}`}
              id={optionId(i)}
              role="option"
              aria-selected={i === current}
              className={`insert-dialog-item${i === current ? ' active' : ''}`}
              onMouseDown={(e) => e.preventDefault() /* keep focus in the search field */}
              onClick={() => insert(entry)}
            >
              <span className="character-sample" aria-hidden="true" lang="und">
                {needsVisibleSample(entry)
                  ? entry.group === 'Combining marks'
                    ? `◌${entry.char}`
                    : '⍽'
                  : entry.char}
              </span>
              <span className="insert-dialog-item-text">
                <span className="insert-dialog-item-name">{entry.name}</span>
                <span className="insert-dialog-item-meta">
                  {codePoints(entry.char)} · {groupLabel(entry.group, t)}
                </span>
              </span>
            </li>
          ))}
        </ul>
        {results.length === 0 && (
          <p className="insert-dialog-empty">{t('files.palette.noMatch', query)}</p>
        )}
        <p className="insert-dialog-hint" aria-live="polite">
          {t('files.palette.hint', results.length)}
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            {t('files.insert.close')}
          </button>
          <button
            type="button"
            className="dialog-primary"
            disabled={results.length === 0}
            onClick={() => insert(results[current])}
          >
            {t('files.insert.insert')}
          </button>
        </div>
      </div>
    </div>
  );
}
