/**
 * v0.11.1: in embed mode an Escape nothing claimed goes to the host page
 * (src/embed/escapeKey.ts). Panels that close on Escape must therefore claim
 * it with preventDefault(), or the host would close its own dialog as well.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SearchPanel } from '../src/components/Toolbar/SearchPanel';
import { WrapTagDialog } from '../src/components/Toolbar/WrapTagDialog';
import { t } from '../src/i18n/i18n';

vi.mock('../src/store/useEditor', () => ({
  useEditor: () => ({ state: { content: '<TEI/>' }, scrollToLine: vi.fn() }),
}));
vi.mock('../src/hooks/useActiveSchema', () => ({ useActiveSchema: () => null }));

/** fireEvent returns false when a handler called preventDefault(). */
const escapeOn = (el: Element) => fireEvent.keyDown(el, { key: 'Escape' });

describe('Escape is claimed where it closes something', () => {
  it('the search panel', () => {
    const onClose = vi.fn();
    render(<SearchPanel open onClose={onClose} />);
    expect(escapeOn(screen.getByPlaceholderText(t('app.search.placeholder')))).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the wrap dialog', () => {
    const onClose = vi.fn();
    render(<WrapTagDialog open onClose={onClose} onWrap={vi.fn()} selectedText="x" />);
    expect(escapeOn(screen.getByPlaceholderText(t('app.wrap.placeholder')))).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
