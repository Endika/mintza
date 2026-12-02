import { describe, expect, it } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import type {
  SummarizationPort,
  SummarizationRequest,
} from '../../../src/domain/summary/ports/SummarizationPort';
import { SummaryPromptBuilder } from '../../../src/domain/summary/services/SummaryPromptBuilder';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';
import type { ClaudeClient } from '../../../src/infrastructure/llm/ClaudeClient';
import { ClaudeSummarizationAdapter } from '../../../src/infrastructure/llm/ClaudeSummarizationAdapter';
import type { GeminiClient } from '../../../src/infrastructure/llm/GeminiClient';
import { GeminiSummarizationAdapter } from '../../../src/infrastructure/llm/GeminiSummarizationAdapter';
import type { OpenAIClient } from '../../../src/infrastructure/llm/OpenAIClient';
import { OpenAISummarizationAdapter } from '../../../src/infrastructure/llm/OpenAISummarizationAdapter';
import { AppError } from '../../../src/shared/errors/AppError';
import { FakeChatClient } from '../../fakes/FakeChatClient';

const request = (): SummarizationRequest => ({
  kind: 'decisions',
  transcript: TranscriptText.of('We agreed to ship on Monday.'),
  template: Template.work(),
  language: Language.of('en'),
});

const reply = { content: '  - ship on Monday \n', promptTokens: 120, completionTokens: 34 };

const adapters: ReadonlyArray<
  readonly [string, string, (chat: FakeChatClient, model: string) => SummarizationPort]
> = [
  [
    'OpenAI',
    'openai',
    (chat, model) => new OpenAISummarizationAdapter(chat as unknown as OpenAIClient, { model }),
  ],
  [
    'Claude',
    'anthropic',
    (chat, model) => new ClaudeSummarizationAdapter(chat as unknown as ClaudeClient, { model }),
  ],
  [
    'Gemini',
    'gemini',
    (chat, model) => new GeminiSummarizationAdapter(chat as unknown as GeminiClient, { model }),
  ],
];

describe.each(adapters)('%s summarization adapter', (_name, provider, make) => {
  it('turns the reply into a trimmed summary stamped with provider, model and tokens', async () => {
    const result = await make(new FakeChatClient(reply), 'the-model').summarize(request());
    if (!result.ok) throw new Error('expected a summary');
    expect(result.value.kind).toBe('decisions');
    expect(result.value.content).toBe('- ship on Monday');
    expect(result.value.provider).toBe(provider);
    expect(result.value.model).toBe('the-model');
    expect(result.value.tokensIn.value).toBe(120);
    expect(result.value.tokensOut.value).toBe(34);
  });

  it('asks its client for the model with the built prompt', async () => {
    const chat = new FakeChatClient(reply);
    await make(chat, 'the-model').summarize(request());
    const prompt = new SummaryPromptBuilder().build(request());
    expect(chat.requests).toHaveLength(1);
    expect(chat.requests[0]).toMatchObject({
      model: 'the-model',
      system: prompt.system,
      user: prompt.user,
    });
  });

  it('passes a failed call through untouched', async () => {
    const failure = new AppError('NETWORK_ERROR', 'down', undefined, [], 'network');
    const result = await make(new FakeChatClient(failure), 'm').summarize(request());
    if (result.ok) throw new Error('expected a failure');
    expect(result.error).toBe(failure);
  });
});
