/**
 * UI language (v0.8.0, plan R6 item 3).
 *
 * Gap reproduced first (v0.7.2): schema error dialogs, the schema intake
 * prompts, the Rules notice, the error boundary and the AI demo were Korean
 * inside an otherwise English UI, with no way to choose.
 *
 * Now: ONE message table (src/i18n/messages.ts), English by default, Korean
 * selectable (persisted), first-run default from navigator.language.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { en, ko } from '../src/i18n/messages';
import { LOCALE_NAMES, getLocale, setLocale, t, translate, useT } from '../src/i18n/i18n';
import { defaultLocale, PREFERENCE_KEYS, reloadPreferences } from '../src/settings/preferences';
import { explainUnusableSchemaFile, explainMissingIncludes } from '../src/schema/schemaFile';
import { ErrorBoundary } from '../src/components/ErrorBoundary/ErrorBoundary';
import { getQuickActions } from '../src/ai/prompts/templates';
import { getMockResponse } from '../src/ai/prompts/mockResponses';
import { buildSchemaAlertMessage, analyzeSchemaDeclarations } from '../src/utils/schemaDetector';
import { buildProblemReport } from '../src/utils/problemReport';

const HANGUL = /[가-힣]/;

beforeEach(() => {
  localStorage.clear();
  reloadPreferences();
});
afterEach(() => cleanup());

describe('message table', () => {
  it('both locales have exactly the same keys and kinds (string vs function)', () => {
    expect(Object.keys(ko).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(typeof ko[key], key).toBe(typeof en[key]);
      if (typeof en[key] === 'function')
        expect((ko[key] as (...a: never[]) => string).length, key).toBe(
          (en[key] as (...a: never[]) => string).length,
        );
    }
  });

  it('English messages contain no Hangul; Korean messages are all Korean', () => {
    const sample = (v: unknown) =>
      typeof v === 'function' ? (v as (...a: unknown[]) => string)('F', 2, 'L') : String(v);
    for (const [key, value] of Object.entries(en))
      expect(HANGUL.test(sample(value)), key).toBe(false);
    for (const [key, value] of Object.entries(ko)) {
      // Language name is "한국어"/"언어"; every Korean entry has Hangul except
      // the few that are only a URL/command or punctuation.
      if (['ai.copy'].includes(key)) continue;
      expect(HANGUL.test(sample(value)), key).toBe(true);
    }
  });

  it('no user-facing Korean string is left in src/ outside the message table', () => {
    // Comments may be Korean; string literals and JSX text may not.
    const root = path.resolve(__dirname, '../src');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && !p.endsWith(path.join('i18n', 'messages.ts'))) {
          // The language switch names each language in that language.
          if (p.endsWith(path.join('i18n', 'i18n.ts'))) continue;
          const text = fs.readFileSync(p, 'utf8');
          text.split('\n').forEach((line, i) => {
            const code = line.replace(/\/\/.*$/, '');
            const trimmed = code.trim();
            if (/^(\*|\/\*)/.test(trimmed)) return;
            if (HANGUL.test(code)) offenders.push(`${path.relative(root, p)}:${i + 1}`);
          });
        }
      }
    };
    walk(root);
    // mockResponses.ts holds the demo answers per locale ({ en, ko }) and
    // Korean keywords; everything else must go through the table.
    expect(
      offenders.filter((o) => !o.startsWith(path.join('ai', 'prompts', 'mockResponses.ts'))),
    ).toEqual([]);
  });
});

describe('locale', () => {
  it('first run: Korean browsers get Korean, everyone else English', () => {
    expect(defaultLocale(['ko-KR', 'en'])).toBe('ko');
    expect(defaultLocale(['ko'])).toBe('ko');
    expect(defaultLocale(['en-US', 'ko'])).toBe('en');
    expect(defaultLocale(['fr-FR', 'ko-KR'])).toBe('ko');
    expect(defaultLocale(['fr-FR', 'de'])).toBe('en');
    expect(defaultLocale([])).toBe('en');
    // jsdom's navigator is en-US
    expect(getLocale()).toBe('en');
  });

  it('a chosen locale persists and wins over the browser language', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR']);
    reloadPreferences();
    expect(getLocale()).toBe('ko');
    setLocale('en');
    expect(localStorage.getItem(PREFERENCE_KEYS.locale)).toBe('en');
    reloadPreferences();
    expect(getLocale()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    vi.restoreAllMocks();
  });

  it('a bad stored value falls back to the browser default', () => {
    localStorage.setItem(PREFERENCE_KEYS.locale, 'xx');
    reloadPreferences();
    expect(getLocale()).toBe('en');
  });

  it('language names are written in their own language', () => {
    expect(LOCALE_NAMES).toEqual({ en: 'English', ko: '한국어' });
  });
});

describe('messages follow the locale', () => {
  it('schema load errors (made when thrown)', () => {
    expect(explainUnusableSchemaFile('xsd', 'a.xsd')!.message).toMatch(
      /^⚠️ a\.xsd: W3C XML Schema \(\.xsd\) is not supported/,
    );
    expect(explainMissingIncludes('main.rng', ['x.rng']).message).toContain(
      '1 of the files it includes is missing',
    );
    setLocale('ko');
    expect(explainUnusableSchemaFile('xsd', 'a.xsd')!.message).toContain('지원하지 않습니다');
    expect(explainMissingIncludes('main.rng', ['x.rng']).message).toContain(
      '불러오는 파일 1개가 없습니다',
    );
    expect(explainUnusableSchemaFile('dtd', '')!.message).toContain('선택한 파일');
  });

  it('declared-schema warnings', () => {
    const decl = [
      { type: 'xml-model' as const, href: 'x.dtd', format: 'dtd' as const, isLocal: false },
    ];
    expect(buildSchemaAlertMessage(analyzeSchemaDeclarations(decl as never))).toContain(
      'DTD schemas are not supported: x.dtd',
    );
    setLocale('ko');
    expect(buildSchemaAlertMessage(analyzeSchemaDeclarations(decl as never))).toContain(
      'DTD 스키마는 지원되지 않습니다',
    );
  });

  it('error boundary fallback re-renders on a switch', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Boom = () => {
      throw new Error('boom');
    };
    render(
      <ErrorBoundary label="the panel">
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Something went wrong while showing the panel',
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    act(() => setLocale('ko'));
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('useT re-renders components', () => {
    function Label() {
      const tr = useT();
      return <span>{tr('intake.useAsSchema')}</span>;
    }
    render(<Label />);
    expect(screen.getByText('Use as schema')).toBeInTheDocument();
    act(() => setLocale('ko'));
    expect(screen.getByText('스키마로 사용')).toBeInTheDocument();
  });

  it('AI demo: quick actions and canned answers', () => {
    expect(getQuickActions('en').map((a) => a.label)).toEqual([
      'Explain selection',
      'Fix errors',
      'Generate header',
      'Analyse structure',
    ]);
    expect(getQuickActions('ko')[0].label).toBe('선택 설명');
    const ctx = {} as never;
    expect(getMockResponse('persName?', ctx, 'en')).toMatch(/^## The persName tag/);
    expect(getMockResponse('persName?', ctx, 'ko')).toMatch(/^## persName 태그/);
    expect(HANGUL.test(getMockResponse('???', ctx, 'en'))).toBe(false);
  });

  it('t() and translate() agree', () => {
    expect(t('errorBoundary.retry')).toBe(translate('en', 'errorBoundary.retry'));
    setLocale('ko');
    expect(t('errorBoundary.retry')).toBe('다시 시도');
  });

  it('the problem report stays English', () => {
    setLocale('ko');
    const report = buildProblemReport({
      appVersion: '0.8.0',
      browser: 'UA',
      language: 'ko',
      viewport: { width: 800, height: 600 },
      online: true,
      serviceWorker: false,
      fileSystemAccess: false,
      schemaId: null,
      schema: null,
      document: null,
      openTabs: 0,
    });
    expect(HANGUL.test(report)).toBe(false);
  });
});
