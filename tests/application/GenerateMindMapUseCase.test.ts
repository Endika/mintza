import { describe, expect, it } from 'vitest';
import { GenerateMindMapUseCase } from '../../src/application/use-cases/GenerateMindMapUseCase';
import { Language } from '../../src/domain/language/value-objects/Language';
import { Meeting } from '../../src/domain/meeting/entities/Meeting';
import { Template } from '../../src/domain/meeting/value-objects/Template';
import { FakeMindMapPort } from '../fakes/FakeMindMapPort';

const meeting = (): Meeting =>
  Meeting.start({ template: Template.work(), language: Language.of('eu') });

describe('GenerateMindMapUseCase', () => {
  it('asks the port with the meeting and stores the mind map it returns', async () => {
    const port = new FakeMindMapPort({ kind: 'success', rootLabel: 'topic' });
    const m = meeting();
    const result = await new GenerateMindMapUseCase(port).execute({ meeting: m });
    expect(port.calls).toEqual([
      { transcript: m.fullText(), template: m.template, language: m.language },
    ]);
    expect(result.ok && result.value).toBe(m.mindMap);
    expect(m.mindMap?.root.label).toBe('topic');
  });

  it('returns the failure and keeps the mind map the meeting already had', async () => {
    const m = meeting();
    await new GenerateMindMapUseCase(
      new FakeMindMapPort({ kind: 'success', rootLabel: 'topic' }),
    ).execute({ meeting: m });
    const port = new FakeMindMapPort({
      kind: 'failure',
      code: 'SUMMARIZATION_FAILED',
      message: 'boom',
    });
    const result = await new GenerateMindMapUseCase(port).execute({ meeting: m });
    expect(result.ok ? 'ok' : result.error.message).toBe('boom');
    expect(m.mindMap?.root.label).toBe('topic');
  });
});
