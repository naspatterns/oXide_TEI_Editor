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

import { shortcutLabel, type TextKey } from '../../utils/appShortcuts';
import { setPreference, usePreference } from '../../settings/preferences';
import { LOCALES, LOCALE_NAMES, setLocale, useLocale, useT } from '../../i18n/i18n';
import { isEmbedMode, useEmbedChrome, useHostThemed } from '../../embed/embedMode';

/** Embed mode (v0.10.0): no file pickers, no new/closed documents, no workspace. */
const EMBED = isEmbedMode();

/** View-mode buttons: tooltip and label keys (resolved at render). */
const VIEW_MODE_TEXT: Record<ViewMode, { tipKey: TextKey; labelKey: TextKey }> = {
  editor: { tipKey: 'app.toolbar.editorViewTip', labelKey: 'app.toolbar.code' },
  split: { tipKey: 'app.toolbar.splitViewTip', labelKey: 'app.toolbar.split' },
  preview: { tipKey: 'app.toolbar.previewViewTip', labelKey: 'app.toolbar.preview' },
};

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
  // An embedding page may hide the menu bar or the tools, and set the theme
  // itself (v0.11.0); outside embed mode everything is shown.
  const chrome = useEmbedChrome();
  const hostThemed = useHostThemed();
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
        label: t('app.menu.file'),
        items: EMBED
          ? [{ label: t('app.menu.save'), shortcut: shortcutLabel('save'), action: onSave }]
          : [
              {
                label: t('app.menu.newDocument'),
                shortcut: shortcutLabel('newDocument'),
                action: onNewDocument,
              },
              {
                label: t('app.menu.newEmptyTab'),
                shortcut: shortcutLabel('newEmptyTab'),
                action: onNewEmptyTab,
              },
              { divider: true, label: '' },
              {
                label: t('app.menu.openFile'),
                shortcut: shortcutLabel('openFile'),
                action: onOpenFile,
              },
              { divider: true, label: '' },
              { label: t('app.menu.save'), shortcut: shortcutLabel('save'), action: onSave },
              { label: t('app.menu.saveAs'), shortcut: shortcutLabel('saveAs'), action: onSaveAs },
              ...(onCopyLink ? [{ label: t('link.copy'), action: onCopyLink }] : []),
              { divider: true, label: '' },
              {
                label: t('app.menu.closeTab'),
                shortcut: shortcutLabel('closeTab'),
                action: onCloseTab,
              },
            ],
      },
      {
        label: t('app.menu.edit'),
        items: [
          { label: t('app.menu.undo'), shortcut: 'Ctrl+Z', action: onUndo },
          // The keys the editor really binds (v0.6.3): Ctrl+Y / ⇧⌘Z.
          {
            label: t('app.menu.redo'),
            shortcut: IS_MAC ? 'Cmd+Shift+Z' : 'Ctrl+Y',
            action: onRedo,
          },
          { divider: true, label: '' },
          { label: t('app.menu.find'), shortcut: 'Ctrl+F', action: onFind },
          // No key of its own: Ctrl+F opens the same panel (with Replace).
          { label: t('app.menu.replace'), action: onReplace },
        ],
      },
      {
        label: t('app.menu.view'),
        items: [
          ...(EMBED
            ? []
            : [
                {
                  label: t('app.menu.toggleExplorer'),
                  shortcut: shortcutLabel('toggleExplorer'),
                  action: onToggleExplorer,
                },
                { divider: true, label: '' },
              ]),
          { label: t('app.menu.codeView'), action: () => setViewMode('editor') },
          { label: t('app.menu.splitView'), action: () => setViewMode('split') },
          { label: t('app.menu.preview'), action: () => setViewMode('preview') },
          { divider: true, label: '' },
          ...(hostThemed ? [] : [{ label: t('app.menu.toggleTheme'), action: onToggleTheme }]),
          {
            label: t('app.menu.referenceChecks'),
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
            label: t('app.menu.commandPalette'),
            shortcut: shortcutLabel('commandPalette'),
            action: onCommandPalette,
          },
        ],
      },
      {
        label: t('app.menu.insert'),
        items: [
          {
            label: t('app.menu.specialCharacter'),
            shortcut: shortcutLabel('specialCharacters'),
            action: onSpecialCharacters,
          },
          { label: t('app.menu.snippet'), action: onSnippets },
        ],
      },
      {
        label: t('app.menu.help'),
        items: [
          { label: t('app.menu.keyboardShortcuts'), action: onKeyboardShortcuts },
          { label: t('app.menu.reportProblem'), action: onReportProblem },
          { divider: true, label: '' },
          { label: t('app.menu.about'), action: onAbout },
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
      hostThemed,
      locale,
      t,
    ],
  );

  return (
    <>
      {/* Left section: Logo + Menu bar */}
      <div className="toolbar-section toolbar-left">
        <img src={logoUrl} alt="oXide TEI Editor" className="toolbar-logo" />
        {chrome.menuBar && <MenuBar menus={menus} />}
      </div>

      {/* Center section: Schema (emphasized) + Edit tools */}
      {chrome.toolbar && (
        <div className="toolbar-section toolbar-center">
          <div className="toolbar-group schema-group">
            <span className="schema-label">{t('app.toolbar.schema')}</span>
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
            <Tooltip content={t('app.toolbar.wrapTip')} shortcut={t('app.toolbar.wrapHint')}>
              <button onClick={handleWrapClick}>{t('app.toolbar.wrap')}</button>
            </Tooltip>
            <Tooltip content={t('app.toolbar.searchTip')} shortcut="Ctrl+Shift+F">
              <button
                onClick={() => setSearchOpen((prev) => !prev)}
                className={searchOpen ? 'toolbar-btn-active' : ''}
              >
                {t('app.toolbar.search')}
              </button>
            </Tooltip>
          </div>
        </div>
      )}

      {/* Right section: View mode */}
      {chrome.toolbar && (
        <div className="toolbar-section toolbar-right">
          <div className="toolbar-group">
            {(['editor', 'split', 'preview'] as ViewMode[]).map((mode) => (
              <Tooltip key={mode} content={t(VIEW_MODE_TEXT[mode].tipKey)}>
                <button
                  className={state.viewMode === mode ? 'toolbar-btn-active' : ''}
                  onClick={() => setViewMode(mode)}
                >
                  {t(VIEW_MODE_TEXT[mode].labelKey)}
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
      )}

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
