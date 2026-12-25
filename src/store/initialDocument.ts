/**
 * The document every page starts with (moved out of EditorContext.tsx in
 * v0.11.1 so that embed mode can recognise it — see `isUntouchedStartDocument`).
 */
import type { OpenDocument } from '../types/workspace';
import { generateDocumentId } from '../types/workspace';

export const DEFAULT_CONTENT = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-model href="http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/tei_lite.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>Untitled Document</title>
      </titleStmt>
      <publicationStmt>
        <p>Unpublished</p>
      </publicationStmt>
      <sourceDesc>
        <p>Born digital</p>
      </sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <div>
        <head>Section Title</head>
        <p>Start writing here...</p>
      </div>
    </body>
  </text>
</TEI>`;

/** The start-up document: one per page load, shared by every EditorProvider. */
export const INITIAL_DOCUMENT: OpenDocument = {
  id: generateDocumentId(),
  fileName: 'Untitled.xml',
  filePath: null,
  fileHandle: null,
  content: DEFAULT_CONTENT,
  isDirty: false,
  cursorLine: 1,
  cursorColumn: 1,
  errors: [],
  isValidating: true, // until its first lint result (v0.7.1)
  documentVersion: 0,
  schemaId: 'tei_lite', // matches DEFAULT_CONTENT's tei_lite xml-model PI
  schemaSource: 'declared',
};

/**
 * The start-up document, still with its start-up text (v0.11.1). In embed
 * mode it is only a stand-in until the host's `load`: its schema is not
 * fetched for it (well-formedness only) — once typed in, it is a document
 * like any other.
 */
export function isUntouchedStartDocument(doc: OpenDocument | null | undefined): boolean {
  return !!doc && doc.id === INITIAL_DOCUMENT.id && doc.content === DEFAULT_CONTENT;
}
