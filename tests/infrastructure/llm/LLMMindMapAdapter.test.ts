import { describe, expect, it } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import type { MindMapRequest } from '../../../src/domain/mindmap/ports/MindMapPort';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';
import type { OpenAIClient } from '../../../src/infrastructure/llm/OpenAIClient';
import { LLMMindMapAdapter } from '../../../src/infrastructure/llm/LLMMindMapAdapter';
import { AppError } from '../../../src/shared/errors/AppError';
import { FakeChatClient } from '../../fakes/FakeChatClient';

const request = (): MindMapRequest => ({
  transcript: TranscriptText.of('We agreed to ship on Monday.'),
  template: Template.work(),
  language: Language.of('en'),
});

const adapterOver = (chat: FakeChatClient): LLMMindMapAdapter =>
  new LLMMindMapAdapter(chat as unknown as OpenAIClient, 'the-model');

describe('LLMMindMapAdapter', () => {
  it('asks for the model with the built prompt and room for the map', async () => {
    const chat = new FakeChatClient({
      content: '{"label":"Plan"}',
      promptTokens: 1,
      completionTokens: 1,
    });
    await adapterOver(chat).generate(request());
    expect(chat.requests).toHaveLength(1);
    expect(chat.requests[0]).toMatchObject({
      model: 'the-model',
      maxTokens: 1500,
      user: expect.stringContaining('We agreed to ship on Monday.') as string,
    });
  });

  it('passes a failed call through untouched', async () => {
    const failure = new AppError('NETWORK_ERROR', 'down', undefined, [], 'network');
    const result = await adapterOver(new FakeChatClient(failure)).generate(request());
    if (result.ok) throw new Error('expected a failure');
    expect(result.error).toBe(failure);
  });

  it('names a reply that is not a mind map and keeps the cause', async () => {
    const chat = new FakeChatClient({ content: 'not json', promptTokens: 1, completionTokens: 1 });
    const result = await adapterOver(chat).generate(request());
    if (result.ok) throw new Error('expected a failure');
    expect(result.error.code).toBe('SUMMARIZATION_FAILED');
    expect(result.error.reason).toBe('bad_response');
    expect(result.error.message).toBe('Invalid mind map JSON');
    expect(result.error.cause).toBeInstanceOf(Error);
  });
});
