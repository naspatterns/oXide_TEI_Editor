/**
 * Stacked dialogs (v0.6.2 #13). With one capture listener per dialog, a single
 * Escape answered EVERY open dialog (in SchemaIntake one of those answers means
 * "open the schema as a document") and Tab was pinned to one of them. Now only
 * the topmost dialog handles keys, Escape during an IME composition is
 * ignored, and SchemaIntake shows its prompts one at a time.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { ConfirmDialog } from '../src/components/FileDialog/ConfirmDialog';
import { openDialogCount } from '../src/hooks/useDialogFocus';

afterEach(cleanup);

function Two({ a, b }: { a: () => void; b: () => void }) {
  return (
    <>
      <ConfirmDialog open title="First" message="A" onConfirm={() => {}} onCancel={a} />
      <ConfirmDialog open title="Second" message="B" onConfirm={() => {}} onCancel={b} />
    </>
  );
}

describe('only the topmost dialog answers keys', () => {
  it('one Escape closes only the dialog on top', () => {
    const a = vi.fn();
    const b = vi.fn();
    render(<Two a={a} b={b} />);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(b).toHaveBeenCalledTimes(1);
    expect(a).not.toHaveBeenCalled();
  });

  it('after the top dialog closes, the one below answers again', () => {
    const a = vi.fn();
    function Harness() {
      const [second, setSecond] = useState(true);
      return (
        <>
          <ConfirmDialog open title="First" message="A" onConfirm={() => {}} onCancel={a} />
          <ConfirmDialog
            open={second}
            title="Second"
            message="B"
            onConfirm={() => {}}
            onCancel={() => setSecond(false)}
          />
        </>
      );
    }
    render(<Harness />);
    expect(openDialogCount()).toBe(2);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog', { name: 'Second' })).toBeNull();
    expect(a).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(a).toHaveBeenCalledTimes(1);
  });

  it('Tab cycles inside the topmost dialog', () => {
    render(<Two a={() => {}} b={() => {}} />);
    const top = screen.getByRole('alertdialog', { name: 'Second' });
    const buttons = top.querySelectorAll('button');
    act(() => (buttons[buttons.length - 1] as HTMLElement).focus());
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(top.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('Escape that ends an IME composition (Korean input) does not close the dialog', () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog open title="T" message="m" onConfirm={() => {}} onCancel={onCancel} />);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape', isComposing: true });
    fireEvent.keyDown(document.activeElement!, { key: 'Escape', keyCode: 229 });
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('closed dialogs leave the stack', () => {
    const { unmount } = render(<Two a={() => {}} b={() => {}} />);
    unmount();
    expect(openDialogCount()).toBe(0);
  });
});
