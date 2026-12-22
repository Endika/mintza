// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import type { HttpClient } from '../../../src/infrastructure/http/HttpClient';
import { AzureSpeechClient } from '../../../src/infrastructure/transcription/AzureSpeechClient';
import { GoogleSpeechClient } from '../../../src/infrastructure/transcription/GoogleSpeechClient';
import { speechLanguageTag } from '../../../src/infrastructure/transcription/speechLanguageTag';
import { AppError } from '../../../src/shared/errors/AppError';
import type { Result } from '../../../src/shared/result/Result';
import { CannedHttp } from '../../fakes/CannedHttp';

const SECRET = 'speech-SECRET';

interface Recognition {
  readonly text: string;
  readonly confidence?: number;
}

interface Speech {
  readonly name: string;
  readonly make: (http: HttpClient, key: () => string | undefined) => SpeechClient;
  readonly missingKeyMessage: string;
  readonly invalidBodyMessage: string;
  readonly emptyMessage: string;
  readonly answer: (text: string, confidence?: number) => unknown;
  readonly emptyAnswers: readonly unknown[];
}

interface SpeechClient {
  recognize(audio: Blob, language: Language): Promise<Result<Recognition, AppError>>;
}

const speeches = (): Speech[] => [
  {
    name: 'Google',
    make: (http, key) => new GoogleSpeechClient(http, key),
    missingKeyMessage: 'Google Speech: missing Speech API key',
    invalidBodyMessage: 'Google Speech: invalid response body',
    emptyMessage: 'Google Speech: empty response',
    answer: (text, confidence) => ({
      results: [{ alternatives: [{ transcript: text, ...confidenceOf(confidence) }] }],
    }),
    emptyAnswers: [
      {},
      { results: [] },
      { results: [{}] },
      { results: [{ alternatives: [] }] },
      { results: [{ alternatives: [{}] }] },
      { results: [{ alternatives: [{ transcript: '' }] }] },
    ],
  },
  {
    name: 'Azure',
    make: (http, key) => new AzureSpeechClient(http, key, () => 'westeurope'),
    missingKeyMessage: 'Azure Speech: missing subscription key',
    invalidBodyMessage: 'Invalid Azure response',
    emptyMessage: 'Empty Azure response',
    answer: (text, confidence) => ({
      RecognitionStatus: 'Success',
      NBest: [{ Display: text, ...(confidence === undefined ? {} : { Confidence: confidence }) }],
    }),
    emptyAnswers: [{}, { NBest: [] }, { NBest: [{}] }, { NBest: [{ Display: '' }] }],
  },
];

const confidenceOf = (confidence: number | undefined): { confidence?: number } =>
  confidence === undefined ? {} : { confidence };

const speechOf = (name: string): Speech => {
  const found = speeches().find((s) => s.name === name);
  if (!found) throw new Error(`unknown speech client ${name}`);
  return found;
};

const audio = (): Blob => new Blob(['audio'], { type: 'audio/webm;codecs=opus' });
const spanish = (): Language => Language.of('es');

const failureOf = <T>(result: Result<T, AppError>): AppError => {
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

const valueOf = <T>(result: Result<T, AppError>): T => {
  if (!result.ok) throw new Error('expected a recognition');
  return result.value;
};

describe('speechLanguageTag', () => {
  it.each([
    ['es', 'es-ES'],
    ['en', 'en-US'],
    ['eu', 'eu-ES'],
  ] as const)('maps %s to %s', (code, tag) => {
    expect(speechLanguageTag(Language.of(code))).toBe(tag);
  });
});

describe.each(speeches().map((s) => s.name))('%s speech client', (name) => {
  const speech = (): Speech => speechOf(name);

  it('reads the text and the confidence, which may be zero', async () => {
    const client = speech().make(CannedHttp.of(speech().answer('hola', 0)), () => SECRET);
    expect(valueOf(await client.recognize(audio(), spanish()))).toStrictEqual({
      text: 'hola',
      confidence: 0,
    });
  });

  it('leaves the confidence out when the answer has none', async () => {
    const client = speech().make(CannedHttp.of(speech().answer('hola')), () => SECRET);
    expect(valueOf(await client.recognize(audio(), spanish()))).toStrictEqual({ text: 'hola' });
  });

  it.each([undefined, ''])('names a missing key (%j) without calling out', async (missing) => {
    const http = CannedHttp.of();
    const error = failureOf(
      await speech()
        .make(http, () => missing)
        .recognize(audio(), spanish()),
    );
    expect(error.code).toBe('API_KEY_INVALID');
    expect(error.reason).toBe('missing_key');
    expect(error.message).toBe(speech().missingKeyMessage);
    expect(http.sent).toEqual([]);
  });

  it('passes a failed request through untouched', async () => {
    const failure = new AppError('NETWORK_ERROR', 'down', undefined, [], 'network');
    const client = speech().make(CannedHttp.failing(failure), () => SECRET);
    expect(failureOf(await client.recognize(audio(), spanish()))).toBe(failure);
  });

  it('calls an answer without text no speech', async () => {
    for (const body of speech().emptyAnswers) {
      const client = speech().make(CannedHttp.of(body), () => SECRET);
      const error = failureOf(await client.recognize(audio(), spanish()));
      expect(error.message).toBe(speech().emptyMessage);
      expect(error.code).toBe('TRANSCRIPTION_FAILED');
      expect(error.reason).toBe('no_speech');
    }
  });

  it('names an unreadable answer and keeps its cause', async () => {
    const client = speech().make(CannedHttp.unreadable(), () => SECRET);
    const error = failureOf(await client.recognize(audio(), spanish()));
    expect(error.message).toBe(speech().invalidBodyMessage);
    expect(error.code).toBe('TRANSCRIPTION_FAILED');
    expect(error.reason).toBe('bad_response');
    expect(error.cause).toBeInstanceOf(SyntaxError);
  });

  it('keeps its key out of the url and body', async () => {
    const http = CannedHttp.of(speech().answer('hola'));
    await speech()
      .make(http, () => SECRET)
      .recognize(audio(), spanish());
    expect(http.first.url).not.toContain(SECRET);
    expect(typeof http.first.body === 'string' ? http.first.body : '').not.toContain(SECRET);
    expect(http.first.method).toBe('POST');
  });
});

describe('GoogleSpeechClient request', () => {
  const send = async (language: Language, blob: Blob = audio()): Promise<CannedHttp> => {
    const http = CannedHttp.of(speechOf('Google').answer('ok'));
    await new GoogleSpeechClient(http, () => SECRET).recognize(blob, language);
    return http;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts the audio as base64 to the recognize endpoint with the key in its header', async () => {
    const http = await send(Language.of('eu'));
    expect(http.first.url).toBe('https://speech.googleapis.com/v1/speech:recognize');
    expect(http.first.headers).toEqual({
      'content-type': 'application/json',
      'x-goog-api-key': SECRET,
    });
    expect(http.firstBody).toEqual({
      config: {
        encoding: 'WEBM_OPUS',
        sampleRateHertz: 48000,
        languageCode: 'eu-ES',
        enableAutomaticPunctuation: true,
      },
      audio: { content: 'YXVkaW8=' },
    });
  });

  const stubReader = (outcome: { result: unknown } | { error: true }): void => {
    class StubReader {
      result: unknown = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL(): void {
        queueMicrotask(() => {
          if ('error' in outcome) this.onerror?.();
          else {
            this.result = outcome.result;
            this.onload?.();
          }
        });
      }
    }
    vi.stubGlobal('FileReader', StubReader);
  };

  const contentFor = async (result: unknown): Promise<unknown> => {
    stubReader({ result });
    const audioBody = (await send(spanish())).firstBody.audio as { content: unknown };
    return audioBody.content;
  };

  it.each([
    ['everything after the first comma', 'data:audio/webm;base64,AB,C', 'AB,C'],
    ['a comma at the very start', ',abc', 'abc'],
    ['nothing when there is no comma', 'nocomma', ''],
    ['nothing when the result is not text', new ArrayBuffer(2), ''],
  ])('sends %s', async (_label, result, expected) => {
    expect(await contentFor(result)).toBe(expected);
  });

  it('fails when the audio cannot be read', async () => {
    stubReader({ error: true });
    const client = new GoogleSpeechClient(CannedHttp.of(), () => SECRET);
    await expect(client.recognize(audio(), spanish())).rejects.toThrow('FileReader error');
  });
});

describe('AzureSpeechClient request', () => {
  const send = async (
    language: Language,
    blob: Blob = audio(),
    region = 'westeurope',
  ): Promise<CannedHttp> => {
    const http = CannedHttp.of(speechOf('Azure').answer('ok'));
    await new AzureSpeechClient(
      http,
      () => SECRET,
      () => region,
    ).recognize(blob, language);
    return http;
  };

  it('posts the audio itself to the regional endpoint with the key in its header', async () => {
    const blob = audio();
    const http = await send(Language.of('eu'), blob, 'northeurope');
    expect(http.first.url).toBe(
      'https://northeurope.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=eu-ES&format=detailed',
    );
    expect(http.first.method).toBe('POST');
    expect(http.first.body).toBe(blob);
    expect(http.first.headers).toEqual({
      'Ocp-Apim-Subscription-Key': SECRET,
      'Content-Type': 'audio/webm;codecs=opus',
      Accept: 'application/json',
    });
  });

  it('announces its own content type, or webm opus when the blob has none', async () => {
    const ogg = await send(spanish(), new Blob(['x'], { type: 'audio/ogg' }));
    expect(ogg.first.headers?.['Content-Type']).toBe('audio/ogg');
    const untyped = await send(spanish(), new Blob(['x']));
    expect(untyped.first.headers?.['Content-Type']).toBe('audio/webm;codecs=opus');
  });

  it.each(['', '  '])('names a missing region (%j) without calling out', async (region) => {
    const http = CannedHttp.of();
    const client = new AzureSpeechClient(
      http,
      () => SECRET,
      () => region,
    );
    const error = failureOf(await client.recognize(audio(), spanish()));
    expect(error.code).toBe('CONFIG_INVALID');
    expect(error.reason).toBe('missing_region');
    expect(error.message).toBe('Azure Speech: missing region');
    expect(http.sent).toEqual([]);
  });

  const recognise = (body: unknown): Promise<Result<Recognition, AppError>> =>
    new AzureSpeechClient(
      CannedHttp.of(body),
      () => SECRET,
      () => 'westeurope',
    ).recognize(audio(), spanish());

  it('reads a status other than Success as no speech', async () => {
    const error = failureOf(await recognise({ RecognitionStatus: 'NoMatch', DisplayText: 'x' }));
    expect(error.message).toBe('Azure recognition status: NoMatch');
    expect(error.code).toBe('TRANSCRIPTION_FAILED');
    expect(error.reason).toBe('no_speech');
  });

  it.each([{}, { RecognitionStatus: '' }, { RecognitionStatus: 'Success' }])(
    'reads %j as a recognition',
    async (status) => {
      expect(valueOf(await recognise({ ...status, DisplayText: 'hola' })).text).toBe('hola');
    },
  );

  it('prefers the best candidate over the plain display text', async () => {
    const best = { NBest: [{ Display: 'best', Confidence: 0.9 }], DisplayText: 'plain' };
    expect(valueOf(await recognise(best))).toStrictEqual({ text: 'best', confidence: 0.9 });
    expect(valueOf(await recognise({ NBest: [{}], DisplayText: 'plain' }))).toStrictEqual({
      text: 'plain',
    });
  });
});
