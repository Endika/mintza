// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { Language } from '../../src/domain/language/value-objects/Language';
import { HttpClient } from '../../src/infrastructure/http/HttpClient';
import { GeminiClient } from '../../src/infrastructure/llm/GeminiClient';
import { OpenAIClient } from '../../src/infrastructure/llm/OpenAIClient';
import { GoogleSpeechClient } from '../../src/infrastructure/transcription/GoogleSpeechClient';
import type { AppError, ErrorReason } from '../../src/shared/errors/AppError';
import type { Result } from '../../src/shared/result/Result';

const realFetch = globalThis.fetch;
const key = (): string => 'a-key';
const audio = (): Blob => new Blob(['audio'], { type: 'audio/webm' });
const chat = { model: 'm', system: 's', user: 'u' };

const respondWith = (status: number, body: unknown): void => {
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
};

const reasonOf = <T>(result: Result<T, AppError>): ErrorReason | undefined => {
  if (result.ok) throw new Error('expected a failure');
  return result.error.reason;
};

const googleError = (code: number, status: string, reason: string): object => ({
  error: { code, status, details: [{ reason }] },
});

describe('real HTTP failures reach the provider clients as a reason the interface can translate', () => {
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("passes Google's own reason through Speech instead of a generic hint", async () => {
    respondWith(403, googleError(403, 'PERMISSION_DENIED', 'SERVICE_DISABLED'));
    const result = await new GoogleSpeechClient(new HttpClient(), key).recognize(
      audio(),
      Language.of('en'),
    );
    expect(reasonOf(result)).toBe('api_disabled');
  });

  it('reads a Gemini 400 API_KEY_INVALID as an invalid key', async () => {
    respondWith(400, googleError(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID'));
    expect(reasonOf(await new GeminiClient(new HttpClient(), key).chat(chat))).toBe('invalid_key');
  });

  it('reads a 401 from OpenAI as an invalid key', async () => {
    respondWith(401, { error: { message: 'Incorrect API key provided' } });
    expect(reasonOf(await new OpenAIClient(new HttpClient(), key).chat(chat))).toBe('invalid_key');
  });

  it('reads an unreachable service as a network problem', async () => {
    globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    const result = await new HttpClient().send({
      url: 'https://api.openai.com/v1/models',
      method: 'GET',
      maxRetries: 0,
    });
    expect(reasonOf(result)).toBe('network');
  });
});
