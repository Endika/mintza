import { beforeEach, describe, expect, it } from 'vitest';
import { RegenerateSummariesUseCase } from '../../src/application/use-cases/RegenerateSummariesUseCase';
import { Language } from '../../src/domain/language/value-objects/Language';
import { Meeting } from '../../src/domain/meeting/entities/Meeting';
import { Template } from '../../src/domain/meeting/value-objects/Template';
import { AppError } from '../../src/shared/errors/AppError';
import { FakeSummarizationPort } from '../fakes/FakeSummarizationPort';
import { InMemoryMeetingRepository } from '../fakes/InMemoryMeetingRepository';

describe('RegenerateSummariesUseCase', () => {
  let repo: InMemoryMeetingRepository;
  let useCase: RegenerateSummariesUseCase;
  const template = Template.work();
  const meeting = (): Meeting => Meeting.start({ template, language: Language.of('en') });

  beforeEach(() => {
    repo = new InMemoryMeetingRepository();
    useCase = new RegenerateSummariesUseCase(
      new FakeSummarizationPort({ kind: 'success', content: 'ok' }),
      repo,
    );
  });

  it('summarizes every kind of the template and saves the meeting', async () => {
    const m = meeting();
    const output = await useCase.execute({ meeting: m, template });
    expect(output.successCount).toBe(template.summaryKinds.length);
    expect(output.failureCount).toBe(0);
    expect(repo.saves).toEqual([m]);
  });

  it('counts a failed save as one more failure and keeps the summaries it made', async () => {
    repo.failNextSave(new AppError('STORAGE_FAILED', 'quota'));
    const m = meeting();
    const output = await useCase.execute({ meeting: m, template });
    expect(output.successCount).toBe(template.summaryKinds.length);
    expect(output.failureCount).toBe(1);
    expect(output.attempts).toHaveLength(template.summaryKinds.length);
    expect(m.summaries.size).toBe(template.summaryKinds.length);
  });
});
