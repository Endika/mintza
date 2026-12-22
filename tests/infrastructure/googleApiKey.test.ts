// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Language } from '../../src/domain/language/value-objects/Language';
import { HttpApiKeyValidator } from '../../src/infrastructure/api/HttpApiKeyValidator';
import type { HttpRequest } from '../../src/infrastructure/http/HttpClient';
import { CannedHttp } from '../fakes/CannedHttp';
import { GeminiClient } from '../../src/infrastructure/llm/GeminiClient';
import { GoogleSpeechClient } from '../../src/infrastructure/transcription/GoogleSpeechClient';

const KEY = 'AIza-secret';

const expectKeyInHeaderOnly = (requests: readonly HttpRequest[]): void => {
  expect(requests.length).toBeGreaterThan(0);
  for (const request of requests) {
    expect(request.url).not.toContain(KEY);
    expect(new URL(request.url).searchParams.has('key')).toBe(false);
    expect(request.headers?.['x-goog-api-key']).toBe(KEY);
  }
};

describe('Google API keys travel in a header, never in the URL', () => {
  it('tests the Gemini key against Gemini only, in x-goog-api-key', async () => {
    const http = CannedHttp.of();
    await new HttpApiKeyValidator(http).validate('google', KEY);
    expect(http.sent.map((r) => new URL(r.url).host)).toEqual([
      'generativelanguage.googleapis.com',
    ]);
    expectKeyInHeaderOnly(http.sent);
  });

  it('tests the Speech key against Speech only, in x-goog-api-key', async () => {
    const http = CannedHttp.of();
    await new HttpApiKeyValidator(http).validate('googleSpeech', KEY);
    expect(http.sent.map((r) => new URL(r.url).host)).toEqual(['speech.googleapis.com']);
    expectKeyInHeaderOnly(http.sent);
  });

  it('summarizes with Gemini using the header', async () => {
    const http = CannedHttp.of({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] });
    await new GeminiClient(http, () => KEY).chat({
      model: 'gemini-2.0-flash',
      system: 'sys',
      user: 'hi',
    });
    expectKeyInHeaderOnly(http.sent);
  });

  it('transcribes with Google Speech using the header', async () => {
    const http = CannedHttp.of({ results: [{ alternatives: [{ transcript: 'hola' }] }] });
    await new GoogleSpeechClient(http, () => KEY).recognize(
      new Blob(['audio'], { type: 'audio/webm' }),
      Language.of('es'),
    );
    expectKeyInHeaderOnly(http.sent);
  });
});
