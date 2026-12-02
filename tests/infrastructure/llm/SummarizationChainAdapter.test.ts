import { describe, expect, it } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import type { SummarizationRequest } from '../../../src/domain/summary/ports/SummarizationPort';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';
import { SummarizationChainAdapter } from '../../../src/infrastructure/llm/SummarizationChainAdapter';
import type { AppErrorCode, ErrorReason } from '../../../src/shared/errors/AppError';
import { FakeSummarizationPort } from '../../fakes/FakeSummarizationPort';

const request = (): SummarizationRequest => ({
  kind: 'bullet_points',
  transcript: TranscriptText.of('something'),
  template: Template.generic(),
  language: Language.of('en'),
});

const failing = (code: AppErrorCode, reason?: ErrorReason): FakeSummarizationPort =>
  new FakeSummarizationPort({
    kind: 'failure',
    code,
    message: 'it failed',
    ...(reason ? { reason } : {}),
  });

const succeeding = (content = 'second'): FakeSummarizationPort =>
  new FakeSummarizationPort({ kind: 'success', content, provider: 'anthropic' });

const chainOf = (...ports: FakeSummarizationPort[]): SummarizationChainAdapter =>
  new SummarizationChainAdapter(() => ports.map((port, i) => ({ name: `P${i + 1}`, port })));

describe('SummarizationChainAdapter', () => {
  it('returns the first successful provider response and asks no further', async () => {
    const [primary, secondary] = [succeeding('first'), succeeding()];
    const result = await chainOf(primary, secondary).summarize(request());
    expect(result.ok && result.value.content).toBe('first');
    expect(secondary.calls).toHaveLength(0);
  });

  it.each<AppErrorCode>(['API_KEY_INVALID', 'NETWORK_ERROR', 'CONFIG_INVALID'])(
    'moves on after %s',
    async (code) => {
      const secondary = succeeding();
      const result = await chainOf(failing(code), secondary).summarize(request());
      expect(result.ok).toBe(true);
      expect(secondary.calls).toHaveLength(1);
    },
  );

  it.each<ErrorReason>(['refused', 'truncated'])(
    'moves on when a provider declined with %s',
    async (reason) => {
      const secondary = succeeding();
      const result = await chainOf(failing('SUMMARIZATION_FAILED', reason), secondary).summarize(
        request(),
      );
      expect(result.ok).toBe(true);
      expect(secondary.calls).toHaveLength(1);
    },
  );

  it.each<[AppErrorCode, ErrorReason | undefined]>([
    ['SUMMARIZATION_FAILED', undefined],
    ['SUMMARIZATION_FAILED', 'bad_response'],
    ['UNKNOWN', 'no_speech'],
  ])('stops at %s with reason %s', async (code, reason) => {
    const secondary = succeeding();
    const result = await chainOf(failing(code, reason), secondary).summarize(request());
    expect(result.ok).toBe(false);
    expect(secondary.calls).toHaveLength(0);
  });

  it('reports every attempt, with its reason only when it has one', async () => {
    const result = await chainOf(
      failing('API_KEY_INVALID', 'missing_key'),
      failing('NETWORK_ERROR'),
    ).summarize(request());
    if (result.ok) throw new Error('expected a failure');
    expect(result.error.code).toBe('SUMMARIZATION_FAILED');
    expect(result.error.message).toBe('All 2 summarization providers failed');
    expect(result.error.attempts).toStrictEqual([
      { provider: 'P1', code: 'API_KEY_INVALID', message: 'it failed', reason: 'missing_key' },
      { provider: 'P2', code: 'NETWORK_ERROR', message: 'it failed' },
    ]);
  });

  it('says so when no provider is configured', async () => {
    const result = await chainOf().summarize(request());
    if (result.ok) throw new Error('expected a failure');
    expect(result.error.code).toBe('SUMMARIZATION_FAILED');
    expect(result.error.message).toBe('No summarization providers configured');
    expect(result.error.attempts).toEqual([]);
  });
});
