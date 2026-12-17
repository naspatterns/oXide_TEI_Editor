/**
 * Window-level drop handling (v0.6.2 #14). A file dropped outside the editor
 * (preview, outline, Problems panel, explorer) used to get the browser default
 * — the tab navigated to the file and the app was gone. Now every file drop is
 * routed to the one drop handler; drops an inner element already handled and
 * plain text drags are left alone.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { WindowDropGuard } from '../src/components/DropGuard/WindowDropGuard';
import { FILE_DROP_EVENT } from '../src/components/Editor/extensions';
import { INTERNAL_DRAG_TYPE } from '../src/utils/dragDropUtils';

const openDropped = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../src/hooks/useDroppedFiles', () => ({ useDroppedFiles: () => openDropped }));

afterEach(() => {
  cleanup();
  openDropped.mockClear();
});

function dragEvent(
  type: 'dragover' | 'drop',
  types: string[],
  files: File[] = [],
  data: Record<string, string> = {},
) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent;
  Object.defineProperty(event, 'dataTransfer', {
    value: { types, files, getData: (t: string) => data[t] ?? '', dropEffect: 'none' },
  });
  return event;
}

function preview() {
  const pane = document.createElement('div');
  pane.className = 'preview-panel';
  document.body.appendChild(pane);
  return pane;
}

describe('WindowDropGuard', () => {
  it('a file dropped on the preview pane is opened, not navigated to', () => {
    render(<WindowDropGuard />);
    const pane = preview();
    const file = new File(['<TEI/>'], 'p.xml');
    const over = dragEvent('dragover', ['Files']);
    pane.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    const drop = dragEvent('drop', ['Files'], [file]);
    pane.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(openDropped).toHaveBeenCalledWith({ files: [file] });
    pane.remove();
  });

  it('a file dragged from the explorer onto another panel opens it', () => {
    render(<WindowDropGuard />);
    const pane = preview();
    pane.dispatchEvent(
      dragEvent('drop', [INTERNAL_DRAG_TYPE], [], { [INTERNAL_DRAG_TYPE]: 'drag-7' }),
    );
    expect(openDropped).toHaveBeenCalledWith({ internalDragId: 'drag-7' });
    pane.remove();
  });

  it('leaves drops that an inner handler already took, and plain text drags', () => {
    render(<WindowDropGuard />);
    const pane = preview();
    pane.addEventListener('drop', (e) => e.preventDefault(), { once: true });
    pane.dispatchEvent(dragEvent('drop', ['Files'], [new File(['x'], 'x.xml')]));
    const text = dragEvent('dragover', ['text/plain']);
    pane.dispatchEvent(text);
    pane.dispatchEvent(dragEvent('drop', ['text/plain']));
    expect(text.defaultPrevented).toBe(false);
    expect(openDropped).not.toHaveBeenCalled();
    pane.remove();
  });

  it('opens drops that CodeMirror re-dispatches (one handler for the whole app)', () => {
    render(<WindowDropGuard />);
    const file = new File(['<a/>'], 'a.xml');
    document.dispatchEvent(
      new CustomEvent(FILE_DROP_EVENT, { detail: { files: [file] }, bubbles: true }),
    );
    expect(openDropped).toHaveBeenCalledWith({ files: [file], internalDragId: undefined });
  });
});
