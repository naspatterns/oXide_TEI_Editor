/**
 * v0.10.1: the Korean table is a lazy chunk. Until it has arrived the UI
 * stays English (never a key, never a mix); prepareLocale() loads the chosen
 * language before the first render; a failed load leaves the language as it
 * was. Fresh modules here: tests/setup.ts registers Korean up front for
 * every other test.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

describe('locale table loading', () => {
  it('falls back to English until the Korean table is loaded', async () => {
    const tr = await import('../src/i18n/translate');
    expect(tr.isLocaleTableLoaded('ko')).toBe(false);
    expect(tr.translate('ko', 'app.menu.file')).toBe('File');
    await tr.loadLocaleTable('ko');
    expect(tr.isLocaleTableLoaded('ko')).toBe(true);
    expect(tr.translate('ko', 'app.menu.file')).toBe('파일');
    await tr.loadLocaleTable('en'); // always there
  });

  it('prepareLocale loads the stored choice before the first render', async () => {
    localStorage.setItem('oxide-tei:locale', 'ko');
    const i18n = await import('../src/i18n/i18n');
    expect(i18n.t('app.menu.file')).toBe('File');
    await i18n.prepareLocale();
    expect(i18n.t('app.menu.file')).toBe('파일');
    expect(document.documentElement.lang).toBe('ko');
  });

  it('setLocale switches once the table has arrived', async () => {
    const i18n = await import('../src/i18n/i18n');
    const tr = await import('../src/i18n/translate');
    i18n.setLocale('ko');
    expect(i18n.getLocale()).toBe('en'); // not yet: the table is loading
    await vi.waitFor(() => expect(i18n.getLocale()).toBe('ko'));
    expect(tr.isLocaleTableLoaded('ko')).toBe(true);
    expect(i18n.t('app.menu.view')).toBe('보기');
    i18n.setLocale('en'); // loaded: immediate
    expect(i18n.getLocale()).toBe('en');
  });

  it('a failed load keeps the language shown', async () => {
    vi.doMock('../src/i18n/ko', () => {
      throw new Error('offline');
    });
    try {
      const i18n = await import('../src/i18n/i18n');
      const tr = await import('../src/i18n/translate');
      i18n.setLocale('ko');
      await expect(tr.loadLocaleTable('ko')).rejects.toThrow();
      expect(i18n.getLocale()).toBe('en');
      expect(i18n.t('app.menu.file')).toBe('File');
    } finally {
      vi.doUnmock('../src/i18n/ko');
    }
  });
});
