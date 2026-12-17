import { expect, type Page } from '@playwright/test';

export const TEI_NS = 'http://www.tei-c.org/ns/1.0';

const header = `<teiHeader><fileDesc><titleStmt><title>T</title></titleStmt><publicationStmt><p>x</p></publicationStmt><sourceDesc><p>x</p></sourceDesc></fileDesc></teiHeader>`;

/** A small TEI document; `schema` picks the built-in it declares. */
export function teiDoc(
  body: string,
  schema: 'tei_lite' | 'tei_all' = 'tei_all',
  order: 'normal' | 'swapped' = 'normal',
): string {
  const text = `<text><body>${body}</body></text>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<?xml-model href="http://www.tei-c.org/release/xml/tei/custom/schema/relaxng/${schema}.rng" type="application/xml" schematypens="http://relaxng.org/ns/structure/1.0"?>
<TEI xmlns="${TEI_NS}">
${order === 'normal' ? `${header}\n${text}` : `${text}\n${header}`}
</TEI>`;
}

export async function gotoApp(page: Page): Promise<void> {
  await page.goto('./');
  await expect(statusBar(page)).toContainText('TEI Lite (140)');
}

/** Open a document the way a file drop does (the app's own drop event). */
export async function openDocument(page: Page, fileName: string, content: string): Promise<void> {
  await page.evaluate(
    ([name, text]) => {
      const file = new File([text], name, { type: 'application/xml' });
      document.dispatchEvent(
        new CustomEvent('oxide-file-drop', { detail: { files: [file] }, bubbles: true }),
      );
    },
    [fileName, content],
  );
  await expect(
    page.getByRole('tab', { name: new RegExp(fileName.replace('.', '\\.')) }),
  ).toHaveAttribute('aria-selected', 'true');
}

/**
 * Ids of the uploaded schemas in the app's IndexedDB store (idb-keyval
 * 'keyval-store'). Poll it before a reload that must see a stored change: a
 * reload aborts an IndexedDB transaction that has not committed yet.
 */
export const storedSchemaIds = (page: Page): Promise<string[]> =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const request = open.result
            .transaction('keyval')
            .objectStore('keyval')
            .get('tei-editor-custom-schemas');
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            open.result.close();
            resolve(((request.result ?? []) as Array<{ id: string }>).map((s) => s.id));
          };
        };
      }),
  );

/** The status bar, in either UI language ("Editor status" / "편집기 상태"). */
export const statusBar = (page: Page) =>
  page.getByRole('status', { name: /^(Editor status|편집기 상태)$/ });

/**
 * Korean UI from the first load (v0.8.0: English is the default; tests that
 * assert the Korean messages select Korean explicitly). Call before gotoApp.
 */
export async function koreanUi(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('oxide-locale', 'ko'));
}

/** Switch the UI language the way a user does: View › Language: … */
export async function switchUiLanguage(page: Page, name: 'English' | '한국어'): Promise<void> {
  await page
    .getByRole('menubar')
    .getByRole('menuitem', { name: /^(View|보기)$/ })
    .click();
  // The label is in the CURRENT language ("Language: 한국어" / "언어: English").
  await page.getByRole('menuitemradio', { name: new RegExp(`^(Language|언어): ${name}$`) }).click();
}
