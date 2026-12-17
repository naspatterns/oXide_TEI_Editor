import { useState, useCallback, useMemo } from 'react';
import { useEditor } from '../../store/useEditor';
import { useWrapSelection } from '../../hooks/useWrapSelection';
import type { ViewMode } from '../../types/editor';
import { MenuBar, type MenuDefinition } from './MenuBar';
import { SchemaSelector } from './SchemaSelector';
import { SchematronSelector } from './SchematronSelector';
import { WrapTagDialog } from './WrapTagDialog';
import { SearchPanel } from './SearchPanel';
import { XPathSearch } from './XPathSearch';
import { Tooltip } from '../Tooltip/Tooltip';
import logoUrl from '../../../imgs/logo-oxygen-style.svg';
import './Toolbar.css';

import { shortcutLabel } from '../../utils/appShortcuts';
import { setPreference, usePreference } from '../../settings/preferences';
import { LOCALES, LOCALE_NAMES, setLocale, useLocale, useT } from '../../i18n/i18n';
import { isEmbedMode } from '../../embed/embedMode';

/** Embed mode (v0.10.0): no file pickers, no new/closed documents, no workspace. */
const EMBED = isEmbedMode();

const IS_MAC = typeof navigator !== 'undefined' && navigator.platform.toUpperCase().includes('MAC');

interface Props {
  onNewDocument: () => void;
  onNewEmptyTab: () => void;
  onOpenFile: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onCloseTab: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onFind: () => void;
  onReplace: () => void;
  onToggleExplorer: () => void;
  onToggleTheme: () => void;
  onCommandPalette: () => void;
  onKeyboardShortcuts: () => void;
  onReportProblem: () => void;
  onAbout: () => void;
  onSpecialCharacters: () => void;
  onSnippets: () => void;
  /** Copy a link that carries the document (v0.10.0). */
  onCopyLink?: () => void;
}

export function Toolbar({
  onNewDocument,
  onNewEmptyTab,
  onOpenFile,
  onSave,
  onSaveAs,
  onCloseTab,
  onUndo,
  onRedo,
  onFind,
  onReplace,
  onToggleExplorer,
  onToggleTheme,
  onCommandPalette,
  onKeyboardShortcuts,
  onReportProblem,
  onAbout,
  onSpecialCharacters,
  onSnippets,
  onCopyLink,
}: Props) {
  // Settings shown in the View menu (v0.8.0).
  const referenceChecks = usePreference('referenceChecks');
  const locale = useLocale();
  const t = useT();
  const { state, setViewMode, getSelection } = useEditor();
  const wrapSelection = useWrapSelection();
  const [wrapDialogOpen, setWrapDialogOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedText, setSelectedText] = useState('');

  const handleWrapClick = useCallback(() => {
    const selection = getSelection();
    if (!selection) {
      return;
    }
    setSelectedText(selection);
    setWrapDialogOpen(true);
  }, [getSelection]);

  const handleWrap = useCallback(
    (tagName: string) => {
      wrapSelection(tagName);
      setWrapDialogOpen(false);
      setSelectedText('');
    },
    [wrapSelection],
  );

  const menus = useMemo<MenuDefinition[]>(
    () => [
      {
        label: 'File',
        items: EMBED
          ? [{ label: 'Save', shortcut: shortcutLabel('save'), action: onSave }]
          : [
              {
                label: 'New Document',
                shortcut: shortcutLabel('newDocument'),
                action: onNewDocument,
              },
              {
                label: 'New Empty Tab',
                shortcut: shortcutLabel('newEmptyTab'),
                action: onNewEmptyTab,
              },
              { divider: true, label: '' },
              { label: 'Open File', shortcut: shortcutLabel('openFile'), action: onOpenFile },
              { divider: true, label: '' },
              { label: 'Save', shortcut: shortcutLabel('save'), action: onSave },
              { label: 'Save As...', shortcut: shortcutLabel('saveAs'), action: onSaveAs },
              ...(onCopyLink ? [{ label: t('link.copy'), action: onCopyLink }] : []),
              { divider: true, label: '' },
              { label: 'Close Tab', shortcut: shortcutLabel('closeTab'), action: onCloseTab },
            ],
      },
      {
        label: 'Edit',
        items: [
          { label: 'Undo', shortcut: 'Ctrl+Z', action: onUndo },
          // The keys the editor really binds (v0.6.3): Ctrl+Y / ⇧⌘Z.
          { label: 'Redo', shortcut: IS_MAC ? 'Cmd+Shift+Z' : 'Ctrl+Y', action: onRedo },
          { divider: true, label: '' },
          { label: 'Find', shortcut: 'Ctrl+F', action: onFind },
          // No key of its own: Ctrl+F opens the same panel (with Replace).
          { label: 'Replace', action: onReplace },
        ],
      },
      {
        label: 'View',
        items: [
          ...(EMBED
            ? []
            : [
                {
                  label: 'Toggle File Explorer',
                  shortcut: shortcutLabel('toggleExplorer'),
                  action: onToggleExplorer,
                },
                { divider: true, label: '' },
              ]),
          { label: 'Code View', action: () => setViewMode('editor') },
          { label: 'Split View', action: () => setViewMode('split') },
          { label: 'Preview', action: () => setViewMode('preview') },
          { divider: true, label: '' },
          { label: 'Toggle Dark/Light Theme', action: onToggleTheme },
          {
            label: 'Check References (#id pointers, URIs)',
            checked: referenceChecks,
            action: () => setPreference('referenceChecks', !referenceChecks),
          },
          { divider: true, label: '' },
          ...LOCALES.map((l) => ({
            label: `${t('settings.language')}: ${LOCALE_NAMES[l]}`,
            checked: locale === l,
            radio: true,
            action: () => setLocale(l),
          })),
          { divider: true, label: '' },
          {
            label: 'Command Palette',
            shortcut: shortcutLabel('commandPalette'),
            action: onCommandPalette,
          },
        ],
      },
      {
        label: 'Insert',
        items: [
          {
            label: 'Special Character…',
            shortcut: shortcutLabel('specialCharacters'),
            action: onSpecialCharacters,
          },
          { label: 'Snippet…', action: onSnippets },
        ],
      },
      {
        label: 'Help',
        items: [
          { label: 'Keyboard Shortcuts', action: onKeyboardShortcuts },
          { label: 'Report a Problem…', action: onReportProblem },
          { divider: true, label: '' },
          { label: 'About oXide TEI Editor', action: onAbout },
        ],
      },
    ],
    [
      onNewDocument,
      onNewEmptyTab,
      onOpenFile,
      onSave,
      onSaveAs,
      onCloseTab,
      onUndo,
      onRedo,
      onFind,
      onReplace,
      onToggleExplorer,
      onToggleTheme,
      onCommandPalette,
      onKeyboardShortcuts,
      onReportProblem,
      onAbout,
      setViewMode,
      onSpecialCharacters,
      onSnippets,
      onCopyLink,
      referenceChecks,
      locale,
      t,
    ],
  );

  return (
    <>
      {/* Left section: Logo + Menu bar */}
      <div className="toolbar-section toolbar-left">
        <img src={logoUrl} alt="oXide TEI Editor" className="toolbar-logo" />
        <MenuBar menus={menus} />
      </div>

      {/* Center section: Schema (emphasized) + Edit tools */}
      <div className="toolbar-section toolbar-center">
        <div className="toolbar-group schema-group">
          <span className="schema-label">Schema</span>
          <SchemaSelector />
          {/* Rule files come from a file picker; the host supplies them in embed mode. */}
          {!EMBED && <SchematronSelector />}
        </div>
        <div className="toolbar-separator" />
        <div className="toolbar-group">
          <XPathSearch />
        </div>
        <div className="toolbar-separator" />
        <div className="toolbar-group">
          <Tooltip content="Wrap selection with tag" shortcut="Select text first">
            <button onClick={handleWrapClick}>Wrap</button>
          </Tooltip>
          <Tooltip content="Search for tags" shortcut="Ctrl+Shift+F">
            <button
              onClick={() => setSearchOpen((prev) => !prev)}
              className={searchOpen ? 'toolbar-btn-active' : ''}
            >
              Search
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Right section: View mode */}
      <div className="toolbar-section toolbar-right">
        <div className="toolbar-group">
          {(['editor', 'split', 'preview'] as ViewMode[]).map((mode) => (
            <Tooltip key={mode} content={`${mode.charAt(0).toUpperCase() + mode.slice(1)} view`}>
              <button
                className={state.viewMode === mode ? 'toolbar-btn-active' : ''}
                onClick={() => setViewMode(mode)}
              >
                {mode === 'editor' ? 'Code' : mode === 'split' ? 'Split' : 'Preview'}
              </button>
            </Tooltip>
          ))}
        </div>
      </div>

      {/* Wrap Tag Dialog */}
      <WrapTagDialog
        open={wrapDialogOpen}
        onClose={() => setWrapDialogOpen(false)}
        onWrap={handleWrap}
        selectedText={selectedText}
      />

      {/* Search Panel */}
      <SearchPanel open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
