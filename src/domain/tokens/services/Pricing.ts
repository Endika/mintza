import {
  PRICING,
  type LLMPricing,
  type TranscriptionPricing,
} from '../../../shared/constants/pricing';

const own = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

/** Model and provider names come from files and responses, so `constructor` must not price. */
export const llmPricingFor = (model: string): LLMPricing | undefined => own(PRICING.llm, model);

export const transcriptionPricingFor = (provider: string): TranscriptionPricing | undefined =>
  own(PRICING.transcription, provider);
