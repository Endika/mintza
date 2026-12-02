import { beforeEach, describe, expect, it } from 'vitest';
import { DeleteTemplateUseCase } from '../../src/application/use-cases/DeleteTemplateUseCase';
import { Language } from '../../src/domain/language/value-objects/Language';
import { Meeting } from '../../src/domain/meeting/entities/Meeting';
import { TemplateRegistry } from '../../src/domain/meeting/services/TemplateRegistry';
import type { TemplateDefinition } from '../../src/domain/meeting/value-objects/Template';
import { Template } from '../../src/domain/meeting/value-objects/Template';
import { LocalStorageTemplateRepository } from '../../src/infrastructure/persistence/LocalStorageTemplateRepository';
import { AppError } from '../../src/shared/errors/AppError';
import { memoryStorage } from '../fakes/memoryStorage';
import { InMemoryMeetingRepository } from '../fakes/InMemoryMeetingRepository';

const standup: TemplateDefinition = {
  id: 'standup',
  name: 'Standup',
  builtIn: false,
  systemRole: 'a daily standup',
  mindMapStructure: 'Team',
  summaryKinds: ['one_liner'],
  featuredOrder: ['one_liner'],
  kindLabels: {},
  promptOverrides: {},
};

describe('DeleteTemplateUseCase', () => {
  let registry: TemplateRegistry;
  let meetings: InMemoryMeetingRepository;
  let useCase: DeleteTemplateUseCase;

  beforeEach(async () => {
    registry = new TemplateRegistry(new LocalStorageTemplateRepository(memoryStorage()));
    await registry.save(standup);
    meetings = new InMemoryMeetingRepository();
    useCase = new DeleteTemplateUseCase(registry, meetings);
  });

  const meetingWith = (template: Template): Meeting =>
    Meeting.start({ template, language: Language.of('en') });

  it('deletes a template no meeting uses, whatever other meetings use', async () => {
    await meetings.save(meetingWith(Template.work()));
    expect((await useCase.execute({ id: 'standup' })).ok).toBe(true);
    const found = await registry.findById('standup');
    expect(found.ok && found.value).toBeNull();
  });

  it('keeps a template that meetings still use and says how many', async () => {
    await meetings.save(meetingWith(Template.fromDefinition(standup)));
    await meetings.save(meetingWith(Template.fromDefinition(standup)));
    await meetings.save(meetingWith(Template.work()));
    const result = await useCase.execute({ id: 'standup' });
    expect(result.ok ? 'ok' : result.error.message).toContain('used by 2 meeting(s)');
    const found = await registry.findById('standup');
    expect(found.ok && found.value?.id).toBe('standup');
  });

  it('passes on a failure to list the meetings and deletes nothing', async () => {
    const failure = new AppError('STORAGE_FAILED', 'quota');
    meetings.list = () => Promise.resolve({ ok: false, error: failure });
    const result = await useCase.execute({ id: 'standup' });
    expect(result.ok ? 'ok' : result.error).toBe(failure);
    const found = await registry.findById('standup');
    expect(found.ok && found.value?.id).toBe('standup');
  });
});
