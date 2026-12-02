import { Language } from '../../domain/language/value-objects/Language';
import { Meeting } from '../../domain/meeting/entities/Meeting';
import { MeetingId } from '../../domain/meeting/value-objects/MeetingId';
import { Template, type TemplateKind } from '../../domain/meeting/value-objects/Template';
import type {
  MeetingListItem,
  MeetingRepository,
} from '../../domain/meeting/ports/MeetingRepository';
import { MindMap } from '../../domain/mindmap/entities/MindMap';
import { MindMapNode } from '../../domain/mindmap/value-objects/MindMapNode';
import { Summary } from '../../domain/summary/entities/Summary';
import type { LLMProviderName } from '../../domain/summary/value-objects/LLMProvider';
import { isSummaryKind, type SummaryKind } from '../../domain/summary/value-objects/SummaryKind';
import { TemperatureScore } from '../../domain/temperature/value-objects/TemperatureScore';
import { Money } from '../../domain/tokens/value-objects/Money';
import { TokenCount } from '../../domain/tokens/value-objects/TokenCount';
import { TranscriptSegment } from '../../domain/transcription/entities/TranscriptSegment';
import { TranscriptText } from '../../domain/transcription/value-objects/TranscriptText';
import type { TranscriptionProviderName } from '../../domain/transcription/value-objects/TranscriptionProvider';
import type { AppError } from '../../shared/errors/AppError';
import { err, ok, type Result } from '../../shared/result/Result';
import { requestResult, transactionDone } from './idbPromises';
import { storageError } from './storageError';
import { definedProp } from '../../shared/definedProp';

const DB_NAME = 'mintza-db';
const DB_VERSION = 1;
const STORE = 'meetings';

interface PersistedSegment {
  readonly id: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  readonly provider: TranscriptionProviderName;
  readonly confidence?: number;
}

interface PersistedSummary {
  readonly kind: SummaryKind;
  readonly content: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly provider: LLMProviderName;
  readonly model?: string;
  readonly generatedAt: string;
}

interface PersistedMindMapUsage {
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
}

interface PersistedMindMapNode {
  readonly label: string;
  readonly children: PersistedMindMapNode[];
}

interface PersistedMeeting {
  readonly id: string;
  readonly title: string;
  readonly template: TemplateKind;
  readonly language: 'es' | 'en' | 'eu';
  readonly startedAt: string;
  readonly endedAt?: string;
  /** Absent on records saved before pauses were kept. */
  readonly pausedMs?: number;
  readonly segments: PersistedSegment[];
  readonly summaries: PersistedSummary[];
  readonly temperature?: number;
  readonly mindMap?: PersistedMindMapNode;
  readonly mindMapUsage?: PersistedMindMapUsage;
  readonly costMicroUsd: number;
  readonly starred: boolean;
  readonly tags: string[];
  readonly importedAt?: string;
}

export type TemplateResolver = (id: string) => Promise<Template>;

export class IndexedDBMeetingRepository implements MeetingRepository {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly resolveTemplate: TemplateResolver;

  constructor(
    private readonly indexedDB: IDBFactory = globalThis.indexedDB,
    resolveTemplate: TemplateResolver = (id) => Promise.resolve(Template.of(id)),
  ) {
    this.resolveTemplate = resolveTemplate;
  }

  private getDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    const request = this.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      // Stryker disable next-line ConditionalExpression: DB_VERSION is 1, so an upgrade only ever runs on a fresh database
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('startedAt', 'startedAt');
        store.createIndex('template', 'template');
        store.createIndex('starred', 'starred');
      }
    };
    this.dbPromise = requestResult(request);
    return this.dbPromise;
  }

  private async run<T>(
    failure: string,
    work: (db: IDBDatabase) => Promise<T>,
  ): Promise<Result<T, AppError>> {
    try {
      return ok(await work(await this.getDb()));
    } catch (cause) {
      return err(storageError(failure, cause));
    }
  }

  save(meeting: Meeting): Promise<Result<void, AppError>> {
    return this.run('Failed to save meeting', async (db) => {
      const persisted = toPersisted(meeting);
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(persisted);
      await transactionDone(tx);
    });
  }

  findById(id: MeetingId): Promise<Result<Meeting | null, AppError>> {
    return this.run('Failed to load meeting', async (db) => {
      const tx = db.transaction(STORE, 'readonly');
      const persisted = (await requestResult(tx.objectStore(STORE).get(id.value))) as
        PersistedMeeting | undefined;
      if (!persisted) return null;
      return fromPersisted(persisted, await this.resolveTemplate(persisted.template));
    });
  }

  list(): Promise<Result<MeetingListItem[], AppError>> {
    return this.run('Failed to list meetings', async (db) => {
      const tx = db.transaction(STORE, 'readonly');
      const records = (await requestResult(tx.objectStore(STORE).getAll())) as PersistedMeeting[];
      return records.map(toListItem).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    });
  }

  delete(id: MeetingId): Promise<Result<void, AppError>> {
    return this.run('Failed to delete meeting', async (db) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id.value);
      await transactionDone(tx);
    });
  }

  clearAll(): Promise<Result<void, AppError>> {
    return this.run('Failed to clear meetings', async (db) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      await transactionDone(tx);
    });
  }
}

const toListItem = (r: PersistedMeeting): MeetingListItem => ({
  id: MeetingId.restore(r.id),
  title: r.title,
  startedAt: new Date(r.startedAt),
  durationMs: r.endedAt
    ? Math.max(
        0,
        new Date(r.endedAt).getTime() - new Date(r.startedAt).getTime() - (r.pausedMs ?? 0),
      )
    : 0,
  templateKind: r.template,
  starred: r.starred,
  imported: r.importedAt !== undefined,
});

const toPersisted = (meeting: Meeting): PersistedMeeting => ({
  id: meeting.id.value,
  title: meeting.title,
  template: meeting.template.kind,
  language: meeting.language.code,
  startedAt: meeting.startedAt.toISOString(),
  ...(meeting.endedAt ? { endedAt: meeting.endedAt.toISOString() } : {}),
  ...(meeting.pausedMs > 0 ? { pausedMs: meeting.pausedMs } : {}),
  segments: meeting.segments.map((s) => ({
    id: s.id,
    startMs: s.startMs,
    endMs: s.endMs,
    text: s.text.value,
    provider: s.provider,
    ...definedProp('confidence', s.confidence),
  })),
  summaries: Array.from(meeting.summaries.values()).map((s) => ({
    kind: s.kind,
    content: s.content,
    tokensIn: s.tokensIn.value,
    tokensOut: s.tokensOut.value,
    provider: s.provider,
    ...definedProp('model', s.model),
    generatedAt: s.generatedAt.toISOString(),
  })),
  ...(meeting.temperature !== undefined ? { temperature: meeting.temperature.value } : {}),
  ...(meeting.mindMap ? { mindMap: nodeToPersisted(meeting.mindMap.root) } : {}),
  ...(meeting.mindMap?.usage
    ? {
        mindMapUsage: {
          model: meeting.mindMap.usage.model,
          tokensIn: meeting.mindMap.usage.tokensIn.value,
          tokensOut: meeting.mindMap.usage.tokensOut.value,
        },
      }
    : {}),
  costMicroUsd: meeting.cost.microUsd,
  starred: meeting.starred,
  tags: [...meeting.tags],
  ...(meeting.importedAt ? { importedAt: meeting.importedAt.toISOString() } : {}),
});

const nodeToPersisted = (node: MindMapNode): PersistedMindMapNode => ({
  label: node.label,
  children: node.children.map(nodeToPersisted),
});

const nodeFromPersisted = (node: PersistedMindMapNode): MindMapNode =>
  new MindMapNode(node.label, node.children.map(nodeFromPersisted));

const mindMapFromPersisted = (
  root: PersistedMindMapNode,
  usage: PersistedMindMapUsage | undefined,
): MindMap =>
  new MindMap(
    nodeFromPersisted(root),
    usage
      ? {
          model: usage.model,
          tokensIn: TokenCount.of(usage.tokensIn),
          tokensOut: TokenCount.of(usage.tokensOut),
        }
      : undefined,
  );

const fromPersisted = (p: PersistedMeeting, template: Template): Meeting => {
  const summaries = new Map<SummaryKind, Summary>();
  for (const s of p.summaries) {
    if (!isSummaryKind(s.kind)) continue;
    summaries.set(
      s.kind,
      new Summary({
        kind: s.kind,
        content: s.content,
        tokensIn: TokenCount.of(s.tokensIn),
        tokensOut: TokenCount.of(s.tokensOut),
        provider: s.provider,
        ...definedProp('model', s.model),
        generatedAt: new Date(s.generatedAt),
      }),
    );
  }
  return Meeting.restore({
    id: MeetingId.restore(p.id),
    title: p.title,
    template,
    language: Language.of(p.language),
    startedAt: new Date(p.startedAt),
    ...(p.endedAt ? { endedAt: new Date(p.endedAt) } : {}),
    segments: p.segments.map(
      (s) =>
        new TranscriptSegment({
          id: s.id,
          startMs: s.startMs,
          endMs: s.endMs,
          text: TranscriptText.of(s.text),
          provider: s.provider,
          ...definedProp('confidence', s.confidence),
        }),
    ),
    summaries,
    ...(p.temperature !== undefined ? { temperature: TemperatureScore.of(p.temperature) } : {}),
    ...(p.mindMap ? { mindMap: mindMapFromPersisted(p.mindMap, p.mindMapUsage) } : {}),
    cost: Money.fromUsd(p.costMicroUsd / 1_000_000),
    starred: p.starred,
    tags: [...p.tags],
    ...(p.importedAt ? { importedAt: new Date(p.importedAt) } : {}),
    totalPausedMs: p.pausedMs ?? 0,
  });
};
