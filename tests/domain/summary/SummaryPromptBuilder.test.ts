import { describe, expect, it } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import { SummaryPromptBuilder } from '../../../src/domain/summary/services/SummaryPromptBuilder';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';

describe('SummaryPromptBuilder', () => {
  const builder = new SummaryPromptBuilder();
  const transcript = TranscriptText.of('Sample transcript content.');

  it.each([
    ['es', 'Spanish'],
    ['en', 'English'],
    ['eu', 'Basque (Euskara)'],
  ] as const)('asks the LLM to reply in %s', (code, name) => {
    const prompt = builder.build({
      kind: 'bullet_points',
      template: Template.work(),
      language: Language.of(code),
      transcript,
    });
    expect(prompt.system).toContain(`Reply strictly in ${name}.`);
  });

  it('embeds the template name into the system prompt', () => {
    const prompt = builder.build({
      kind: 'one_liner',
      template: Template.interview(),
      language: Language.of('en'),
      transcript,
    });
    expect(prompt.system).toMatch(/job interview/);
  });

  it('swaps the default instruction for the template override', () => {
    const template = Template.fromDefinition({
      ...Template.generic().toDefinition(),
      id: 'custom',
      builtIn: false,
      promptOverrides: { decisions: 'List only the blockers.' },
    });
    const prompt = builder.build({
      kind: 'decisions',
      template,
      language: Language.of('en'),
      transcript,
    });
    expect(prompt.user.endsWith('Task: List only the blockers.')).toBe(true);
  });
});
