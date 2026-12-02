import { describe, expect, it } from 'vitest';
import type {
  ApiKeyProviderName,
  ServiceCheck,
} from '../../../src/domain/meeting/ports/ApiKeyValidator';
import { HttpApiKeyValidator } from '../../../src/infrastructure/api/HttpApiKeyValidator';
import { AppError, type ErrorReason } from '../../../src/shared/errors/AppError';
import { CannedHttp } from '../../fakes/CannedHttp';

const KEY = 'the-SECRET-key';

interface Probe {
  readonly service: string;
  readonly url: string;
  readonly headers: Record<string, string>;
}

const probes = (): Record<ApiKeyProviderName, Probe> => ({
  openai: {
    service: 'OpenAI',
    url: 'https://api.openai.com/v1/models',
    headers: { Authorization: `Bearer ${KEY}` },
  },
  anthropic: {
    service: 'Anthropic',
    url: 'https://api.anthropic.com/v1/models',
    headers: {
      'x-api-key': KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
  },
  azure: {
    service: 'Azure',
    url: 'https://management.azure.com/subscriptions?api-version=2020-01-01',
    headers: { Authorization: `Bearer ${KEY}` },
  },
  google: {
    service: 'Google Gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
    headers: { 'x-goog-api-key': KEY },
  },
  googleSpeech: {
    service: 'Google Speech',
    url: 'https://speech.googleapis.com/v1/operations',
    headers: { 'x-goog-api-key': KEY },
  },
});

const names = Object.keys(probes()) as ApiKeyProviderName[];

const checksOf = async (
  http: CannedHttp,
  provider: ApiKeyProviderName,
): Promise<ServiceCheck[]> => {
  const result = await new HttpApiKeyValidator(http).validate(provider, KEY);
  if (!result.ok) throw new Error('validation should produce checks');
  return [...result.value.checks];
};

describe.each(names)('%s key check', (provider) => {
  it('lists the models of its own service with only its own key, without a paid call', async () => {
    const expected = probes()[provider];
    const http = CannedHttp.of({});
    expect(await checksOf(http, provider)).toEqual([{ service: expected.service, ok: true }]);

    expect(http.sent).toHaveLength(1);
    expect(http.first.url).toBe(expected.url);
    expect(http.first.method).toBe('GET');
    expect(http.first.headers).toEqual(expected.headers);
    expect(http.first.body).toBeUndefined();
    expect(http.first.url).not.toContain(KEY);
  });

  it('gives up quickly and does not retry', async () => {
    const http = CannedHttp.of({});
    await checksOf(http, provider);
    expect([http.first.timeoutMs, http.first.maxRetries]).toEqual([6_000, 0]);
  });

  it('trims the key before using it', async () => {
    const http = CannedHttp.of({});
    await new HttpApiKeyValidator(http).validate(provider, `  ${KEY}\n`);
    expect(http.first.headers).toEqual(probes()[provider].headers);
  });

  it.each(['', '   '])('names an empty key (%j) without calling out', async (key) => {
    const http = CannedHttp.of({});
    const result = await new HttpApiKeyValidator(http).validate(provider, key);
    if (result.ok) throw new Error('expected a failure');
    expect(result.error.code).toBe('API_KEY_INVALID');
    expect(result.error.reason).toBe('missing_key');
    expect(result.error.message).toBe('Empty key');
    expect(http.sent).toEqual([]);
  });
});

describe('a failed key check', () => {
  const failedWith = (reason: ErrorReason | undefined): CannedHttp =>
    CannedHttp.failing(new AppError('NETWORK_ERROR', 'x', undefined, [], reason));

  it.each<ErrorReason>([
    'invalid_key',
    'api_blocked',
    'key_restricted',
    'api_disabled',
    'billing_disabled',
    'network',
  ])('reports %s as it is', async (reason) => {
    expect(await checksOf(failedWith(reason), 'openai')).toEqual([
      { service: 'OpenAI', ok: false, reason },
    ]);
  });

  it.each<ErrorReason | undefined>(['unknown', 'missing_key', 'no_speech', undefined])(
    'reports %s as unknown',
    async (reason) => {
      expect(await checksOf(failedWith(reason), 'openai')).toEqual([
        { service: 'OpenAI', ok: false, reason: 'unknown' },
      ]);
    },
  );
});
