import { expect, test } from '@playwright/test';
import { gotoApp, openDocument, statusBar, switchUiLanguage, teiDoc } from './helpers';

/**
 * v0.10.1: the whole UI is translated. A user switches to Korean without a
 * reload and walks the menus, a dialog, the status bar and the Problems
 * panel; an open dialog follows the switch; nothing English is left in the
 * places walked. Validator messages are shown in Korean (the engine keeps
 * English; the UI formats them).
 */
test('switching to Korean translates menus, dialogs, status bar and Problems panel', async ({
  page,
}) => {
  await gotoApp(page);
  await openDocument(page, 'walk.xml', teiDoc('<p>one</p><foo/><foo/>'));
  const bar = statusBar(page);
  await expect(bar).toContainText('2 errors');

  await switchUiLanguage(page, '한국어');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');

  // Menu bar and a menu.
  const menubar = page.getByRole('menubar');
  for (const name of ['파일', '편집', '보기', '삽입', '도움말'])
    await expect(menubar.getByRole('menuitem', { name, exact: true })).toBeVisible();
  await menubar.getByRole('menuitem', { name: '파일', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /^새 문서/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^파일 열기/ })).toBeVisible();
  await page.keyboard.press('Escape');

  // A dialog (Help › Keyboard shortcuts).
  await menubar.getByRole('menuitem', { name: '도움말', exact: true }).click();
  await page.getByRole('menuitem', { name: /^단축키/ }).click();
  const help = page.getByRole('dialog', { name: '단축키' });
  await expect(help).toBeVisible();
  await expect(help).not.toContainText('Keyboard Shortcuts');
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();

  // Status bar: the verdict and the validator's message, in Korean.
  await expect(bar).toContainText('오류 2건');
  await expect(bar).toContainText('알 수 없는 요소 <foo>');
  await expect(bar).not.toContainText('errors');
  await bar.getByRole('button', { name: /^문제 2건 모두 보기/ }).click();
  const list = page.getByRole('dialog', { name: /^문제/ });
  await expect(list).toBeVisible();
  await expect(list).toContainText('알 수 없는 요소 <foo>');

  await page.keyboard.press('Escape');

  // Problems panel (no folder open: the explanation and the button).
  await page.getByRole('button', { name: '문제', exact: true }).click();
  await expect(page.getByText('코퍼스 전체를 검사하려면 프로젝트 폴더를 여세요.')).toBeVisible();
  await expect(page.getByRole('button', { name: '프로젝트 폴더 검사' })).toBeVisible();

  // Back to English without a reload: everything follows.
  await switchUiLanguage(page, 'English');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(menubar.getByRole('menuitem', { name: 'File', exact: true })).toBeVisible();
  await expect(bar).toContainText('2 errors');
  await expect(bar).toContainText('Unknown element <foo>');
});

test('an open dialog follows the language switch', async ({ page }) => {
  await gotoApp(page);
  // The View menu is behind a modal dialog, so the switch comes from a
  // second tab of the app (the preference's storage event).
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Help', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Keyboard Shortcuts/ }).click();
  const english = page.getByRole('dialog', { name: 'Keyboard Shortcuts' });
  await expect(english).toBeVisible();
  const other = await page.context().newPage();
  await gotoApp(other);
  await switchUiLanguage(other, '한국어');
  await expect(page.getByRole('dialog', { name: '단축키' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  await other.close();
});

test('a reload in Korean never shows the English menus first', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('oxide-tei:locale', 'ko');
    // Record every menu bar the page ever renders, from the first one on.
    const seen: string[] = [];
    (window as unknown as { __menus: string[] }).__menus = seen;
    new MutationObserver(() => {
      const bar = document.querySelector('[role="menubar"]');
      if (bar) seen.push(bar.textContent ?? '');
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await gotoApp(page);
  await page.reload();
  await expect(statusBar(page)).toContainText('TEI Lite (140)');
  const menus = await page.evaluate(() => (window as unknown as { __menus: string[] }).__menus);
  expect(menus.length).toBeGreaterThan(0);
  expect(menus.filter((m) => /File|Edit|View|Help/.test(m))).toEqual([]);
  expect(menus.every((m) => m.includes('파일'))).toBe(true);
});
