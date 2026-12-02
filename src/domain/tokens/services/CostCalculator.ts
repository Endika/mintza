import type { TranscriptionProviderName } from '../../transcription/value-objects/TranscriptionProvider';
import { Money } from '../value-objects/Money';
import { TokenCount } from '../value-objects/TokenCount';
import { llmPricingFor, transcriptionPricingFor } from './Pricing';

export class CostCalculator {
  transcriptionCost(provider: TranscriptionProviderName, durationMs: number): Money {
    const pricing = transcriptionPricingFor(provider);
    if (!pricing) return Money.zero();
    return Money.fromUsd((Math.max(0, durationMs) / 60_000) * pricing.perMinuteUsd);
  }

  llmCost(model: string, tokensIn: TokenCount, tokensOut: TokenCount): Money {
    const pricing = llmPricingFor(model);
    if (!pricing) return Money.zero();
    const inCost = (tokensIn.value / 1_000_000) * pricing.inputPerMillion;
    const outCost = (tokensOut.value / 1_000_000) * pricing.outputPerMillion;
    return Money.fromUsd(inCost + outCost);
  }

  estimateLlmInputCost(model: string, transcriptText: string): Money {
    const tokens = TokenCount.estimateFromText(transcriptText);
    return this.llmCost(model, tokens, TokenCount.zero());
  }
}
