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
  await expect(page.getByRole('status', { name: 'Editor status' })).toContainText('TEI Lite (140)');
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

export const statusBar = (page: Page) => page.getByRole('status', { name: 'Editor status' });
