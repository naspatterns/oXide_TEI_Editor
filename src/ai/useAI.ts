import { createContext, useContext } from 'react';
import type { AIState, XMLContext } from './types';

export interface AIContextValue {
  /** Current AI state */
  state: AIState;

  /** Send a message to the AI */
  sendMessage: (content: string, context: XMLContext) => Promise<void>;

  /** Clear chat history */
  clearMessages: () => void;
}

export const AIContext = createContext<AIContextValue | null>(null);

export function useAI(): AIContextValue {
  const ctx = useContext(AIContext);
  if (!ctx) {
    throw new Error('useAI must be used within AIProvider');
  }
  return ctx;
}
