import { describe, expect, it } from 'vitest';
import { AudioChunk } from '../../../src/domain/audio/value-objects/AudioChunk';
import { Language } from '../../../src/domain/language/value-objects/Language';
import type { TranscriptionRequest } from '../../../src/domain/transcription/ports/TranscriptionPort';
import { TranscriptionChainAdapter } from '../../../src/infrastructure/transcription/TranscriptionChainAdapter';
import type { AppErrorCode, ErrorReason } from '../../../src/shared/errors/AppError';
import { FakeTranscriptionPort } from '../../fakes/FakeTranscriptionPort';

const request = (): TranscriptionRequest => ({
  chunk: new AudioChunk({
    blob: new Blob([new Uint8Array([0])], { type: 'audio/webm' }),
    startMs: 0,
    endMs: 30_000,
    mimeType: 'audio/webm',
  }),
  language: Language.of('en'),
});

const failing = (code: AppErrorCode, reason?: ErrorReason): FakeTranscriptionPort =>
  new FakeTranscriptionPort({
    kind: 'failure',
    code,
    message: 'it failed',
    ...(reason ? { reason } : {}),
  });

const succeeding = (text = 'B'): FakeTranscriptionPort =>
  new FakeTranscriptionPort({ kind: 'success', text, provider: 'google' });

const chainOf = (...ports: FakeTranscriptionPort[]): TranscriptionChainAdapter =>
  new TranscriptionChainAdapter(() => ports.map((port, i) => ({ name: `P${i + 1}`, port })));

describe('TranscriptionChainAdapter', () => {
  it('returns the first successful provider and asks no further', async () => {
    const [a, b] = [succeeding('A'), succeeding()];
    const result = await chainOf(a, b).transcribe(request());
    expect(result.ok && result.value.text.value).toBe('A');
    expect(b.calls).toHaveLength(0);
  });

  it.each<AppErrorCode>(['API_KEY_INVALID', 'NETWORK_ERROR', 'CONFIG_INVALID'])(
    'moves on after %s',
    async (code) => {
      const b = succeeding();
      const result = await chainOf(failing(code), b).transcribe(request());
      expect(result.ok).toBe(true);
      expect(b.calls).toHaveLength(1);
    },
  );

  it('stops on any other error', async () => {
    const b = succeeding();
    const result = await chainOf(failing('TRANSCRIPTION_FAILED', 'no_speech'), b).transcribe(
      request(),
    );
    expect(result.ok).toBe(false);
    expect(b.calls).toHaveLength(0);
  });

  it('reports every attempt, with its reason only when it has one', async () => {
    const result = await chainOf(
      failing('API_KEY_INVALID', 'missing_key'),
      failing('NETWORK_ERROR'),
    ).transcribe(request());
    if (result.ok) throw new Error('expected a failure');
    expect(result.error.code).toBe('TRANSCRIPTION_FAILED');
    expect(result.error.message).toBe('All 2 transcription providers failed');
    expect(result.error.attempts).toStrictEqual([
      { provider: 'P1', code: 'API_KEY_INVALID', message: 'it failed', reason: 'missing_key' },
      { provider: 'P2', code: 'NETWORK_ERROR', message: 'it failed' },
    ]);
  });

  it('says so when no provider is configured', async () => {
    const result = await chainOf().transcribe(request());
    if (result.ok) throw new Error('expected a failure');
    expect(result.error.code).toBe('TRANSCRIPTION_FAILED');
    expect(result.error.message).toBe('No transcription providers configured');
    expect(result.error.attempts).toEqual([]);
  });
});
