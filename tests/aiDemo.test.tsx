/**
 * The AI panel is a labelled demo (v0.6.3, plan R3 item 4 — maintainer's
 * decision: keep it, say it is a demo, and remove every control that changes
 * the document from a canned answer).
 *
 * Bug reproduced first: a mock answer showed "삽입 / 교체 / 래핑" (Apply)
 * buttons that edited the document, under a title that presented the panel
 * as a working "TEI Assistant".
 */
import { describe, it, expect, afterEach, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { ChatMessage } from '../src/components/AI/ChatMessage';
import { AIPanel } from '../src/components/AI/AIPanel';
import { RightPanel } from '../src/components/Layout/RightPanel';
import type { AIMessage } from '../src/ai/types';
import { setLocale } from '../src/i18n/i18n';

// These tests assert the KOREAN messages: select that locale explicitly
// (v0.8.0 — English is the default UI language).
beforeEach(() => setLocale('ko'));

const answer: AIMessage = {
  id: 'm1',
  role: 'assistant',
  content: 'Wrap it in a persName.',
  timestamp: 0,
  actions: [
    { type: 'wrap', payload: { tagName: 'persName' } },
    { type: 'insert', payload: { xml: '<persName>X</persName>' } },
    { type: 'replace', payload: { xml: '<persName>X</persName>' } },
    { type: 'navigate', payload: { startLine: 3 } },
  ],
} as AIMessage;

const ai = vi.hoisted(() => ({
  state: { authStatus: 'mock', messages: [] as AIMessage[], isLoading: false, error: null },
  sendMessage: vi.fn(),
  clearMessages: vi.fn(),
}));
vi.mock('../src/ai/useAI', () => ({ useAI: () => ai }));
vi.mock('../src/store/useEditor', () => ({
  useEditor: () => ({ state: { content: '', errors: [] }, getSelection: () => '' }),
}));
vi.mock('../src/hooks/useActiveSchema', () => ({ useActiveSchema: () => null }));
vi.mock('../src/store/useCursor', () => ({ useCursor: () => ({ line: 1, column: 1 }) }));
vi.mock('../src/components/Outline/OutlinePanel', () => ({ OutlinePanel: () => null }));

// jsdom has no scrolling.
Element.prototype.scrollIntoView = vi.fn();

afterEach(cleanup);

describe('AI demo', () => {
  it('an answer with actions offers Copy only — nothing that edits the document', () => {
    render(<ChatMessage message={answer} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['📋 복사']);
    expect(screen.queryByRole('button', { name: /삽입|교체|래핑|이동|Apply/ })).toBeNull();
  });

  it('the panel always says it is a demo with canned answers', () => {
    ai.state.messages = [answer];
    render(<AIPanel />);
    // The UI language here is Korean (beforeEach) — since v0.10.1 the panel is too.
    expect(screen.getByTestId('ai-demo-notice')).toHaveTextContent(
      '데모 전용 — 답변은 미리 준비된 예시이며 AI 모델이 만든 것이 아닙니다.',
    );
    expect(screen.getByText('데모')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /삽입|교체|래핑|Apply/ })).toBeNull();
  });

  it('the tab is labelled as a demo', () => {
    render(<RightPanel />);
    expect(
      screen.getByRole('button', { name: 'AI 데모 (예시 답변, AI 모델 아님)' }),
    ).toHaveTextContent('AI (데모)'); // the UI language here is Korean
  });
});
