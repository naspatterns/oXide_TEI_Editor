import { expect, test } from '@playwright/test';
import { gotoApp, koreanUi, openDocument, statusBar, teiDoc } from './helpers';

// v0.6.1 engine fixes as the user sees them.
const NS = 'http://relaxng.org/ns/structure/1.0';
const file = (name: string, text: string) => ({
  name,
  mimeType: 'application/xml',
  buffer: Buffer.from(text),
});

test('a layered schema uploaded flat (common.rng includes base/common.rng): missing-file dialog, no hang', async ({
  page,
}) => {
  await koreanUi(page); // the dialog text below is the Korean message
  await gotoApp(page);
  const started = Date.now();
  await page
    .getByTestId('schema-file-input')
    .setInputFiles([
      file(
        'main.rng',
        `<grammar xmlns="${NS}"><include href="common.rng"/><start><ref name="doc"/></start></grammar>`,
      ),
      file(
        'common.rng',
        `<grammar xmlns="${NS}"><include href="base/common.rng"/><define name="doc" combine="choice"><element name="doc"><empty/></element></define></grammar>`,
      ),
    ]);
  const dialog = page.getByRole('alertdialog', { name: '스키마 알림' });
  await expect(dialog).toContainText('불러오는 파일 1개가 없습니다', { timeout: 5000 });
  await expect(dialog).toContainText('base/common.rng');
  expect(Date.now() - started).toBeLessThan(5000);
  await dialog.getByRole('button', { name: '확인' }).click();
  // The page still responds.
  await expect(statusBar(page)).toContainText('TEI Lite (140)');
});

test('more than 1,000 problems: "1000+" in the status bar and a final note in the list', async ({
  page,
}) => {
  await gotoApp(page);
  const many = Array.from({ length: 1500 }, () => '<p><foo/></p>').join('\n');
  await openDocument(page, 'huge.xml', teiDoc(`\n${many}\n`));
  const bar = statusBar(page);
  await expect(bar).toContainText('1000+ errors', { timeout: 20000 });
  await bar.getByRole('button', { name: /Show all 1000\+ problems/ }).click();
  const dialog = page.getByRole('dialog', { name: /Problems \(1000\+/ });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: /Only the first 1000 problems are listed/ }),
  ).toBeVisible();
});

test('entities declared in the DOCTYPE: expanded when simple, otherwise "limited checking"', async ({
  page,
}) => {
  await gotoApp(page);
  const bar = statusBar(page);
  const withDoctype = (subset: string, body: string) =>
    teiDoc(body).replace('<TEI ', `<!DOCTYPE TEI [${subset}]>\n<TEI `);

  await openDocument(
    page,
    'ent-ok.xml',
    withDoctype('<!ENTITY sp " ">', '<p rend="a&sp;b">x&sp;y</p>'),
  );
  await expect(bar).toContainText('Valid');

  await openDocument(
    page,
    'ent-markup.xml',
    withDoctype('<!ENTITY note "<note>n</note>">', '<p>see &note;</p>'),
  );
  await expect(bar).toContainText('Well-formed (not checked against the schema)');
  await expect(page.getByTestId('statusbar-limited-document')).toContainText(
    'Limited checking — entities not expanded',
  );
});
