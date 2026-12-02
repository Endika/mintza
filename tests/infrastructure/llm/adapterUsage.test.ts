import { describe, expect, it } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import type { SummarizationRequest } from '../../../src/domain/summary/ports/SummarizationPort';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';
import { GeminiClient } from '../../../src/infrastructure/llm/GeminiClient';
import { GeminiSummarizationAdapter } from '../../../src/infrastructure/llm/GeminiSummarizationAdapter';
import { LLMMindMapAdapter } from '../../../src/infrastructure/llm/LLMMindMapAdapter';
import { OpenAIClient } from '../../../src/infrastructure/llm/OpenAIClient';
import { OpenAISummarizationAdapter } from '../../../src/infrastructure/llm/OpenAISummarizationAdapter';
import { CannedHttp } from '../../fakes/CannedHttp';

const key = (): string => 'test-key';
const request = (): SummarizationRequest => ({
  kind: 'decisions',
  transcript: TranscriptText.of('We agreed to ship on Monday.'),
  template: Template.work(),
  language: Language.of('en'),
});
const openAiBody = (content: string): object => ({
  choices: [{ message: { content } }],
  usage: { prompt_tokens: 1200, completion_tokens: 340 },
});

const sentBody = (http: CannedHttp): Record<string, unknown> =>
  JSON.parse(http.sent[0]?.body as string) as Record<string, unknown>;

describe('OpenAI summaries on GPT-6 Luna', () => {
  it('summarises on gpt-6-luna with reasoning off and a completion-token limit', async () => {
    const http = CannedHttp.of(openAiBody('- ship'));
    await new OpenAISummarizationAdapter(new OpenAIClient(http, key)).summarize(request());
    const body = sentBody(http);
    expect(body.model).toBe('gpt-6-luna');
    expect(body.reasoning_effort).toBe('none');
    expect(body.temperature).toBe(0.2);
    expect(body.max_completion_tokens).toBe(1024);
    expect(body).not.toHaveProperty('max_tokens');
  });

  it('lets premium reason, without a temperature and with room for the reasoning', async () => {
    const http = CannedHttp.of(openAiBody('- ship'));
    await new OpenAISummarizationAdapter(new OpenAIClient(http, key), {
      reasoningEffort: 'low',
    }).summarize(request());
    const body = sentBody(http);
    expect(body.reasoning_effort).toBe('low');
    expect(body).not.toHaveProperty('temperature');
    expect(body.max_completion_tokens).toBe(4096);
  });
});

describe('LLM adapters record the model that ran', () => {
  it('summarises with a Gemini model that is still served when none is given', async () => {
    const http = CannedHttp.of({
      candidates: [{ content: { parts: [{ text: '- ship' }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    });
    const result = await new GeminiSummarizationAdapter(new GeminiClient(http, key)).summarize(
      request(),
    );
    if (!result.ok) throw new Error('expected a summary');
    expect(result.value.model).toBe('gemini-3.1-flash-lite');
    expect(http.sent[0]?.url).toContain('/models/gemini-3.1-flash-lite:generateContent');
  });

  it("keeps the mind map call's model and tokens", async () => {
    const json = JSON.stringify({ label: 'Plan', children: [{ label: 'Ship', children: [] }] });
    const adapter = new LLMMindMapAdapter(
      new OpenAIClient(CannedHttp.of(openAiBody(json)), key),
      'gpt-4o',
    );
    const result = await adapter.generate(request());
    if (!result.ok) throw new Error('expected a mind map');
    expect(result.value.root.label).toBe('Plan');
    expect(result.value.usage?.model).toBe('gpt-4o');
    expect(result.value.usage?.tokensIn.value).toBe(1200);
    expect(result.value.usage?.tokensOut.value).toBe(340);
  });
});
