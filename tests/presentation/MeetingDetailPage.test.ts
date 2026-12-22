// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { DeleteMeetingUseCase } from '../../src/application/use-cases/DeleteMeetingUseCase';
import { GetMeetingUseCase } from '../../src/application/use-cases/GetMeetingUseCase';
import { ListTemplatesUseCase } from '../../src/application/use-cases/ListTemplatesUseCase';
import { RegenerateSummariesUseCase } from '../../src/application/use-cases/RegenerateSummariesUseCase';
import { TemplateRegistry } from '../../src/domain/meeting/services/TemplateRegistry';
import { Template, type TemplateDefinition } from '../../src/domain/meeting/value-objects/Template';
import { MeetingId } from '../../src/domain/meeting/value-objects/MeetingId';
import { MindMap } from '../../src/domain/mindmap/entities/MindMap';
import { MindMapNode } from '../../src/domain/mindmap/value-objects/MindMapNode';
import { Summary } from '../../src/domain/summary/entities/Summary';
import { TemperatureScore } from '../../src/domain/temperature/value-objects/TemperatureScore';
import { TokenCount } from '../../src/domain/tokens/value-objects/TokenCount';
import { LocalStorageTemplateRepository } from '../../src/infrastructure/persistence/LocalStorageTemplateRepository';
import { Translator } from '../../src/presentation/i18n/Translator';
import { MeetingDetailPage } from '../../src/presentation/pages/MeetingDetailPage';
import { FakeSummarizationPort } from '../fakes/FakeSummarizationPort';
import { InMemoryMeetingRepository } from '../fakes/InMemoryMeetingRepository';
import { buildImporters } from './importFixtures';
import { serializeMeeting } from '../../src/domain/meeting/services/MeetingTransfer';
import { expectCollapsibleResult } from './disclosureAssertions';
import { finishedMeeting, settle } from './meetingFixtures';

const renderDetail = async (
  repo: InMemoryMeetingRepository,
  id: string,
  seed: TemplateDefinition[] = [],
): Promise<HTMLElement> => (await renderDetailPage(repo, id, seed)).root;

const renderDetailPage = async (
  repo: InMemoryMeetingRepository,
  id: string,
  seed: TemplateDefinition[] = [],
): Promise<{ page: MeetingDetailPage; root: HTMLElement }> => {
  window.localStorage.clear();
  for (const def of seed) await new LocalStorageTemplateRepository(window.localStorage).save(def);
  window.location.hash = `#/meeting?id=${id}`;
  const page = new MeetingDetailPage({
    getMeeting: new GetMeetingUseCase(repo),
    deleteMeeting: new DeleteMeetingUseCase(repo),
    listTemplates: new ListTemplatesUseCase(
      new TemplateRegistry(new LocalStorageTemplateRepository(window.localStorage)),
    ),
    regenerateSummaries: new RegenerateSummariesUseCase(
      new FakeSummarizationPort({ kind: 'success', content: 'x' }),
      repo,
    ),
    translator: new Translator('en'),
  });
  const root = document.createElement('div');
  document.body.appendChild(root);
  await page.render(root);
  return { page, root };
};

afterEach(() => {
  document.body.innerHTML = '';
  window.location.hash = '';
});

describe('MeetingDetailPage', () => {
  it('shows an imported badge only on imported meetings', async () => {
    const repo = new InMemoryMeetingRepository();
    const plain = finishedMeeting({ title: 'Plain', seconds: 60 });
    await repo.save(plain);
    const { importMeeting } = buildImporters(repo);
    const preview = await importMeeting.inspect(
      serializeMeeting(finishedMeeting({ title: 'Brought', seconds: 60 })),
    );
    if (!preview.ok) throw preview.error;
    const done = await importMeeting.execute({
      parsed: preview.value.parsed,
      choice: { kind: 'as-is' },
      titleSuffix: 'imported',
      copySuffix: 'imported',
    });
    if (!done.ok) throw done.error;

    const plainPage = await renderDetail(repo, plain.id.value);
    expect(plainPage.textContent).not.toContain('Imported');
    document.body.innerHTML = '';
    const importedPage = await renderDetail(repo, done.value.meetingId.value);
    expect(importedPage.textContent).toContain('Imported');
  });

  it("leads with the template's main result and folds the rest away", async () => {
    const repo = new InMemoryMeetingRepository();
    const meeting = finishedMeeting({
      title: 'Roadmap sync',
      seconds: 1834,
      summaries: {
        bullet_points: '- shipped the beta',
        decisions: '# Agreed\n- launch on Monday',
        action_items: '- Ana books the room',
      },
    });
    await repo.save(meeting);
    const root = await renderDetail(repo, meeting.id.value);

    expect(root.querySelectorAll('h1')).toHaveLength(1);
    expect(root.querySelector('h1')?.textContent).toBe('Roadmap sync');
    const primary = root.querySelector('#primary-summary')!;
    expect(primary.getAttribute('data-kind')).toBe('decisions');
    expect(primary.querySelector('h2')?.textContent).toBe('Decisions');
    expect(primary.querySelector('h3')?.textContent).toBe('Agreed');
    const folded = [...root.querySelectorAll('div[data-kind]')].map((d) =>
      d.getAttribute('data-kind'),
    );
    expect(folded).toEqual(['action_items', 'bullet_points']);
    expect(primary.compareDocumentPosition(root.querySelector('div[data-kind]')!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(root.querySelector('#btn-delete')).not.toBeNull();
    expect(root.querySelector('label[for="regen-template"]')?.textContent).toBe('Regenerate with');
  });

  it('folds each other result under a heading whose button shows and hides it', async () => {
    const repo = new InMemoryMeetingRepository();
    const meeting = finishedMeeting({
      title: 'Roadmap sync',
      seconds: 600,
      summaries: { decisions: '- launch', action_items: '- Ana books the room' },
    });
    await repo.save(meeting);
    const root = await renderDetail(repo, meeting.id.value);

    expect(root.querySelector('#detail-body details, #detail-body summary')).toBeNull();
    const toggle = root.querySelector<HTMLButtonElement>('div[data-kind="action_items"] button')!;
    expectCollapsibleResult(root, toggle, 'Action items', 'Ana books the room', {
      region: true,
    });

    root.querySelector<HTMLButtonElement>('#btn-regen')!.click();
    await settle();
    expectCollapsibleResult(
      root,
      root.querySelector<HTMLButtonElement>('div[data-kind="action_items"] button')!,
      'Action items',
      'x',
      { region: true },
    );
  });

  it('breaks the cost down by provider for people paying with their own keys', async () => {
    const repo = new InMemoryMeetingRepository();
    const meeting = finishedMeeting({
      title: 'Budget review',
      seconds: 600,
      transcript: 'We kept the budget flat.',
      summaries: { decisions: '- keep it flat' },
    });
    await repo.save(meeting);
    const root = await renderDetail(repo, meeting.id.value);

    const rows = [...root.querySelectorAll('#detail-cost dt')].map((dt) => dt.textContent);
    expect(rows).toEqual(['Whisper', 'GPT · Decisions', 'Total']);
    expect(root.querySelector('#detail-cost')?.textContent).toContain('$0.060');
    expect(root.querySelector('header')?.textContent).toContain('English');
  });

  it('prices a premium summary at its own model and counts the mind map', async () => {
    const repo = new InMemoryMeetingRepository();
    const meeting = finishedMeeting({ title: 'Premium', seconds: 60 });
    meeting.setSummary(
      new Summary({
        kind: 'decisions',
        content: '- ship',
        tokensIn: TokenCount.of(1_000_000),
        tokensOut: TokenCount.zero(),
        provider: 'openai',
        model: 'gpt-4o',
        generatedAt: new Date('2026-09-30T10:01:00Z'),
      }),
    );
    meeting.setMindMap(
      new MindMap(new MindMapNode('root', []), {
        model: 'gpt-4o-mini',
        tokensIn: TokenCount.of(1_000_000),
        tokensOut: TokenCount.zero(),
      }),
    );
    await repo.save(meeting);
    const root = await renderDetail(repo, meeting.id.value);

    const rows = [...root.querySelectorAll('#detail-cost div')].map((row) => [
      row.querySelector('dt')?.textContent,
      row.querySelector('dd')?.textContent,
    ]);
    expect(rows).toEqual([
      ['GPT-4o · Decisions', '$2.500'],
      ['Mind map · GPT-4o mini', '$0.150'],
      ['Total', '$2.650'],
    ]);
  });

  it('shows the sentiment as the gauge, not as a text result', async () => {
    const repo = new InMemoryMeetingRepository();
    const meeting = finishedMeeting({
      title: 'Retro',
      seconds: 600,
      summaries: { decisions: '- keep the format', sentiment: 'Score: 72' },
    });
    meeting.setTemperature(TemperatureScore.of(72));
    await repo.save(meeting);
    const root = await renderDetail(repo, meeting.id.value);

    expect(root.querySelector('[data-kind="sentiment"]')).toBeNull();
    const gauge = root.querySelector('[role="progressbar"]')!;
    expect(gauge.getAttribute('aria-label')).toBe('Overall tone');
    expect(gauge.getAttribute('aria-valuetext')).toBe('Positive');
  });

  it('explains a missing meeting and offers no Delete', async () => {
    const root = await renderDetail(new InMemoryMeetingRepository(), MeetingId.generate().value);

    expect(root.querySelector('h1')?.textContent).toBe(
      "This meeting doesn't exist or was deleted.",
    );
    expect(root.querySelector('a[href="#/history"]')?.textContent).toContain('Back to History');
    expect(root.querySelector('#btn-delete')).toBeNull();
    expect(root.textContent).not.toContain('Delete');
  });

  it('announces the regenerate result from the live region that was already there', async () => {
    const repo = new InMemoryMeetingRepository();
    const meeting = finishedMeeting({
      title: 'Retro',
      seconds: 600,
      transcript: 'We kept the budget flat.',
      summaries: { decisions: '- keep it flat' },
    });
    await repo.save(meeting);
    const root = await renderDetail(repo, meeting.id.value);
    const region = root.querySelector<HTMLElement>('#regen-status')!;
    expect(region.getAttribute('role')).toBe('status');
    expect(region.hidden).toBe(false);
    expect(region.className).not.toMatch(/(^|\s|:)hidden(\s|$)/);

    root.querySelector<HTMLButtonElement>('#btn-regen')!.click();
    expect(root.querySelector('#regen-status')).toBe(region);
    expect(region.textContent).toBe('Regenerating summaries…');
    await settle();

    expect(root.querySelector('#regen-status')).toBe(region);
    expect(region?.isConnected).toBe(true);
    expect(root.querySelector('#detail-body')!.contains(region)).toBe(false);
    expect(region?.textContent).toMatch(/\d+ ready · \d+ failed/);
  });

  it('stops closing the export menu on outside clicks once the page is gone', async () => {
    const repo = new InMemoryMeetingRepository();
    const meeting = finishedMeeting({ title: 'Retro', seconds: 600, transcript: 'hello' });
    await repo.save(meeting);
    const { page, root } = await renderDetailPage(repo, meeting.id.value);
    const menu = root.querySelector<HTMLDetailsElement>('details:has([data-export])')!;

    menu.open = true;
    document.body.click();
    expect(menu.open).toBe(false);

    page.dispose();
    menu.open = true;
    document.body.click();
    expect(menu.open).toBe(true);
  });

  it('renders a hostile template name as text in the meta line and the regenerate select', async () => {
    const hostile: TemplateDefinition = {
      id: 'retro-1',
      name: 'Retro"><img src=x onerror=alert(1)>',
      builtIn: false,
      systemRole: 'a retro',
      mindMapStructure: 'Team',
      summaryKinds: ['decisions'],
      featuredOrder: ['decisions'],
      kindLabels: {},
      promptOverrides: {},
    };
    const repo = new InMemoryMeetingRepository();
    const meeting = finishedMeeting({
      title: 'Retro',
      seconds: 60,
      template: Template.fromDefinition(hostile),
      summaries: { decisions: '- ship' },
    });
    await repo.save(meeting);
    const root = await renderDetail(repo, meeting.id.value, [hostile]);

    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('.meta-line')!.textContent).toContain(hostile.name);
    const option = root.querySelector<HTMLOptionElement>('#regen-template option[value="retro-1"]');
    expect(option?.textContent).toBe(hostile.name);
  });
});
