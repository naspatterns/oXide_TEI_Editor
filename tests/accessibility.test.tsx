/**
 * Keyboard / screen-reader behaviour (audit M-3, M-4, M-5): dialogs are real
 * modal dialogs, the menu bar moves real focus, the tab bar and the file
 * tree are operable without a mouse.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { AlertDialog } from '../src/components/FileDialog/AlertDialog';
import { ConfirmDialog } from '../src/components/FileDialog/ConfirmDialog';
import { NewDocumentDialog } from '../src/components/FileDialog/NewDocumentDialog';
import { HelpDialog } from '../src/components/Toolbar/HelpDialog';
import { MenuBar, type MenuDefinition } from '../src/components/Toolbar/MenuBar';
import { EditorTabBar } from '../src/components/Editor/EditorTabBar';
import { EditorProvider } from '../src/store/EditorContext';
import { useEditor } from '../src/store/useEditor';

// The tab bar is also a drop target; file dropping is not under test here.
vi.mock('../src/hooks/useFileDrop', () => ({
  useFileDrop: () => ({ isDragOver: false, dragProps: {} }),
}));

afterEach(cleanup);

const key = (k: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...init });

function Opener({ children }: { children: (open: boolean, close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      <button>behind</button>
      {children(open, () => setOpen(false))}
    </>
  );
}

describe('modal dialogs', () => {
  it('ConfirmDialog: focuses confirm, traps Tab, Escape cancels, focus returns to the opener', () => {
    const onConfirm = vi.fn();
    render(
      <Opener>
        {(open, close) => (
          <ConfirmDialog
            open={open}
            title="Unsaved"
            message="Close anyway?"
            confirmLabel="Close"
            onConfirm={onConfirm}
            onCancel={close}
          />
        )}
      </Opener>,
    );
    const opener = screen.getByText('open');
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole('alertdialog', { name: 'Unsaved' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Close anyway?');
    const confirm = screen.getByRole('button', { name: 'Close' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(confirm).toHaveFocus();

    key('Tab'); // last → wraps to first
    expect(cancel).toHaveFocus();
    key('Tab', { shiftKey: true }); // first → wraps to last
    expect(confirm).toHaveFocus();

    key('Escape');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(opener).toHaveFocus();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('ConfirmDialog: Enter on the Cancel button does not confirm', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmDialog open message="Discard?" onConfirm={onConfirm} onCancel={onCancel} />);
    screen.getByRole('button', { name: 'Cancel' }).focus();
    key('Enter');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('AlertDialog: named, described, OK focused, Escape closes', () => {
    const onClose = vi.fn();
    render(<AlertDialog open title="Schema" message={'Line one\n• item'} onClose={onClose} />);
    const dialog = screen.getByRole('alertdialog', { name: 'Schema' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'OK' })).toHaveFocus();
    key('Escape');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('HelpDialog: a labelled dialog whose close button has a name', () => {
    const onClose = vi.fn();
    render(<HelpDialog open onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'Keyboard Shortcuts' })).toHaveAttribute(
      'aria-modal',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    key('Escape');
    expect(onClose).toHaveBeenCalled();
  });

  it('NewDocumentDialog: templates form a radio group driven by the arrow keys', () => {
    render(
      <EditorProvider>
        <NewDocumentDialog open onClose={() => {}} />
      </EditorProvider>,
    );
    expect(screen.getByRole('dialog', { name: 'New TEI Document' })).toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios.length).toBeGreaterThan(1);
    const checked = radios.findIndex((r) => r.getAttribute('aria-checked') === 'true');
    expect(checked).toBeGreaterThanOrEqual(0);
    expect(radios[checked]).toHaveFocus();
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);

    key('ArrowDown');
    const next = (checked + 1) % radios.length;
    expect(screen.getAllByRole('radio')[next]).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByRole('radio')[next]).toHaveFocus();
  });
});

describe('MenuBar keyboard', () => {
  function setup() {
    const actions = { open: vi.fn(), save: vi.fn(), undo: vi.fn() };
    const menus: MenuDefinition[] = [
      {
        label: 'File',
        items: [
          { label: 'Open', action: actions.open },
          { label: '', divider: true },
          { label: 'Disabled', action: vi.fn(), disabled: true },
          { label: 'Save', action: actions.save },
        ],
      },
      { label: 'Edit', items: [{ label: 'Undo', action: actions.undo }] },
    ];
    render(<MenuBar menus={menus} />);
    return actions;
  }

  it('ArrowDown on a menu button opens the menu and FOCUSES the first item', () => {
    setup();
    const file = screen.getByRole('menuitem', { name: 'File' });
    file.focus();
    key('ArrowDown');
    expect(file).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus();

    key('ArrowDown'); // skips the divider and the disabled item
    expect(screen.getByRole('menuitem', { name: 'Save' })).toHaveFocus();
    key('Home');
    expect(screen.getByRole('menuitem', { name: 'Open' })).toHaveFocus();
    key('End');
    expect(screen.getByRole('menuitem', { name: 'Save' })).toHaveFocus();
  });

  it('ArrowRight moves to the next menu; Enter runs the item and returns focus to its button', () => {
    const actions = setup();
    screen.getByRole('menuitem', { name: 'File' }).focus();
    key('ArrowDown');
    key('ArrowRight');
    expect(screen.getByRole('menuitem', { name: 'Undo' })).toHaveFocus();
    key('Enter');
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus();
  });

  it('Escape closes the menu and returns focus to its button', () => {
    setup();
    const file = screen.getByRole('menuitem', { name: 'File' });
    file.focus();
    key('ArrowUp'); // opens on the LAST item
    expect(screen.getByRole('menuitem', { name: 'Save' })).toHaveFocus();
    key('Escape');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(file).toHaveFocus();
  });

  it('arrow keys move between closed menu buttons', () => {
    setup();
    screen.getByRole('menuitem', { name: 'File' }).focus();
    key('ArrowRight');
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus();
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('EditorTabBar keyboard', () => {
  function Harness() {
    const { createNewTab, multiTabState } = useEditor();
    return (
      <>
        <button onClick={() => createNewTab('<a/>')}>add</button>
        <output data-testid="active">{multiTabState.activeDocumentId}</output>
        <EditorTabBar />
      </>
    );
  }

  it('exposes a tablist with one tab stop; arrows switch tabs, Delete closes', () => {
    render(
      <EditorProvider>
        <Harness />
      </EditorProvider>,
    );
    fireEvent.click(screen.getByText('add'));
    fireEvent.click(screen.getByText('add'));

    expect(screen.getByRole('tablist', { name: 'Open documents' })).toBeInTheDocument();
    let tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs.filter((t) => t.tabIndex === 0)).toHaveLength(1);
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    // Close buttons are named and out of the tab order.
    const closeButtons = screen.getAllByRole('button', { name: /^Close / });
    expect(closeButtons).toHaveLength(3);
    expect(closeButtons.every((b) => b.tabIndex === -1)).toBe(true);

    act(() => tabs[2].focus());
    key('ArrowLeft');
    tabs = screen.getAllByRole('tab');
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[1]).toHaveFocus();
    key('Home');
    expect(screen.getAllByRole('tab')[0]).toHaveAttribute('aria-selected', 'true');
    key('ArrowLeft'); // wraps
    expect(screen.getAllByRole('tab')[2]).toHaveAttribute('aria-selected', 'true');

    key('Delete'); // pristine tab closes without a prompt
    expect(screen.getAllByRole('tab')).toHaveLength(2);
  });
});
