/**
 * Mock AI Provider
 *
 * Development/testing provider that returns pre-defined responses.
 * Simulates realistic AI delays for UX testing.
 */

import type { AIMessage, XMLContext } from '../types';
import type { IAIProvider, ChatOptions } from './types';
import { t } from '../../i18n/i18n';
import { IS_EMBED_SLIM, notInThisBuild } from '../../schema/buildFlags';

/** Simulate network delay */
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class MockAIProvider implements IAIProvider {
  readonly id = 'mock' as const;
  readonly name = 'Mock (Development)';

  async chat(messages: AIMessage[], context: XMLContext, _options?: ChatOptions): Promise<string> {
    // Simulate realistic API delay (800-1500ms)
    await delay(800 + Math.random() * 700);

    // Get the last user message
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');

    if (!lastUserMessage) {
      return t('ai.mockEmpty');
    }

    // The canned answers (both languages) load with the first question,
    // not with the app (v0.8.0: kept out of the main bundle).
    // No AI demo in the slim embed build (v0.11.1; the import is dropped).
    const { getMockResponse } = await (IS_EMBED_SLIM
      ? Promise.reject(notInThisBuild('The AI demo'))
      : import('../prompts/mockResponses'));
    return getMockResponse(lastUserMessage.content, context);
  }

  isAvailable(): boolean {
    return true; // Always available
  }
}

/** Singleton instance */
export const mockProvider = new MockAIProvider();
