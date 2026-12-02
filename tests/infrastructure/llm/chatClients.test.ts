import { describe, expect, it } from 'vitest';
import type { HttpClient } from '../../../src/infrastructure/http/HttpClient';
import { ClaudeClient } from '../../../src/infrastructure/llm/ClaudeClient';
import { GeminiClient } from '../../../src/infrastructure/llm/GeminiClient';
import { OpenAIClient } from '../../../src/infrastructure/llm/OpenAIClient';
import { AppError } from '../../../src/shared/errors/AppError';
import type { Result } from '../../../src/shared/result/Result';
import { CannedHttp } from '../../fakes/CannedHttp';

const SECRET = 'sk-SECRET-123';
const chat = { model: 'the-model', system: 'be brief', user: 'summarise this' };

interface Reply {
  readonly content: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
}

interface Provider {
  readonly name: string;
  readonly make: (http: HttpClient, key: () => string | undefined) => ChatClient;
  readonly url: string;
  readonly authHeader: readonly [string, string];
  readonly contentTypeHeader: string;
  readonly answer: (text: string, tokens?: readonly [number, number]) => unknown;
  readonly emptyAnswers: readonly unknown[];
  readonly emptyMessage: string;
  readonly missingKeyMessage: string;
  readonly invalidBodyMessage: string;
}

interface ChatClient {
  chat(request: typeof chat): Promise<Result<Reply, AppError>>;
}

const providers = (): Provider[] => [
  {
    name: 'OpenAI',
    make: (http, key) => new OpenAIClient(http, key),
    url: 'https://api.openai.com/v1/chat/completions',
    authHeader: ['Authorization', `Bearer ${SECRET}`],
    contentTypeHeader: 'Content-Type',
    answer: (text, tokens) => ({
      choices: [{ message: { content: text } }],
      ...(tokens ? { usage: { prompt_tokens: tokens[0], completion_tokens: tokens[1] } } : {}),
    }),
    emptyAnswers: [
      { choices: [] },
      { choices: [{ message: {} }] },
      { choices: [{ message: { content: '' } }] },
      { choices: [{ message: { content: 7 } }] },
    ],
    emptyMessage: 'OpenAI: empty response',
    missingKeyMessage: 'OpenAI: missing OpenAI API key',
    invalidBodyMessage: 'OpenAI: invalid response body',
  },
  {
    name: 'Claude',
    make: (http, key) => new ClaudeClient(http, key),
    url: 'https://api.anthropic.com/v1/messages',
    authHeader: ['x-api-key', SECRET],
    contentTypeHeader: 'content-type',
    answer: (text, tokens) => ({
      content: [{ type: 'text', text }],
      ...(tokens ? { usage: { input_tokens: tokens[0], output_tokens: tokens[1] } } : {}),
    }),
    emptyAnswers: [
      { content: [] },
      { content: [{ type: 'text' }] },
      { content: [{ type: 'text', text: '' }] },
      { content: [{ type: 'tool_use', text: 'not for the reader' }] },
    ],
    emptyMessage: 'Claude: empty response',
    missingKeyMessage: 'Claude: missing Anthropic API key',
    invalidBodyMessage: 'Claude: invalid response body',
  },
  {
    name: 'Gemini',
    make: (http, key) => new GeminiClient(http, key),
    url: 'https://generativelanguage.googleapis.com/v1beta/models/the-model:generateContent',
    authHeader: ['x-goog-api-key', SECRET],
    contentTypeHeader: 'content-type',
    answer: (text, tokens) => ({
      candidates: [{ content: { parts: [{ text }] } }],
      ...(tokens
        ? { usageMetadata: { promptTokenCount: tokens[0], candidatesTokenCount: tokens[1] } }
        : {}),
    }),
    emptyAnswers: [
      {},
      { candidates: [] },
      { candidates: [{}] },
      { candidates: [{ content: {} }] },
      { candidates: [{ content: { parts: [{}] } }] },
      { candidates: [{ content: { parts: [{ text: '' }] } }] },
    ],
    emptyMessage: 'Gemini: empty response',
    missingKeyMessage: 'Gemini: missing Gemini API key',
    invalidBodyMessage: 'Gemini: invalid response body',
  },
];

const names = (): string[] => providers().map((p) => p.name);
const providerOf = (name: string): Provider => {
  const found = providers().find((p) => p.name === name);
  if (!found) throw new Error(`unknown provider ${name}`);
  return found;
};

const failureOf = <T>(result: Result<T, AppError>): AppError => {
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

const valueOf = (result: Result<Reply, AppError>): Reply => {
  if (!result.ok) throw new Error('expected an answer');
  return result.value;
};

describe.each(names())('%s chat client', (name) => {
  const provider = (): Provider => providerOf(name);
  const withBody = (body: unknown): { http: CannedHttp; client: ChatClient } => {
    const http = CannedHttp.of(body);
    return { http, client: provider().make(http, () => SECRET) };
  };

  it('sends one POST to its own endpoint with its key in its own header only', async () => {
    const p = provider();
    const { http, client } = withBody(p.answer('ok'));
    await client.chat(chat);

    expect(http.sent).toHaveLength(1);
    expect(http.first.url).toBe(p.url);
    expect(http.first.method).toBe('POST');
    const [authName, authValue] = p.authHeader;
    expect(http.first.headers?.[authName]).toBe(authValue);
    expect(http.first.headers?.[p.contentTypeHeader]).toBe('application/json');
    const elsewhere = Object.entries(http.first.headers ?? {}).filter(([k]) => k !== authName);
    expect(JSON.stringify(elsewhere)).not.toContain(SECRET);
    expect(http.first.url).not.toContain(SECRET);
    expect(http.first.body as string).not.toContain(SECRET);
  });

  it('puts the system and user text in the body', async () => {
    const { http, client } = withBody(provider().answer('ok'));
    await client.chat(chat);
    const body = http.first.body as string;
    expect(body).toContain('be brief');
    expect(body).toContain('summarise this');
    expect(body.indexOf('be brief')).toBeLessThan(body.indexOf('summarise this'));
  });

  it('reads the text and the token usage', async () => {
    const { client } = withBody(provider().answer('the summary', [120, 34]));
    expect(valueOf(await client.chat(chat))).toEqual({
      content: 'the summary',
      promptTokens: 120,
      completionTokens: 34,
    });
  });

  it('counts no tokens when the answer reports none', async () => {
    const { client } = withBody(provider().answer('the summary'));
    const reply = valueOf(await client.chat(chat));
    expect([reply.promptTokens, reply.completionTokens]).toEqual([0, 0]);
  });

  it.each([undefined, ''])('names a missing key (%j) without calling out', async (missing) => {
    const http = CannedHttp.of();
    const error = failureOf(
      await provider()
        .make(http, () => missing)
        .chat(chat),
    );
    expect(error.code).toBe('API_KEY_INVALID');
    expect(error.reason).toBe('missing_key');
    expect(error.message).toBe(provider().missingKeyMessage);
    expect(error.attempts).toEqual([]);
    expect(http.sent).toEqual([]);
  });

  it('passes a failed request through untouched', async () => {
    const failure = new AppError('NETWORK_ERROR', 'down', undefined, [], 'network');
    const client = provider().make(CannedHttp.failing(failure), () => SECRET);
    expect(failureOf(await client.chat(chat))).toBe(failure);
  });

  it('calls an answer without text empty, not broken', async () => {
    for (const body of provider().emptyAnswers) {
      const { client } = withBody(body);
      const error = failureOf(await client.chat(chat));
      expect(error.message).toBe(provider().emptyMessage);
      expect(error.code).toBe('SUMMARIZATION_FAILED');
      expect(error.reason).toBe('bad_response');
      expect(error.attempts).toEqual([]);
    }
  });

  it('names an unreadable answer and keeps its cause', async () => {
    const client = provider().make(CannedHttp.unreadable(), () => SECRET);
    const error = failureOf(await client.chat(chat));
    expect(error.message).toBe(provider().invalidBodyMessage);
    expect(error.code).toBe('SUMMARIZATION_FAILED');
    expect(error.reason).toBe('bad_response');
    expect(error.cause).toBeInstanceOf(SyntaxError);
    expect(error.attempts).toEqual([]);
  });
});

describe('OpenAI request shape', () => {
  const send = async (extra: object = {}): Promise<Record<string, unknown>> => {
    const http = CannedHttp.of(providerOf('OpenAI').answer('ok'));
    await new OpenAIClient(http, () => SECRET).chat({ ...chat, ...extra });
    return http.firstBody;
  };

  it('asks for the model, a short low-temperature answer, with reasoning off', async () => {
    expect(await send()).toEqual({
      model: 'the-model',
      reasoning_effort: 'none',
      temperature: 0.2,
      max_completion_tokens: 1024,
      messages: [
        { role: 'system', content: 'be brief' },
        { role: 'user', content: 'summarise this' },
      ],
    });
  });

  it('takes the temperature and token limit it is given', async () => {
    const body = await send({ temperature: 0.7, maxTokens: 50 });
    expect(body.temperature).toBe(0.7);
    expect(body.max_completion_tokens).toBe(50);
  });

  it('sends no temperature when reasoning is on', async () => {
    const body = await send({ reasoningEffort: 'low', temperature: 0.7 });
    expect(body.reasoning_effort).toBe('low');
    expect(body).not.toHaveProperty('temperature');
  });
});

describe('Claude request shape', () => {
  const send = async (extra: object = {}): Promise<CannedHttp> => {
    const http = CannedHttp.of(providerOf('Claude').answer('ok'));
    await new ClaudeClient(http, () => SECRET).chat({ ...chat, ...extra });
    return http;
  };

  it('asks for the model with the system prompt and one user message', async () => {
    const http = await send();
    expect(http.firstBody).toEqual({
      model: 'the-model',
      max_tokens: 4096,
      fallbacks: 'default',
      system: 'be brief',
      messages: [{ role: 'user', content: 'summarise this' }],
    });
    expect(http.first.headers).toEqual({
      'x-api-key': SECRET,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
      'content-type': 'application/json',
    });
  });

  it('adds the effort and token limit only when given', async () => {
    const body = (await send({ effort: 'high', maxTokens: 99 })).firstBody;
    expect(body.output_config).toEqual({ effort: 'high' });
    expect(body.max_tokens).toBe(99);
  });

  it.each([
    ['refusal', 'refused', 'Claude: refused'],
    ['max_tokens', 'truncated', 'Claude: reply cut off at max_tokens'],
  ])('fails a %s stop as %s', async (stop, reason, message) => {
    const http = CannedHttp.of({ stop_reason: stop, content: [{ type: 'text', text: 'partial' }] });
    const error = failureOf(await new ClaudeClient(http, () => SECRET).chat(chat));
    expect(error.code).toBe('SUMMARIZATION_FAILED');
    expect(error.reason).toBe(reason);
    expect(error.message).toBe(message);
    expect(error.attempts).toEqual([]);
  });

  it('joins the text blocks and skips the others, even when they carry text', async () => {
    const http = CannedHttp.of({
      content: [
        { type: 'text', text: 'one ' },
        { type: 'tool_use', text: 'ignored' },
        { type: 'text', text: 'two' },
        { type: 'text' },
      ],
    });
    const reply = valueOf(await new ClaudeClient(http, () => SECRET).chat(chat));
    expect(reply.content).toBe('one two');
  });
});

describe('Gemini request shape', () => {
  const send = async (extra: object = {}): Promise<CannedHttp> => {
    const http = CannedHttp.of(providerOf('Gemini').answer('ok'));
    await new GeminiClient(http, () => SECRET).chat({ ...chat, ...extra });
    return http;
  };

  it('asks with a system instruction, one user turn and the default limits', async () => {
    const http = await send();
    expect(http.firstBody).toEqual({
      systemInstruction: { parts: [{ text: 'be brief' }] },
      contents: [{ role: 'user', parts: [{ text: 'summarise this' }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
    });
    expect(http.first.headers).toEqual({
      'content-type': 'application/json',
      'x-goog-api-key': SECRET,
    });
  });

  it('takes the temperature and token limit it is given', async () => {
    const body = (await send({ temperature: 0.9, maxTokens: 10 })).firstBody;
    expect(body.generationConfig).toEqual({ temperature: 0.9, maxOutputTokens: 10 });
  });

  it('joins the parts of every candidate', async () => {
    const http = CannedHttp.of({
      candidates: [
        { content: { parts: [{ text: 'a' }, {}, { text: 'b' }] } },
        { content: { parts: [{ text: 'c' }] } },
      ],
    });
    const reply = valueOf(await new GeminiClient(http, () => SECRET).chat(chat));
    expect(reply.content).toBe('abc');
  });
});
