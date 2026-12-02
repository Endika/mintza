import type { Language } from '../../domain/language/value-objects/Language';
import { definedProp } from '../../shared/definedProp';
import type { AppError } from '../../shared/errors/AppError';
import { err, ok, type Result } from '../../shared/result/Result';
import type { HttpClient } from '../http/HttpClient';
import { providerError } from '../providerError';
import { speechLanguageTag } from './speechLanguageTag';

const GOOGLE_URL = 'https://speech.googleapis.com/v1/speech:recognize';

export interface GoogleSpeechResult {
  readonly text: string;
  readonly confidence?: number;
}

interface GoogleResponseBody {
  readonly results?: ReadonlyArray<{
    readonly alternatives?: ReadonlyArray<{
      readonly transcript?: string;
      readonly confidence?: number;
    }>;
  }>;
}

export class GoogleSpeechClient {
  constructor(
    private readonly http: HttpClient,
    private readonly apiKeyProvider: () => string | undefined,
  ) {}

  async recognize(audio: Blob, language: Language): Promise<Result<GoogleSpeechResult, AppError>> {
    const apiKey = this.apiKeyProvider();
    if (!apiKey) {
      return err(
        providerError('API_KEY_INVALID', 'missing_key', 'Google Speech: missing Speech API key'),
      );
    }
    const base64 = await blobToBase64(audio);
    const body = JSON.stringify({
      config: {
        encoding: 'WEBM_OPUS',
        sampleRateHertz: 48000,
        languageCode: speechLanguageTag(language),
        enableAutomaticPunctuation: true,
      },
      audio: { content: base64 },
    });
    const response = await this.http.send({
      url: GOOGLE_URL,
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body,
    });
    if (!response.ok) return response;
    try {
      const parsed = await response.value.json<GoogleResponseBody>();
      const first = parsed.results?.[0]?.alternatives?.[0];
      if (!first?.transcript) {
        return err(
          providerError('TRANSCRIPTION_FAILED', 'no_speech', 'Google Speech: empty response'),
        );
      }
      return ok({
        text: first.transcript,
        ...definedProp('confidence', first.confidence),
      });
    } catch (cause) {
      return err(
        providerError(
          'TRANSCRIPTION_FAILED',
          'bad_response',
          'Google Speech: invalid response body',
          cause,
        ),
      );
    }
  }
}

const asText = (value: unknown): string => String(value);

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = (): void => reject(new Error('FileReader error'));
    reader.onload = (): void => {
      const url = asText(reader.result);
      const comma = url.indexOf(',');
      resolve(comma >= 0 ? url.slice(comma + 1) : '');
    };
    reader.readAsDataURL(blob);
  });
