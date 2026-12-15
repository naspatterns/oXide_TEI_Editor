/**
 * A small in-memory stand-in for File System Access handles (tests only).
 * Several handle objects can point at one entry — like a file picked twice —
 * and `isSameEntry` tells them apart the way the browser does.
 */

export interface FakeEntry {
  name: string;
  text: string;
  lastModified: number;
}

export class FakeFileHandle {
  readonly kind = 'file';
  writes: string[] = [];
  /** When set, a write waits for this promise before it lands. */
  gate: Promise<void> | null = null;

  constructor(readonly entry: FakeEntry) {}

  get name(): string {
    return this.entry.name;
  }

  async getFile() {
    const { text, name, lastModified } = this.entry;
    return { name, lastModified, size: text.length, text: async () => text };
  }

  async createWritable() {
    let pending = '';
    return {
      write: async (data: string) => {
        pending = data;
      },
      close: async () => {
        if (this.gate) await this.gate;
        this.entry.text = pending;
        this.entry.lastModified++;
        this.writes.push(pending);
      },
    };
  }

  async isSameEntry(other: unknown): Promise<boolean> {
    return other instanceof FakeFileHandle && other.entry === this.entry;
  }
}

export function fakeEntry(name: string, text: string): FakeEntry {
  return { name, text, lastModified: 1 };
}

/** A root folder whose `resolve` knows the given entries' paths. */
export function fakeRoot(paths: Map<FakeEntry, string>) {
  return {
    kind: 'directory',
    name: 'project',
    entries: async function* () {
      // empty folder listing — enough for buildFileTree
    },
    resolve: async (handle: unknown) => {
      const path = handle instanceof FakeFileHandle ? paths.get(handle.entry) : undefined;
      return path ? path.split('/') : null;
    },
  };
}

/** A promise you resolve from outside. */
export function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

export const asHandle = (h: FakeFileHandle) => h as unknown as FileSystemFileHandle;
