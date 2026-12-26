# What oXide keeps in the browser

The register of every name under which the editor stores something in the
browser (since v0.12.1). `tests/storageNames.test.ts` compares it with the
code in both directions: a name that is missing here, or a storage API used
outside the modules listed below, fails the test.

## Why the names matter

A browser gives storage to an **origin** (`https://naspatterns.github.io`),
not to a path. Every app published under that origin can read, change and
delete what the others stored. A name of one's own is a convention, not a
lock, so oXide keeps to these rules:

1. Every name belongs to this app. No default name of a library is used.
2. Nothing is deleted because it was found: no `clear()`, no
   `deleteDatabase()`, no walk over localStorage. A key is removed by its name.
3. The one list of names that is shared and has to be read, the caches, is
   filtered: only `oxide-tei-v` followed by a digit is opened or deleted.
4. Storage is reached through `src/storage/` only (and `public/sw.js`).
5. Embed mode (`?embed=1` and the embed builds) uses no storage at all, and
   carries nothing over.

## The register

| Name                             | Where                       | What it holds                                                                   | Since  | Removed by                                                                               |
| -------------------------------- | --------------------------- | ------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------- |
| `oxide-tei:data`                 | IndexedDB, store `records`  | the three kinds of records below                                                | 0.12.1 | never by the app                                                                         |
| `tei-editor-autosave:<instance>` | record                      | unsaved documents of one tab, every 30 s and when the tab is hidden             | 0.3.0  | that tab when everything is saved; "Recover" (after its own copy is stored) or "Discard" |
| `tei-editor-autosave`            | record                      | the same, one record for the app, written until 0.2.3                           | 0.1.0  | "Recover" or "Discard"                                                                   |
| `tei-editor-custom-schemas`      | record                      | up to 8 uploaded schemas, with their included files                             | 0.3.2  | "Remove" removes one; a ninth upload drops the oldest, with a message                    |
| `oxide-user-snippets`            | record                      | the user's snippets                                                             | 0.8.0  | "Delete" removes one                                                                     |
| `oxide-tei:theme`                | localStorage                | `light` or `dark`                                                               | 0.12.1 | never by the app                                                                         |
| `oxide-tei:locale`               | localStorage                | language of the interface                                                       | 0.12.1 | never by the app                                                                         |
| `oxide-tei:reference-checks`     | localStorage                | whether `#id` pointers are checked                                              | 0.12.1 | never by the app                                                                         |
| `oxide-tei:tag-usage`            | localStorage                | how often each tag was picked in the quick tag menu                             | 0.12.1 | never by the app                                                                         |
| `oxide-storage-journal`          | localStorage                | small changes whose IndexedDB write has not finished                            | 0.10.1 | the app, as soon as the write has finished                                               |
| `oxide-tei-v<version>-<time>`    | Cache Storage               | the app's own files, for working offline. No user data                          | 0.1.0  | the service worker, when a newer version takes over and no tab runs that one             |
| `oxide-tei-meta`                 | Cache Storage               | which version is active and which one each open tab runs                        | 0.6.2  | never by the app                                                                         |
| `oxide-autosave-liveness`        | BroadcastChannel            | nothing is kept; "are you there?" between tabs, for browsers without locks      | 0.3.0  | —                                                                                        |
| `oxide-autosave-lock:<instance>` | Web Locks                   | nothing is kept; held while a tab lives, so its document is not offered as lost | 0.3.0  | the browser, when the tab closes                                                         |
| `oxide-tei:move-records`         | Web Locks                   | nothing is kept; held while records are carried over                            | 0.12.1 | the tab, when done                                                                       |
| the app's folder                 | scope of the service worker | the worker `sw.js`                                                              | 0.1.0  | the user, in the browser's settings                                                      |

Names of earlier versions. They are read, never written:

| Name                     | Where                     | Until  | What happens to it                                                                                                        |
| ------------------------ | ------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| `keyval-store`           | IndexedDB, store `keyval` | 0.12.0 | shared: the default database of the idb-keyval library. Our three kinds of records move out of it; all else is left alone |
| `tei-editor-theme`       | localStorage              | 0.12.0 | copied to the new name on first use, left in place                                                                        |
| `oxide-locale`           | localStorage              | 0.12.0 | same                                                                                                                      |
| `oxide-reference-checks` | localStorage              | 0.12.0 | same                                                                                                                      |
| `oxide-tag-usage`        | localStorage              | 0.12.0 | same                                                                                                                      |

Not used: sessionStorage, cookies, the origin private file system, shared
workers. The app asks the browser once not to evict its data
(`navigator.storage.persist()`); that setting is the origin's, so it protects
the other apps' data as well, and it deletes nothing.

## Carrying records over from `keyval-store`

Every start of the editor (not only the first) looks into the old database:

- If there is none, none is created.
- The app asks for its own keys, by name and by the range of keys beginning
  with `tei-editor-autosave:`. Other keys are not listed, read or changed. A
  value under one of our keys that does not have the shape of our data stays.
- Each record is **copied**, the copy is **read back and compared**, and only
  then is the original **removed**, in a transaction that first checks that
  the original has not changed meanwhile. If it has, the record is carried
  over again.
- Interrupted anywhere, the next start finds the original, a complete copy, or
  both. Both are one: of two snapshots of the same tab the later one counts,
  lists are united item by item, and of two versions of an item the one saved
  last counts. A union may exceed 8 schemas; the limit applies at the next
  upload, with its usual message.
- Schemas and snippets are moved before anything reads them, then the journal
  is replayed on the new place. Snapshots are moved when recovery looks for
  them.
- If moving fails (no space for the copy, for example), the originals stay,
  schemas, snippets and lost documents are shown from the old place, and the
  next start tries again. A schema or snippet deleted in that state can come
  back.

### A tab of the old version is still open

The update notice does not force a reload, so a v0.12.0 tab can stay open next
to a new one, and it goes on using the old database.

- **Its unsaved documents** are safe. It holds its lock, so a new tab sees that
  it is alive and leaves its snapshot alone: the old tab goes on rewriting it,
  and deletes it when everything is saved. If the old tab crashes or is closed
  with unsaved changes, the next start of the new version finds the snapshot
  in the old place, moves it and offers it for recovery.
- **A schema or snippet it adds or edits** goes to the old place and appears in
  the new version at its next start.
- **A schema or snippet it deletes** after the new version has moved the lists
  is still there in the new version, and has to be deleted there. This errs on
  the side of keeping.
- **Settings** changed in it are not taken over once the new version has its
  own.
- The old version does not know the new place. Opened again (offline, before
  the update was accepted), it shows no uploaded schemas and no snippets.
  They are there as soon as the new version runs.

## Names that were not changed, and why

- **The record keys** (`tei-editor-autosave:…`, `tei-editor-custom-schemas`,
  `oxide-user-snippets`) are inside our own database now, where no other app
  writes.
- **`oxide-storage-journal`**: a tab of the old version writes its unfinished
  changes there, and the new version has to find them. It empties itself.
- **`oxide-autosave-liveness`, `oxide-autosave-lock:…`**: this is how tabs of
  different versions recognise each other. Under another name an open old tab
  would look crashed, and its document would be offered as lost.
- **`oxide-tei-v…`, `oxide-tei-meta`**: already ours, and a new worker has to
  find the caches of the old one.

## Adding a name

Write it in `src/storage/names.ts`, use it through a module of `src/storage/`,
and add a row above. The names of another app are never touched, not even to
clean up.
