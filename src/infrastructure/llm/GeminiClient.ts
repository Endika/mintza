import type { AppError } from '../../shared/errors/AppError';
import { err, ok, type Result } from '../../shared/result/Result';
import type { HttpClient } from '../http/HttpClient';
import { providerError } from '../providerError';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface GeminiChatRequest {
  readonly model: string;
  readonly system: string;
  readonly user: string;
  readonly temperature?: number;
  readonly maxTokens?: number;
}

export interface GeminiChatResponse {
  readonly content: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
}

interface GeminiBody {
  readonly candidates?: ReadonlyArray<{
    readonly content?: { readonly parts?: ReadonlyArray<{ readonly text?: string }> };
  }>;
  readonly usageMetadata?: {
    readonly promptTokenCount?: number;
    readonly candidatesTokenCount?: number;
  };
}

type GeminiCandidate = NonNullable<GeminiBody['candidates']>[number];
type GeminiPart = { readonly text?: string };

// Stryker disable next-line ArrayDeclaration: a stray entry has no text, so it adds the same empty string as no part
const partsOf = (c: GeminiCandidate): readonly GeminiPart[] => c.content?.parts ?? [];

export class GeminiClient {
  constructor(
    private readonly http: HttpClient,
    private readonly apiKeyProvider: () => string | undefined,
  ) {}

  async chat(request: GeminiChatRequest): Promise<Result<GeminiChatResponse, AppError>> {
    const apiKey = this.apiKeyProvider();
    if (!apiKey) {
      return err(providerError('API_KEY_INVALID', 'missing_key', 'Gemini: missing Gemini API key'));
    }
    const url = `${GEMINI_BASE}/${request.model}:generateContent`;
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: request.system }] },
      contents: [{ role: 'user', parts: [{ text: request.user }] }],
      generationConfig: {
        temperature: request.temperature ?? 0.2,
        maxOutputTokens: request.maxTokens ?? 1024,
      },
    });
    const response = await this.http.send({
      url,
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body,
    });
    if (!response.ok) return response;
    try {
      const parsed = await response.value.json<GeminiBody>();
      const text =
        parsed.candidates
          ?.flatMap(partsOf)
          .map((p) => p.text ?? '')
          .join('') ?? '';
      if (text.length === 0) {
        return err(providerError('SUMMARIZATION_FAILED', 'bad_response', 'Gemini: empty response'));
      }
      return ok({
        content: text,
        promptTokens: parsed.usageMetadata?.promptTokenCount ?? 0,
        completionTokens: parsed.usageMetadata?.candidatesTokenCount ?? 0,
      });
    } catch (cause) {
      return err(
        providerError(
          'SUMMARIZATION_FAILED',
          'bad_response',
          'Gemini: invalid response body',
          cause,
        ),
      );
    }
  }
}
