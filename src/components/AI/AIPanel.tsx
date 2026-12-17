/**
 * AI Panel — a DEMO (v0.6.3).
 *
 * There is no AI model behind it: answers are canned samples from the mock
 * provider. It is labelled as such, and nothing in it changes the document
 * (the "Apply" buttons were removed — a canned answer must never look like a
 * working assistant editing your text). Code in answers can still be copied.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAI } from '../../ai/useAI';
import { useEditor } from '../../store/useEditor';
import { useActiveSchema } from '../../hooks/useActiveSchema';
import { useCursor } from '../../store/useCursor';
import { buildXMLContext } from '../../ai/utils/contextBuilder';
import type { QuickAction } from '../../ai/types';
import { ChatMessage } from './ChatMessage';
import { ChatInput } from './ChatInput';
import { AIActions } from './AIActions';
import './AIPanel.css';
import { useT } from '../../i18n/i18n';

export function AIPanel() {
  const t = useT();
  const { state: aiState, sendMessage, clearMessages } = useAI();
  const { state: editorState, getSelection } = useEditor();
  const schema = useActiveSchema();
  const { line: cursorLine, column: cursorColumn } = useCursor();

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const [hasSelection, setHasSelection] = useState(false);

  // Bounded message rendering. Only the most recent `visibleCount` messages
  // are placed in the DOM; older ones are revealed on demand via the
  // "Load older" button. Combined with `content-visibility: auto` on each
  // ChatMessage (see AIPanel.css), this keeps long sessions responsive
  // without pulling in a virtualization library — the AI feature is
  // mock-default-gated and not expected to hold thousands of messages.
  const MESSAGE_WINDOW_STEP = 50;
  const [visibleCount, setVisibleCount] = useState(MESSAGE_WINDOW_STEP);
  const totalMessages = aiState.messages.length;
  const windowStart = Math.max(0, totalMessages - visibleCount);
  const visibleMessages = useMemo(
    () => aiState.messages.slice(windowStart),
    [aiState.messages, windowStart],
  );
  const hiddenOlderCount = windowStart;
  const loadOlder = useCallback(
    () => setVisibleCount((prev) => prev + MESSAGE_WINDOW_STEP),
    [],
  );
  // Reset the window when the chat is cleared so the next session starts
  // at the default window size. Render-time "adjusting state when a prop
  // changes" pattern (avoids setState-in-effect).
  const [hadMessages, setHadMessages] = useState(totalMessages > 0);
  if (totalMessages > 0 && !hadMessages) {
    setHadMessages(true);
  } else if (totalMessages === 0 && hadMessages) {
    setHadMessages(false);
    setVisibleCount(MESSAGE_WINDOW_STEP);
  }

  // Poll selection state. Using state (not ref) so that AIActions re-renders
  // when selection appears/disappears. The conditional update keeps the
  // re-render rate at 0/sec while idle.
  useEffect(() => {
    const checkSelection = () => {
      const next = getSelection().length > 0;
      setHasSelection((prev) => (prev === next ? prev : next));
    };

    const interval = setInterval(checkSelection, 500);
    return () => clearInterval(interval);
  }, [getSelection]);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [aiState.messages]);

  // Build context and send message. Cursor comes from CursorContext (live);
  // editorState provides content + errors.
  const handleSendMessage = useCallback(
    async (content: string) => {
      const context = buildXMLContext({
        content: editorState.content,
        cursorLine,
        cursorColumn,
        selection: getSelection() || undefined,
        errors: editorState.errors,
        schemaName: schema?.name,
      });

      await sendMessage(content, context);
    },
    [editorState, cursorLine, cursorColumn, schema, getSelection, sendMessage],
  );

  // Handle quick action
  const handleQuickAction = useCallback(
    (action: QuickAction) => {
      let prompt = action.prompt;

      if (action.requiresSelection) {
        const selection = getSelection();
        if (selection) {
          prompt += `\n\n${t('ai.selectedText')}\n\`\`\`xml\n${selection}\n\`\`\``;
        }
      }

      handleSendMessage(prompt);
    },
    [getSelection, handleSendMessage, t],
  );

  return (
    <div className="ai-panel">
      {/* Header */}
      <div className="ai-panel-header">
        <div className="ai-panel-title">
          <span className="ai-icon">🤖</span>
          <span>TEI Assistant</span>
          <span className="mock-indicator">Demo</span>
        </div>
        <div className="ai-panel-actions">
          {aiState.messages.length > 0 && (
            <button
              className="ai-header-button"
              onClick={clearMessages}
              title="Clear chat history"
            >
              🗑️
            </button>
          )}
        </div>
      </div>

      {/* Always visible: this is not an AI model (v0.6.3). */}
      <div className="ai-demo-notice" role="note" data-testid="ai-demo-notice">
        Demo only — answers are canned samples, not from an AI model. Nothing you type is sent anywhere, and
        nothing here changes your document.
      </div>

      {/* Messages */}
      <div className="ai-messages">
        {totalMessages === 0 ? (
          <div className="ai-welcome">
            <p>This panel shows what a TEI encoding assistant could look like.</p>
            <p className="ai-welcome-hint">
              Type a question or use a Quick Action to see a sample answer.
            </p>
          </div>
        ) : (
          <>
            {hiddenOlderCount > 0 && (
              <button
                type="button"
                className="ai-load-older"
                onClick={loadOlder}
                aria-label={`Load ${Math.min(MESSAGE_WINDOW_STEP, hiddenOlderCount)} older messages`}
              >
                ↑ Load {Math.min(MESSAGE_WINDOW_STEP, hiddenOlderCount)} older messages
                <span className="ai-load-older-total"> ({hiddenOlderCount} hidden)</span>
              </button>
            )}
            {visibleMessages.map((message) => (
              <ChatMessage key={message.id} message={message} />
            ))}
          </>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Quick Actions */}
      <AIActions
        onAction={handleQuickAction}
        hasSelection={hasSelection}
        disabled={aiState.isLoading}
      />

      {/* Input */}
      <ChatInput
        onSend={handleSendMessage}
        disabled={aiState.isLoading}
        placeholder={aiState.isLoading ? t('ai.waiting') : t('ai.placeholder')}
      />

      {/* Error display */}
      {aiState.error && (
        <div className="ai-error">
          ⚠️ {aiState.error}
        </div>
      )}
    </div>
  );
}
