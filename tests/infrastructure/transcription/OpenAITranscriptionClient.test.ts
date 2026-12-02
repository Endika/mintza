import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioChunk } from '../../../src/domain/audio/value-objects/AudioChunk';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { AppError } from '../../../src/shared/errors/AppError';
import { CannedHttp } from '../../fakes/CannedHttp';
import { OpenAITranscriptionAdapter } from '../../../src/infrastructure/transcription/OpenAITranscriptionAdapter';
import { OpenAITranscriptionClient } from '../../../src/infrastructure/transcription/OpenAITranscriptionClient';

const canned = (body: unknown): CannedHttp => CannedHttp.of(body);
const formOf = (http: CannedHttp): FormData => {
  const body = http.first.body;
  if (!(body instanceof FormData)) throw new Error('expected a multipart body');
  return body;
};
const key = (): string => 'test-key';
const audio = (): Blob => new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm;codecs=opus' });
const reply = {
  text: '  Kaixo taldea.  ',
  languages: [{ code: 'eu' }],
  usage: { type: 'tokens', input_tokens: 14, output_tokens: 45, total_tokens: 59 },
};

describe('OpenAITranscriptionClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('asks gpt-transcribe for plain json', async () => {
    const http = canned(reply);
    await new OpenAITranscriptionClient(http, key).transcribe(audio(), Language.of('eu'));

    const form = formOf(http);
    expect(http.sent[0]?.url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(http.sent[0]?.headers).toEqual({ Authorization: 'Bearer test-key' });
    expect(form.get('model')).toBe('gpt-transcribe');
    expect(form.get('response_format')).toBe('json');
  });

  it('sends the meeting language as languages[] and never the singular field', async () => {
    const http = canned(reply);
    await new OpenAITranscriptionClient(http, key).transcribe(audio(), Language.of('es'));

    const form = formOf(http);
    expect(form.getAll('languages[]')).toEqual(['es']);
    expect(form.has('language')).toBe(false);
  });

  it('asks for nothing gpt-transcribe cannot return', async () => {
    const http = canned(reply);
    await new OpenAITranscriptionClient(http, key).transcribe(audio(), Language.of('en'));

    const form = formOf(http);
    expect(form.has('include[]')).toBe(false);
    expect(form.has('timestamp_granularities[]')).toBe(false);
  });

  it('reads the text, detected languages and usage', async () => {
    const result = await new OpenAITranscriptionClient(canned(reply), key).transcribe(
      audio(),
      Language.of('eu'),
    );

    if (!result.ok) throw new Error('expected a transcription');
    expect(result.value).toEqual({
      text: '  Kaixo taldea.  ',
      languages: ['eu'],
      usage: { type: 'tokens', input_tokens: 14, output_tokens: 45, total_tokens: 59 },
    });
  });

  it('accepts a reply with only text', async () => {
    const result = await new OpenAITranscriptionClient(canned({ text: 'hi' }), key).transcribe(
      audio(),
      Language.of('en'),
    );

    if (!result.ok) throw new Error('expected a transcription');
    expect(result.value).toEqual({ text: 'hi' });
  });

  it.each([
    ['audio/webm;codecs=opus', 'webm'],
    ['audio/ogg', 'ogg'],
    ['audio/mp4', 'mp4'],
    ['audio/wav', 'wav'],
    ['audio/x-other', 'webm'],
    ['', 'webm'],
  ])('names a %j recording chunk.%s', async (type, extension) => {
    const append = vi.spyOn(FormData.prototype, 'append');
    await new OpenAITranscriptionClient(canned(reply), key).transcribe(
      new Blob(['x'], { type }),
      Language.of('en'),
    );

    const fileCall = append.mock.calls.find(([field]) => field === 'file');
    expect(fileCall?.[2]).toBe(`chunk.${extension}`);
  });

  it.each([undefined, ''])('names a missing key (%j) without calling out', async (missing) => {
    const http = canned(reply);
    const result = await new OpenAITranscriptionClient(http, () => missing).transcribe(
      audio(),
      Language.of('en'),
    );

    if (result.ok) throw new Error('expected a failure');
    expect(result.error.code).toBe('API_KEY_INVALID');
    expect(result.error.reason).toBe('missing_key');
    expect(result.error.message).toBe('GPT Transcribe: missing OpenAI API key');
    expect(http.sent).toEqual([]);
  });

  it('posts to its endpoint and passes a failed request through untouched', async () => {
    const failure = new AppError('NETWORK_ERROR', 'down', undefined, [], 'network');
    const http = CannedHttp.failing(failure);
    const result = await new OpenAITranscriptionClient(http, key).transcribe(
      audio(),
      Language.of('en'),
    );

    expect(http.first.method).toBe('POST');
    if (result.ok) throw new Error('expected a failure');
    expect(result.error).toBe(failure);
  });

  it('names an unreadable reply', async () => {
    const http = CannedHttp.unreadable();
    const result = await new OpenAITranscriptionClient(http, key).transcribe(
      audio(),
      Language.of('en'),
    );

    if (result.ok) throw new Error('expected a failure');
    expect(result.error.reason).toBe('bad_response');
    expect(result.error.code).toBe('TRANSCRIPTION_FAILED');
    expect(result.error.message).toBe('GPT Transcribe: invalid response body');
    expect(result.error.cause).toBeInstanceOf(SyntaxError);
  });
});

describe('OpenAITranscriptionAdapter', () => {
  it('records new segments as gpt-transcribe so they price at its rate', async () => {
    const chunk = new AudioChunk({
      blob: audio(),
      startMs: 0,
      endMs: 30_000,
      mimeType: audio().type,
    });
    const adapter = new OpenAITranscriptionAdapter(
      new OpenAITranscriptionClient(canned(reply), key),
    );

    const result = await adapter.transcribe({ chunk, language: Language.of('eu') });

    if (!result.ok) throw new Error('expected a segment');
    expect(result.value.provider).toBe('gpt-transcribe');
    expect(result.value.text.value).toBe('Kaixo taldea.');
    expect(result.value.durationMs).toBe(30_000);
  });
});
