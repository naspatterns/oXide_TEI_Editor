/**
 * AI Provider Factory
 *
 * Creates and manages AI provider instances.
 * Currently only Mock provider is available.
 * Future: Add OpenAI, Anthropic, Google providers.
 */

import type { AIProvider } from '../types';
import type { IAIProvider } from './types';
import { mockProvider } from './mock';

/** Provider registry */
const providers: Map<AIProvider, IAIProvider> = new Map([['mock', mockProvider]]);

/**
 * Get a provider by ID.
 * Falls back to mock provider if not found.
 */
export function getProvider(id: AIProvider): IAIProvider {
  return providers.get(id) ?? mockProvider;
}
