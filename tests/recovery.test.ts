/**
 * recoverDocuments (v0.6.2 #4/#5): this instance stores its own snapshot,
 * including the recovered documents, before the crashed instance's record may
 * be deleted; a document that cannot be opened is reported, not lost.
 */
import { describe, expect, it, vi } from 'vitest';
import { recoverDocuments } from '../src/file/recovery';

describe('recoverDocuments', () => {
  it('persists the already-dirty documents PLUS the recovered ones, after opening them', async () => {
    const order: string[] = [];
    const persist = vi.fn(async () => {
      order.push('persist');
      return true;
    });
    const result = await recoverDocuments(
      [
        { fileName: 'a.xml', content: 'A' },
        { fileName: null, content: 'B' },
      ],
      {
        open: (d) => order.push(`open ${d.content}`),
        dirtySnapshot: () => [{ fileName: 'here.xml', content: 'H' }],
        persist,
      },
    );
    expect(order).toEqual(['open A', 'open B', 'persist']);
    expect(persist).toHaveBeenCalledWith([
      { fileName: 'here.xml', content: 'H' },
      { fileName: 'a.xml', content: 'A' },
      { fileName: null, content: 'B' },
    ]);
    expect(result.persisted).toBe(true);
    expect(result.failed).toEqual([]);
  });

  it('a document that cannot be opened does not stop the rest and is returned as failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = { fileName: 'bad.xml', content: 'X' };
    const good = { fileName: 'good.xml', content: 'G' };
    const result = await recoverDocuments([bad, good], {
      open: (d) => {
        if (d === bad) throw new Error('boom');
      },
      dirtySnapshot: () => [],
      persist: async () => true,
    });
    expect(result.failed).toEqual([bad]);
    expect(result.opened).toEqual([good]);
  });

  it('reports when this instance could not store its copy', async () => {
    const result = await recoverDocuments([{ fileName: 'a.xml', content: 'A' }], {
      open: () => {},
      dirtySnapshot: () => [],
      persist: async () => false,
    });
    expect(result.persisted).toBe(false);
  });
});
