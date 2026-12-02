import { describe, expect, it } from 'vitest';
import { AudioChunk } from '../../../src/domain/audio/value-objects/AudioChunk';
import { Language } from '../../../src/domain/language/value-objects/Language';
import type { TranscriptionPort } from '../../../src/domain/transcription/ports/TranscriptionPort';
import type { AzureSpeechClient } from '../../../src/infrastructure/transcription/AzureSpeechClient';
import { AzureSpeechTranscriptionAdapter } from '../../../src/infrastructure/transcription/AzureSpeechTranscriptionAdapter';
import type { GoogleSpeechClient } from '../../../src/infrastructure/transcription/GoogleSpeechClient';
import { GoogleSpeechTranscriptionAdapter } from '../../../src/infrastructure/transcription/GoogleSpeechTranscriptionAdapter';
import type { OpenAITranscriptionClient } from '../../../src/infrastructure/transcription/OpenAITranscriptionClient';
import { OpenAITranscriptionAdapter } from '../../../src/infrastructure/transcription/OpenAITranscriptionAdapter';
import { AppError } from '../../../src/shared/errors/AppError';
import { err, ok, type Result } from '../../../src/shared/result/Result';

type Recognition = { text: string; confidence?: number };

class StubClient {
  readonly languages: Language[] = [];
  readonly blobs: Blob[] = [];

  constructor(private readonly outcome: Result<Recognition, AppError>) {}

  recognize(blob: Blob, language: Language): Promise<Result<Recognition, AppError>> {
    return this.record(blob, language);
  }

  transcribe(blob: Blob, language: Language): Promise<Result<Recognition, AppError>> {
    return this.record(blob, language);
  }

  private record(blob: Blob, language: Language): Promise<Result<Recognition, AppError>> {
    this.blobs.push(blob);
    this.languages.push(language);
    return Promise.resolve(this.outcome);
  }
}

const adapters: ReadonlyArray<readonly [string, (client: StubClient) => TranscriptionPort]> = [
  ['azure', (c) => new AzureSpeechTranscriptionAdapter(c as unknown as AzureSpeechClient)],
  ['google', (c) => new GoogleSpeechTranscriptionAdapter(c as unknown as GoogleSpeechClient)],
  [
    'gpt-transcribe',
    (c) => new OpenAITranscriptionAdapter(c as unknown as OpenAITranscriptionClient),
  ],
];

const chunk = (): AudioChunk =>
  new AudioChunk({
    blob: new Blob(['x'], { type: 'audio/webm' }),
    startMs: 1_000,
    endMs: 31_000,
    mimeType: 'audio/webm',
  });

describe.each(adapters)('%s transcription adapter', (provider, make) => {
  it('turns a recognition into a segment of the chunk, stamped with its provider', async () => {
    const stub = new StubClient(ok({ text: 'hola', confidence: 0.8 }));
    const request = { chunk: chunk(), language: Language.of('eu') };
    const result = await make(stub).transcribe(request);

    if (!result.ok) throw new Error('expected a segment');
    expect(result.value.text.value).toBe('hola');
    expect(result.value.provider).toBe(provider);
    expect([result.value.startMs, result.value.endMs]).toEqual([1_000, 31_000]);
    expect(result.value.id).not.toBe('');
    expect(stub.blobs[0]).toBe(request.chunk.blob);
    expect(stub.languages[0]?.code).toBe('eu');
  });

  it('gives every segment its own id', async () => {
    const adapter = make(new StubClient(ok({ text: 'hola' })));
    const [a, b] = await Promise.all([
      adapter.transcribe({ chunk: chunk(), language: Language.of('es') }),
      adapter.transcribe({ chunk: chunk(), language: Language.of('es') }),
    ]);
    expect(a.ok && b.ok && a.value.id !== b.value.id).toBe(true);
  });

  it('passes a failed call through untouched', async () => {
    const failure = new AppError('NETWORK_ERROR', 'down', undefined, [], 'network');
    const result = await make(new StubClient(err(failure))).transcribe({
      chunk: chunk(),
      language: Language.of('es'),
    });
    if (result.ok) throw new Error('expected a failure');
    expect(result.error).toBe(failure);
  });
});

describe('speech segments', () => {
  it.each(adapters)(
    '%s carries a confidence only when the recognition has one',
    async (_p, make) => {
      const request = { chunk: chunk(), language: Language.of('es') };
      const sure = await make(new StubClient(ok({ text: 'a', confidence: 0.8 }))).transcribe(
        request,
      );
      const unsure = await make(new StubClient(ok({ text: 'a' }))).transcribe(request);
      expect(sure.ok && sure.value.confidence).toBe(0.8);
      expect(unsure.ok && unsure.value.confidence).toBeUndefined();
    },
  );
});
