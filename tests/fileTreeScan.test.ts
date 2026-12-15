/**
 * buildFileTree reports what it could not show (v0.6.2 #8): unreadable
 * folders and folders below the depth limit used to vanish silently.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  buildFileTree,
  describeTreeScanProblems,
  type FileTreeScanReport,
} from '../src/file/fileSystemAccess';

type Entry = [string, { kind: 'file' | 'directory' } & Record<string, unknown>];

function dir(name: string, entries: Entry[] | 'unreadable'): FileSystemDirectoryHandle {
  return {
    kind: 'directory',
    name,
    entries: async function* () {
      if (entries === 'unreadable') throw new DOMException('denied', 'NotAllowedError');
      yield* entries;
    },
  } as unknown as FileSystemDirectoryHandle;
}
const file = (name: string): Entry => [name, { kind: 'file', name }];
const sub = (name: string, entries: Entry[] | 'unreadable'): Entry => [
  name,
  dir(name, entries) as unknown as Entry[1],
];

describe('buildFileTree scan report', () => {
  it('lists unreadable folders and folders below the depth limit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const root = dir('root', [
      file('a.xml'),
      sub('locked', 'unreadable'),
      sub('l1', [sub('l2', [sub('l3', [file('deep.xml')])])]),
    ]);
    const report: FileTreeScanReport = { unreadable: [], tooDeep: [] };
    const tree = await buildFileTree(root, '', 3, report);
    expect(tree.map((n) => n.name)).toEqual(['a.xml']);
    expect(report).toEqual({ unreadable: ['locked'], tooDeep: ['l1/l2/l3'] });
    expect(describeTreeScanProblems(report)).toBe(
      'The file tree is incomplete: 1 folder could not be read (locked); 1 folder is nested too deeply to scan (l1/l2/l3). Files there are not shown and not validated.',
    );
  });

  it('reports nothing for a complete scan', async () => {
    const report: FileTreeScanReport = { unreadable: [], tooDeep: [] };
    await buildFileTree(dir('root', [file('a.xml')]), '', 10, report);
    expect(describeTreeScanProblems(report)).toBeNull();
  });
});
