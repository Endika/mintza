import { describe, expect, it } from 'vitest';
import {
  LLM_LABEL,
  modelLabel,
  transcriptionLabel,
} from '../../src/presentation/components/providerLabels';

describe('providerLabels', () => {
  it.each([
    ['whisper', 'Whisper'],
    ['gpt-transcribe', 'GPT Transcribe'],
    ['google', 'Google Speech'],
    ['azure', 'Azure Speech'],
    ['webspeech', 'Web Speech'],
  ])('names the transcription provider %s', (id, label) => {
    expect(transcriptionLabel(id)).toBe(label);
  });

  it.each([
    ['openai', 'GPT'],
    ['anthropic', 'Claude'],
    ['gemini', 'Gemini'],
  ] as const)('names the language model provider %s', (id, label) => {
    expect(LLM_LABEL[id]).toBe(label);
  });

  it.each([
    ['gpt-6-luna', 'GPT-6 Luna'],
    ['gpt-4o-mini', 'GPT-4o mini'],
    ['gpt-4o', 'GPT-4o'],
    ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
    ['claude-sonnet-4-5', 'Claude Sonnet 4.5'],
    ['gemini-3.1-flash-lite', 'Gemini 3.1 Flash Lite'],
    ['gemini-2.0-flash', 'Gemini 2.0 Flash'],
  ])('names the model %s', (id, label) => {
    expect(modelLabel(id)).toBe(label);
  });

  it.each(['some-future-model', 'constructor', 'toString', '__proto__', ''])(
    'shows an id it does not know as it is: %j',
    (id) => {
      expect(modelLabel(id)).toBe(id);
      expect(transcriptionLabel(id)).toBe(id);
    },
  );
});
