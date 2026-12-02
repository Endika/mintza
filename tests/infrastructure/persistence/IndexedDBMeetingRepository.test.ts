import { beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { Language } from '../../../src/domain/language/value-objects/Language';
import { Meeting } from '../../../src/domain/meeting/entities/Meeting';
import { TemplateRegistry } from '../../../src/domain/meeting/services/TemplateRegistry';
import { MeetingId } from '../../../src/domain/meeting/value-objects/MeetingId';
import { Template } from '../../../src/domain/meeting/value-objects/Template';
import { MindMap } from '../../../src/domain/mindmap/entities/MindMap';
import { MindMapNode } from '../../../src/domain/mindmap/value-objects/MindMapNode';
import { Summary } from '../../../src/domain/summary/entities/Summary';
import { TemperatureScore } from '../../../src/domain/temperature/value-objects/TemperatureScore';
import { meetingCost } from '../../../src/domain/tokens/services/MeetingCost';
import { Money } from '../../../src/domain/tokens/value-objects/Money';
import { TokenCount } from '../../../src/domain/tokens/value-objects/TokenCount';
import { TranscriptSegment } from '../../../src/domain/transcription/entities/TranscriptSegment';
import { TranscriptText } from '../../../src/domain/transcription/value-objects/TranscriptText';
import { IndexedDBMeetingRepository } from '../../../src/infrastructure/persistence/IndexedDBMeetingRepository';

/** A browser that refuses IndexedDB outright, as some private modes do. */
class RefusingIDBFactory implements IDBFactory {
  open(): IDBOpenDBRequest {
    throw new DOMException('IndexedDB is not available.', 'InvalidStateError');
  }
  deleteDatabase(): IDBOpenDBRequest {
    throw new DOMException('IndexedDB is not available.', 'InvalidStateError');
  }
  cmp(): number {
    return 0;
  }
  databases(): Promise<IDBDatabaseInfo[]> {
    return Promise.resolve([]);
  }
}

describe('IndexedDBMeetingRepository', () => {
  let repo: IndexedDBMeetingRepository;

  beforeEach(() => {
    repo = new IndexedDBMeetingRepository(new IDBFactory());
  });

  it('round-trips a meeting with summaries, temperature and mind map', async () => {
    const meeting = Meeting.start({
      template: Template.work(),
      language: Language.of('en'),
      now: new Date('2026-05-21T10:00:00Z'),
    });
    meeting.appendSegment(
      new TranscriptSegment({
        id: 's1',
        startMs: 0,
        endMs: 30_000,
        text: TranscriptText.of('hello team'),
        provider: 'whisper',
      }),
    );
    meeting.setSummary(
      new Summary({
        kind: 'bullet_points',
        content: '- one\n- two',
        tokensIn: TokenCount.of(10),
        tokensOut: TokenCount.of(5),
        provider: 'openai',
        generatedAt: new Date('2026-05-21T10:05:00Z'),
      }),
    );
    meeting.setTemperature(TemperatureScore.of(0.42));
    meeting.setMindMap(
      new MindMap(new MindMapNode('root', [new MindMapNode('a', []), new MindMapNode('b', [])])),
    );
    meeting.finish(new Date('2026-05-21T10:30:00Z'));

    const saved = await repo.save(meeting);
    expect(saved.ok).toBe(true);

    const loaded = await repo.findById(meeting.id);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok || !loaded.value) throw new Error('expected meeting');

    const restored = loaded.value;
    expect(restored.template.kind).toBe('work');
    expect(restored.summaries.size).toBe(1);
    expect(restored.temperature?.value).toBeCloseTo(0.42);
    expect(restored.mindMap?.root.label).toBe('root');
    expect(restored.mindMap?.root.children.map((c) => c.label)).toEqual(['a', 'b']);
  });

  it('keeps when a meeting was imported and flags it in the list', async () => {
    const importedAt = new Date('2026-06-01T08:00:00Z');
    const base = {
      template: Template.work(),
      language: Language.of('en'),
      startedAt: new Date('2026-05-21T10:00:00Z'),
      segments: [],
      summaries: new Map(),
      cost: Money.zero(),
      starred: false,
      tags: [],
      totalPausedMs: 0,
    };
    const imported = Meeting.restore({ ...base, id: MeetingId.generate(), title: 'a', importedAt });
    const local = Meeting.restore({ ...base, id: MeetingId.generate(), title: 'b' });
    await repo.save(imported);
    await repo.save(local);

    const loaded = await repo.findById(imported.id);
    expect(loaded.ok && loaded.value?.importedAt).toEqual(importedAt);
    const listed = await repo.list();
    const flags = listed.ok ? listed.value.map((m) => [m.title, m.imported]) : [];
    expect(flags.sort()).toEqual([
      ['a', true],
      ['b', false],
    ]);
  });

  it('round-trips a meeting saved with a custom template', async () => {
    const customDef = {
      id: 'standup',
      name: 'Daily Standup',
      builtIn: false,
      systemRole: 'a daily standup',
      mindMapStructure: 'Yesterday → Today → Blockers',
      summaryKinds: ['bullet_points', 'action_items'] as const,
      featuredOrder: ['action_items', 'bullet_points'] as const,
      kindLabels: {},
      promptOverrides: {},
    };
    const templates: (typeof customDef)[] = [customDef];
    const templateRepo = {
      load: () => Promise.resolve({ ok: true as const, value: templates }),
      save: () => Promise.resolve({ ok: true as const, value: undefined }),
      delete: () => Promise.resolve({ ok: true as const, value: undefined }),
    };
    const registry = new TemplateRegistry(templateRepo);
    repo = new IndexedDBMeetingRepository(new IDBFactory(), (id) => registry.resolveOrFallback(id));

    const meeting = Meeting.start({
      template: Template.fromDefinition(customDef),
      language: Language.of('en'),
      now: new Date('2026-05-21T12:00:00Z'),
    });

    const saved = await repo.save(meeting);
    expect(saved.ok).toBe(true);

    const loaded = await repo.findById(meeting.id);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
    expect(loaded.value.template.id).toBe('standup');
    expect(loaded.value.template.name).toBe('Daily Standup');
  });

  it('falls back to generic when the saved template no longer exists', async () => {
    const templateRepo = {
      load: () => Promise.resolve({ ok: true as const, value: [] }),
      save: () => Promise.resolve({ ok: true as const, value: undefined }),
      delete: () => Promise.resolve({ ok: true as const, value: undefined }),
    };
    const registry = new TemplateRegistry(templateRepo);
    repo = new IndexedDBMeetingRepository(new IDBFactory(), (id) => registry.resolveOrFallback(id));

    const orphanDef = {
      id: 'deleted-template',
      name: 'Gone',
      builtIn: false,
      systemRole: 'x',
      mindMapStructure: 'x',
      summaryKinds: ['bullet_points'] as const,
      featuredOrder: ['bullet_points'] as const,
      kindLabels: {},
      promptOverrides: {},
    };
    const meeting = Meeting.start({
      template: Template.fromDefinition(orphanDef),
      language: Language.of('en'),
      now: new Date('2026-05-21T13:00:00Z'),
    });

    await repo.save(meeting);
    const loaded = await repo.findById(meeting.id);
    if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
    expect(loaded.value.template.id).toBe('generic');
  });

  it('round-trips a meeting without a mind map', async () => {
    const meeting = Meeting.start({
      template: Template.generic(),
      language: Language.of('es'),
      now: new Date('2026-05-21T11:00:00Z'),
    });
    meeting.appendSegment(
      new TranscriptSegment({
        id: 's1',
        startMs: 0,
        endMs: 10_000,
        text: TranscriptText.of('hola'),
        provider: 'whisper',
      }),
    );

    const saved = await repo.save(meeting);
    expect(saved.ok).toBe(true);

    const loaded = await repo.findById(meeting.id);
    if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
    expect(loaded.value.mindMap).toBeUndefined();
  });

  it('keeps the model each call ran on', async () => {
    const meeting = Meeting.start({
      template: Template.work(),
      language: Language.of('en'),
      now: new Date('2026-05-21T14:00:00Z'),
    });
    meeting.setSummary(
      new Summary({
        kind: 'decisions',
        content: '- ship',
        tokensIn: TokenCount.of(100),
        tokensOut: TokenCount.of(20),
        provider: 'openai',
        model: 'gpt-4o',
        generatedAt: new Date('2026-05-21T14:05:00Z'),
      }),
    );
    meeting.setMindMap(
      new MindMap(new MindMapNode('root', []), {
        model: 'gpt-4o',
        tokensIn: TokenCount.of(900),
        tokensOut: TokenCount.of(300),
      }),
    );

    await repo.save(meeting);
    const loaded = await repo.findById(meeting.id);
    if (!loaded.ok || !loaded.value) throw new Error('expected meeting');

    expect(loaded.value.summaries.get('decisions')?.model).toBe('gpt-4o');
    const usage = loaded.value.mindMap?.usage;
    expect(usage?.model).toBe('gpt-4o');
    expect(usage?.tokensIn.value).toBe(900);
    expect(usage?.tokensOut.value).toBe(300);
  });

  it('loads a meeting stored before models were recorded', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDBMeetingRepository(factory);
    await repo.list();
    const record = {
      id: '0b5c2f1e-7a3d-4c8e-9f21-6d4b8a1c3e57',
      title: 'Old',
      template: 'work',
      language: 'en',
      startedAt: '2026-01-10T09:00:00.000Z',
      endedAt: '2026-01-10T09:30:00.000Z',
      segments: [],
      summaries: [
        {
          kind: 'decisions',
          content: '- ship',
          tokensIn: 10,
          tokensOut: 5,
          provider: 'openai',
          generatedAt: '2026-01-10T09:31:00.000Z',
        },
      ],
      mindMap: { label: 'root', children: [] },
      costMicroUsd: 0,
      starred: false,
      tags: [],
    };
    await new Promise<void>((resolve, reject) => {
      const open = factory.open('mintza-db', 1);
      open.onsuccess = () => {
        const tx = open.result.transaction('meetings', 'readwrite');
        tx.objectStore('meetings').put(record);
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error ?? new Error('put failed'));
      };
      open.onerror = () => reject(open.error ?? new Error('open failed'));
    });

    const loaded = await repo.findById(MeetingId.restore('0b5c2f1e-7a3d-4c8e-9f21-6d4b8a1c3e57'));
    if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
    expect(loaded.value.summaries.get('decisions')?.model).toBeUndefined();
    expect(loaded.value.mindMap?.root.label).toBe('root');
    expect(loaded.value.mindMap?.usage).toBeUndefined();
  });

  it('loads and prices a meeting transcribed with Whisper before the switch', async () => {
    const factory = new IDBFactory();
    repo = new IndexedDBMeetingRepository(factory);
    await repo.list();
    await putRaw(factory, {
      id: '6f1d2b3c-4e5a-4b6c-8d7e-9f0a1b2c3d4e',
      title: 'Whisper era',
      template: 'work',
      language: 'es',
      startedAt: '2026-08-01T09:00:00.000Z',
      endedAt: '2026-08-01T09:01:00.000Z',
      segments: [{ id: 's1', startMs: 0, endMs: 60_000, text: 'hola', provider: 'whisper' }],
      summaries: [],
      costMicroUsd: 6000,
      starred: false,
      tags: [],
    });

    const loaded = await repo.findById(MeetingId.restore('6f1d2b3c-4e5a-4b6c-8d7e-9f0a1b2c3d4e'));
    if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
    expect(loaded.value.segments[0]?.provider).toBe('whisper');
    expect(meetingCost(loaded.value).transcription.get('whisper')!.toUsd()).toBeCloseTo(0.006, 6);
  });

  it('keeps gpt-transcribe as the provider of new parts', async () => {
    const meeting = Meeting.start({ template: Template.work(), language: Language.of('eu') });
    meeting.appendSegment(
      new TranscriptSegment({
        id: 's1',
        startMs: 0,
        endMs: 60_000,
        text: TranscriptText.of('kaixo'),
        provider: 'gpt-transcribe',
      }),
    );
    await repo.save(meeting);

    const loaded = await repo.findById(meeting.id);
    if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
    expect(loaded.value.segments[0]?.provider).toBe('gpt-transcribe');
    expect(meetingCost(loaded.value).transcription.get('gpt-transcribe')!.toUsd()).toBeCloseTo(
      0.0045,
      6,
    );
  });

  describe('when the browser refuses IndexedDB', () => {
    const refusing = (): IndexedDBMeetingRepository =>
      new IndexedDBMeetingRepository(new RefusingIDBFactory());
    const id = (): MeetingId => MeetingId.restore('0b5c2f1e-7a3d-4c8e-9f21-6d4b8a1c3e57');

    it.each([
      ['save', (r: IndexedDBMeetingRepository) => r.save(plainMeeting()), 'Failed to save meeting'],
      ['load', (r: IndexedDBMeetingRepository) => r.findById(id()), 'Failed to load meeting'],
      ['list', (r: IndexedDBMeetingRepository) => r.list(), 'Failed to list meetings'],
      ['delete', (r: IndexedDBMeetingRepository) => r.delete(id()), 'Failed to delete meeting'],
      ['clear', (r: IndexedDBMeetingRepository) => r.clearAll(), 'Failed to clear meetings'],
    ])('says so when it tries to %s', async (_name, act, message) => {
      const result = await act(refusing());
      if (result.ok) throw new Error('expected a failure');
      expect(result.error.code).toBe('STORAGE_FAILED');
      expect(result.error.reason).toBe('storage_unavailable');
      expect(result.error.message).toBe(message);
      expect(result.error.cause).toBeInstanceOf(DOMException);
    });
  });

  describe('the database it creates', () => {
    it('keeps meetings by id and indexes them by start, template and star', async () => {
      const factory = new IDBFactory();
      await new IndexedDBMeetingRepository(factory).list();
      const db = await openRaw(factory);
      const store = db.transaction('meetings').objectStore('meetings');
      expect(store.keyPath).toBe('id');
      expect([...store.indexNames].sort()).toEqual(['starred', 'startedAt', 'template']);
      for (const name of ['starred', 'startedAt', 'template']) {
        expect(store.index(name).keyPath).toBe(name);
      }
      db.close();
    });

    it('opens the database once however many calls it serves', async () => {
      const factory = new IDBFactory();
      const open = vi.spyOn(factory, 'open');
      const shared = new IndexedDBMeetingRepository(factory);
      await shared.list();
      await shared.save(plainMeeting());
      await shared.list();
      expect(open).toHaveBeenCalledTimes(1);
    });
  });

  describe('what is stored', () => {
    it('stores a meeting with every optional field as plain data', async () => {
      const factory = new IDBFactory();
      const full = fullMeeting();
      await new IndexedDBMeetingRepository(factory).save(full);

      expect(await rawRecords(factory)).toStrictEqual([
        {
          id: full.id.value,
          title: 'Weekly',
          template: 'work',
          language: 'en',
          startedAt: '2026-05-21T10:00:00.000Z',
          endedAt: '2026-05-21T10:30:00.000Z',
          pausedMs: 5 * 60_000,
          segments: [
            {
              id: 's1',
              startMs: 0,
              endMs: 30_000,
              text: 'hello team',
              provider: 'google',
              confidence: 0,
            },
          ],
          summaries: [
            {
              kind: 'decisions',
              content: '- ship',
              tokensIn: 10,
              tokensOut: 5,
              provider: 'openai',
              model: 'gpt-4o',
              generatedAt: '2026-05-21T10:05:00.000Z',
            },
          ],
          temperature: 0.5,
          mindMap: { label: 'root', children: [{ label: 'a', children: [] }] },
          mindMapUsage: { model: 'gpt-4o', tokensIn: 900, tokensOut: 300 },
          costMicroUsd: 1_500_000,
          starred: true,
          tags: ['q3', 'planning'],
          importedAt: '2026-06-01T08:00:00.000Z',
        },
      ]);
    });

    it('stores a bare meeting without any optional field', async () => {
      const factory = new IDBFactory();
      const bare = plainMeeting();
      await new IndexedDBMeetingRepository(factory).save(bare);

      expect(await rawRecords(factory)).toStrictEqual([
        {
          id: bare.id.value,
          title: bare.title,
          template: 'generic',
          language: 'es',
          startedAt: '2026-05-21T11:00:00.000Z',
          segments: [{ id: 's1', startMs: 0, endMs: 10_000, text: 'hola', provider: 'whisper' }],
          summaries: [],
          costMicroUsd: 0,
          starred: false,
          tags: [],
        },
      ]);
    });

    it('stores a mind map without usage as just its tree', async () => {
      const factory = new IDBFactory();
      const meeting = plainMeeting();
      meeting.setMindMap(new MindMap(new MindMapNode('root', [])));
      await new IndexedDBMeetingRepository(factory).save(meeting);
      const [record] = await rawRecords(factory);
      expect(record).toHaveProperty('mindMap', { label: 'root', children: [] });
      expect(record).not.toHaveProperty('mindMapUsage');
    });
  });

  describe('what is loaded', () => {
    it('restores every field of a full meeting', async () => {
      const full = fullMeeting();
      await repo.save(full);
      const loaded = await repo.findById(full.id);
      if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
      const m = loaded.value;

      expect([m.title, m.language.code, m.starred, [...m.tags]]).toEqual([
        'Weekly',
        'en',
        true,
        ['q3', 'planning'],
      ]);
      expect(m.startedAt).toEqual(new Date('2026-05-21T10:00:00Z'));
      expect(m.endedAt).toEqual(new Date('2026-05-21T10:30:00Z'));
      expect(m.durationMs).toBe(25 * 60_000);
      expect(m.importedAt).toEqual(new Date('2026-06-01T08:00:00Z'));
      expect(m.temperature?.value).toBe(0.5);
      expect(m.cost.microUsd).toBe(1_500_000);
      expect(m.segments[0]?.confidence).toBe(0);
      expect(m.segments[0]?.provider).toBe('google');
      expect(m.summaries.get('decisions')?.generatedAt).toEqual(new Date('2026-05-21T10:05:00Z'));
      expect(m.summaries.get('decisions')?.model).toBe('gpt-4o');
    });

    it('leaves an unfinished, unimported meeting without those dates', async () => {
      const meeting = plainMeeting();
      await repo.save(meeting);
      const loaded = await repo.findById(meeting.id);
      if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
      expect(loaded.value.endedAt).toBeUndefined();
      expect(loaded.value.importedAt).toBeUndefined();
      expect(loaded.value.segments[0]?.confidence).toBeUndefined();
    });

    it('does not share its tags with the stored record', async () => {
      const meeting = fullMeeting();
      await repo.save(meeting);
      const loaded = await repo.findById(meeting.id);
      if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
      expect(loaded.value.tags).toEqual(['q3', 'planning']);
      expect(loaded.value.tags).not.toBe(meeting.tags);
    });

    it('answers null for a meeting that is not there', async () => {
      const loaded = await repo.findById(MeetingId.generate());
      expect(loaded.ok && loaded.value).toBeNull();
    });

    it('skips a stored summary of a kind this version does not know', async () => {
      const factory = new IDBFactory();
      repo = new IndexedDBMeetingRepository(factory);
      await repo.list();
      const id = '0b5c2f1e-7a3d-4c8e-9f21-6d4b8a1c3e57';
      const summary = (kind: string): object => ({
        kind,
        content: '-',
        tokensIn: 1,
        tokensOut: 1,
        provider: 'openai',
        generatedAt: '2026-01-10T09:31:00.000Z',
      });
      await putRaw(factory, {
        ...storedRecord(id),
        summaries: [summary('from_the_future'), summary('decisions')],
      });

      const loaded = await repo.findById(MeetingId.restore(id));
      if (!loaded.ok || !loaded.value) throw new Error('expected meeting');
      expect([...loaded.value.summaries.keys()]).toEqual(['decisions']);
    });

    it('counts no pause in a record saved before pauses were kept', async () => {
      const factory = new IDBFactory();
      repo = new IndexedDBMeetingRepository(factory);
      await repo.list();
      const id = '0b5c2f1e-7a3d-4c8e-9f21-6d4b8a1c3e57';
      await putRaw(factory, { ...storedRecord(id), endedAt: '2026-01-10T09:30:00.000Z' });

      const loaded = await repo.findById(MeetingId.restore(id));
      const listed = await repo.list();
      expect(loaded.ok && loaded.value?.durationMs).toBe(30 * 60_000);
      expect(listed.ok && listed.value[0]?.durationMs).toBe(30 * 60_000);
    });

    it('fails to load a record it cannot read, without touching the others', async () => {
      const factory = new IDBFactory();
      repo = new IndexedDBMeetingRepository(factory);
      await repo.list();
      const id = '0b5c2f1e-7a3d-4c8e-9f21-6d4b8a1c3e57';
      await putRaw(factory, { ...storedRecord(id), language: 'xx' });

      const loaded = await repo.findById(MeetingId.restore(id));
      if (loaded.ok) throw new Error('expected a failure');
      expect(loaded.error.message).toBe('Failed to load meeting');
      expect((await repo.list()).ok).toBe(true);
    });
  });

  describe('listing', () => {
    it('lists the newest first with what the history shows', async () => {
      const older = plainMeeting('2026-05-01T09:00:00Z', 'older');
      const newer = fullMeeting();
      const newest = plainMeeting('2026-06-30T09:00:00Z', 'newest');
      for (const m of [older, newest, newer]) await repo.save(m);

      const listed = await repo.list();
      if (!listed.ok) throw new Error('expected a list');
      expect(listed.value.map((m) => m.title)).toEqual(['newest', 'Weekly', 'older']);
      expect(listed.value[1]).toEqual({
        id: newer.id,
        title: 'Weekly',
        startedAt: new Date('2026-05-21T10:00:00Z'),
        durationMs: 25 * 60_000,
        templateKind: 'work',
        starred: true,
        imported: true,
      });
      expect(listed.value[0]?.durationMs).toBe(0);
    });

    it('puts the newest first whatever order the store keeps them in', async () => {
      const factory = new IDBFactory();
      repo = new IndexedDBMeetingRepository(factory);
      await repo.list();
      const record = (n: number, startedAt: string): object => ({
        ...storedRecord(`00000000-0000-4000-8000-00000000000${n}`),
        title: `m${n}`,
        startedAt,
      });
      await putRaw(factory, record(1, '2026-01-01T09:00:00.000Z'));
      await putRaw(factory, record(2, '2026-02-01T09:00:00.000Z'));
      await putRaw(factory, record(3, '2026-03-01T09:00:00.000Z'));

      const listed = await repo.list();
      expect(listed.ok && listed.value.map((m) => m.title)).toEqual(['m3', 'm2', 'm1']);
    });

    it('lists nothing for an empty database', async () => {
      const listed = await repo.list();
      expect(listed.ok && listed.value).toEqual([]);
    });
  });

  describe('deleting', () => {
    it('removes one meeting and keeps the rest', async () => {
      const [keep, drop] = [plainMeeting('2026-05-01T09:00:00Z', 'keep'), plainMeeting()];
      await repo.save(keep);
      await repo.save(drop);

      expect((await repo.delete(drop.id)).ok).toBe(true);
      const listed = await repo.list();
      expect(listed.ok && listed.value.map((m) => m.title)).toEqual(['keep']);
    });

    it('clears them all', async () => {
      await repo.save(plainMeeting());
      await repo.save(plainMeeting('2026-05-01T09:00:00Z', 'other'));

      expect((await repo.clearAll()).ok).toBe(true);
      const listed = await repo.list();
      expect(listed.ok && listed.value).toEqual([]);
    });
  });
});

const putRaw = (factory: IDBFactory, record: object): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    const open = factory.open('mintza-db', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('meetings', 'readwrite');
      tx.objectStore('meetings').put(record);
      tx.oncomplete = () => {
        open.result.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error ?? new Error('put failed'));
    };
    open.onerror = () => reject(open.error ?? new Error('open failed'));
  });

const openRaw = (factory: IDBFactory): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const open = factory.open('mintza-db', 1);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('open failed'));
  });

const rawRecords = async (factory: IDBFactory): Promise<unknown[]> => {
  const db = await openRaw(factory);
  const request = db.transaction('meetings').objectStore('meetings').getAll();
  const records = await new Promise<unknown[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as unknown[]);
    request.onerror = () => reject(request.error ?? new Error('read failed'));
  });
  db.close();
  return records;
};

const storedRecord = (id: string): Record<string, unknown> => ({
  id,
  title: 'Stored',
  template: 'work',
  language: 'en',
  startedAt: '2026-01-10T09:00:00.000Z',
  segments: [],
  summaries: [],
  costMicroUsd: 0,
  starred: false,
  tags: [],
});

const plainMeeting = (startedAt = '2026-05-21T11:00:00Z', title?: string): Meeting => {
  const meeting = Meeting.start({
    template: Template.generic(),
    language: Language.of('es'),
    now: new Date(startedAt),
  });
  if (title) meeting.rename(title);
  meeting.appendSegment(
    new TranscriptSegment({
      id: 's1',
      startMs: 0,
      endMs: 10_000,
      text: TranscriptText.of('hola'),
      provider: 'whisper',
    }),
  );
  return meeting;
};

const fullMeeting = (): Meeting =>
  Meeting.restore({
    id: MeetingId.generate(),
    title: 'Weekly',
    template: Template.work(),
    language: Language.of('en'),
    startedAt: new Date('2026-05-21T10:00:00Z'),
    endedAt: new Date('2026-05-21T10:30:00Z'),
    segments: [
      new TranscriptSegment({
        id: 's1',
        startMs: 0,
        endMs: 30_000,
        text: TranscriptText.of('hello team'),
        provider: 'google',
        confidence: 0,
      }),
    ],
    summaries: new Map([
      [
        'decisions',
        new Summary({
          kind: 'decisions',
          content: '- ship',
          tokensIn: TokenCount.of(10),
          tokensOut: TokenCount.of(5),
          provider: 'openai',
          model: 'gpt-4o',
          generatedAt: new Date('2026-05-21T10:05:00Z'),
        }),
      ],
    ]),
    temperature: TemperatureScore.of(0.5),
    mindMap: new MindMap(new MindMapNode('root', [new MindMapNode('a', [])]), {
      model: 'gpt-4o',
      tokensIn: TokenCount.of(900),
      tokensOut: TokenCount.of(300),
    }),
    cost: Money.fromUsd(1.5),
    starred: true,
    tags: ['q3', 'planning'],
    importedAt: new Date('2026-06-01T08:00:00Z'),
    totalPausedMs: 5 * 60_000,
  });
