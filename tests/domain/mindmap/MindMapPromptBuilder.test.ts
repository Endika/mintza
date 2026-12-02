import { describe, expect, it } from 'vitest';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import { MindMapPromptBuilder } from '../../../src/domain/mindmap/services/MindMapPromptBuilder';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';

describe('MindMapPromptBuilder', () => {
  const builder = new MindMapPromptBuilder();
  const transcript = TranscriptText.of('sample content');

  it.each([
    ['es', 'Spanish'],
    ['en', 'English'],
    ['eu', 'Basque (Euskara)'],
  ] as const)('asks for labels in the language %s', (code, name) => {
    const prompt = builder.build({
      template: Template.work(),
      language: Language.of(code),
      transcript,
    });
    expect(prompt.system.split('. ')).toHaveLength(3);
    expect(prompt.system.endsWith(`Node labels must be in ${name}.`)).toBe(true);
  });

  it('mentions the suggested structure for the template', () => {
    const prompt = builder.build({
      template: Template.interview(),
      language: Language.of('en'),
      transcript,
    });
    expect(prompt.user).toMatch(/Candidate/);
  });

  it('embeds the transcript in the user message', () => {
    const prompt = builder.build({
      template: Template.generic(),
      language: Language.of('en'),
      transcript,
    });
    expect(prompt.user).toContain('sample content');
  });

  it('lays the user message out as instructions, a parseable schema and the fenced transcript', () => {
    const prompt = builder.build({
      template: Template.generic(),
      language: Language.of('en'),
      transcript,
    });
    const [instructions, schema, body, ...rest] = prompt.user.split('\n\n');
    expect(rest).toEqual([]);
    expect(instructions?.split('\n')).toHaveLength(3);
    expect(
      instructions?.startsWith(`Suggested structure: ${Template.generic().mindMapStructure}.`),
    ).toBe(true);
    expect(schema?.startsWith('Schema:\n')).toBe(true);
    expect(JSON.parse(schema?.slice('Schema:\n'.length) ?? '')).toEqual({
      label: 'root label',
      children: [{ label: 'branch', children: [{ label: 'leaf', children: [] }] }],
    });
    expect(body).toBe('Transcript:\n"""\nsample content\n"""');
  });
});
