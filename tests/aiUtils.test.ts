/**
 * The AI demo's pure helpers (v0.8.1 coverage): parsing ```xml-action blocks
 * out of an answer, and the context the panel sends with a question.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { parseAIResponse } from '../src/ai/utils/responseParser';
import { buildXMLContext } from '../src/ai/utils/contextBuilder';
import { setLocale } from '../src/i18n/i18n';

const block = (body: string) => '```xml-action\n' + body + '\n```';

describe('parseAIResponse', () => {
  afterEach(() => setLocale('en'));

  it('returns plain text unchanged and no actions', () => {
    expect(parseAIResponse('Just an answer.')).toEqual({ content: 'Just an answer.', actions: [] });
  });

  it('extracts single-line fields and replaces the block with a placeholder', () => {
    const { content, actions } = parseAIResponse(
      `Before\n${block('type: navigate\nstartLine: 12\nexplanation: the error is here')}\nAfter`,
    );
    expect(actions).toEqual([
      {
        type: 'navigate',
        payload: {
          xml: undefined,
          startLine: 12,
          endLine: undefined,
          tagName: undefined,
          explanation: 'the error is here',
        },
      },
    ]);
    expect(content).toBe('Before\n\n_[Action block — apply with the buttons below]_\n\nAfter');
  });

  it('reads a multi-line value until the next unindented field', () => {
    const { actions } = parseAIResponse(
      block('type: replace\nxml: |\n  <p>\n    <hi>x</hi>\n  </p>\nstartLine: 3\nendLine: 5'),
    );
    expect(actions[0].payload).toMatchObject({
      xml: '<p>\n  <hi>x</hi>\n</p>',
      startLine: 3,
      endLine: 5,
    });
  });

  it('keeps a multi-line value that ends the block, and one that follows another', () => {
    const { actions } = parseAIResponse(
      block('type: insert\nexplanation: |\n  first\nxml: |\n  <lb/>'),
    );
    expect(actions[0].payload).toMatchObject({ explanation: 'first', xml: '<lb/>' });
  });

  it('drops blocks with no type or an unknown type, keeps the rest in order', () => {
    const { actions } = parseAIResponse(
      [
        block('xml: <p/>'),
        block('type: delete'),
        block('type: wrap\ntagName: hi'),
        block('type: explain'),
      ].join('\n'),
    );
    expect(actions.map((a) => a.type)).toEqual(['wrap', 'explain']);
    expect(actions[0].payload.tagName).toBe('hi');
  });

  it('parses again from the start on every call (global pattern state is reset)', () => {
    const text = block('type: explain');
    expect(parseAIResponse(text).actions).toHaveLength(1);
    expect(parseAIResponse(text).actions).toHaveLength(1);
  });

  it('writes the placeholder in the UI language', () => {
    setLocale('ko');
    expect(parseAIResponse(block('type: explain')).content).toContain('액션 블록');
  });
});

describe('buildXMLContext', () => {
  const doc = [
    '<TEI>',
    '  <text>',
    '    <body>',
    '      <p>one <lb/> two</p>',
    '      <p>',
    '        x',
  ].join('\n');

  it('passes position, schema and errors through', () => {
    const ctx = buildXMLContext({
      content: doc,
      cursorLine: 6,
      cursorColumn: 3,
      selection: 'x',
      schemaName: 'TEI Lite',
      errors: [{ line: 4, column: 1, message: 'bad', severity: 'warning' }],
    });
    expect(ctx).toMatchObject({
      content: doc,
      cursorLine: 6,
      cursorColumn: 3,
      selection: 'x',
      schemaName: 'TEI Lite',
      errors: [{ line: 4, message: 'bad', severity: 'warning' }],
    });
  });

  it('builds the element path at the cursor (closed and self-closing tags drop out)', () => {
    expect(buildXMLContext({ content: doc, cursorLine: 6, cursorColumn: 1 }).elementPath).toBe(
      'TEI > text > body > p',
    );
    expect(buildXMLContext({ content: doc, cursorLine: 4, cursorColumn: 1 }).elementPath).toBe(
      'TEI > text > body',
    );
  });

  it('pops an element closed on a later line', () => {
    const content = ['<div>', '  <head>', '    T', '  </head>', '  <p>', '    x'].join('\n');
    expect(buildXMLContext({ content, cursorLine: 6, cursorColumn: 1 }).elementPath).toBe(
      'div > p',
    );
  });

  it('says "document" outside any element and treats an empty selection as none', () => {
    const ctx = buildXMLContext({
      content: '<?xml version="1.0"?>',
      cursorLine: 1,
      cursorColumn: 1,
      selection: '',
    });
    expect(ctx.elementPath).toBe('document');
    expect(ctx.selection).toBeUndefined();
    expect(ctx.errors).toBeUndefined();
  });

  it('caps the content at 50 KB and clamps a cursor past the end', () => {
    const big = '<a>' + 'x'.repeat(60 * 1024);
    const ctx = buildXMLContext({ content: big, cursorLine: 99, cursorColumn: 1 });
    expect(ctx.content).toHaveLength(50 * 1024);
    expect(ctx.elementPath).toBe('a');
  });
});
