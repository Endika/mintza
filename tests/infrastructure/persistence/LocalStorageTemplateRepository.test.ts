import { describe, expect, it } from 'vitest';
import type { TemplateDefinition } from '../../../src/domain/meeting/value-objects/Template';
import { LocalStorageTemplateRepository } from '../../../src/infrastructure/persistence/LocalStorageTemplateRepository';
import type { AppError } from '../../../src/shared/errors/AppError';
import type { Result } from '../../../src/shared/result/Result';
import { failingStorage, memoryStorage, quotaExceeded } from '../../fakes/memoryStorage';

const STORAGE_KEY = 'mintza:templates:v1';

const standup = (): TemplateDefinition => ({
  id: 'standup',
  name: 'Daily standup',
  builtIn: false,
  systemRole: 'a daily standup',
  mindMapStructure: 'Yesterday → Today → Blockers',
  summaryKinds: ['bullet_points', 'action_items'],
  featuredOrder: ['action_items', 'bullet_points'],
  kindLabels: { bullet_points: 'Highlights' },
  promptOverrides: { action_items: 'List concrete action items.' },
});

const retro = (): TemplateDefinition => ({ ...standup(), id: 'retro', name: 'Retro' });

const seeded = (raw: string): Storage => {
  const storage = memoryStorage();
  storage.setItem(STORAGE_KEY, raw);
  return storage;
};

const valueOf = <T>(result: Result<T, AppError>): T => {
  if (!result.ok) throw new Error('expected a value');
  return result.value;
};

const failureOf = <T>(result: Result<T, AppError>): AppError => {
  if (result.ok) throw new Error('expected a failure');
  return result.error;
};

const storedIds = (storage: Storage): string[] =>
  (JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]') as { id: string }[]).map((t) => t.id);

describe('LocalStorageTemplateRepository', () => {
  describe('loading', () => {
    it.each([
      ['nothing stored', null],
      ['an empty string', ''],
      ['a value that is not a list', JSON.stringify({ not: 'a list' })],
    ])('starts empty with %s', async (_label, raw) => {
      const storage = raw === null ? memoryStorage() : seeded(raw);
      expect(valueOf(await new LocalStorageTemplateRepository(storage).load())).toEqual([]);
    });

    it('reports corrupt JSON as a storage failure with the cause', async () => {
      const result = await new LocalStorageTemplateRepository(seeded('{not json')).load();
      const error = failureOf(result);
      expect(error.code).toBe('STORAGE_FAILED');
      expect(error.message).toBe('Failed to load templates');
      expect(error.reason).toBe('storage_unavailable');
      expect(error.cause).toBeInstanceOf(SyntaxError);
    });

    it('reports blocked storage the same way', async () => {
      const storage = failingStorage({ getItem: new Error('blocked') });
      const error = failureOf(await new LocalStorageTemplateRepository(storage).load());
      expect(error.code).toBe('STORAGE_FAILED');
    });

    it('never writes while loading, whether missing, corrupt or fine', async () => {
      for (const raw of [null, 'not json', '[]']) {
        const storage = raw === null ? memoryStorage() : seeded(raw);
        storage.setItem = () => {
          throw new Error('reading must never write');
        };
        await new LocalStorageTemplateRepository(storage).load();
      }
    });

    it('keeps the valid templates and drops the ones it cannot read', async () => {
      const raw = JSON.stringify([{ id: 1 }, null, 'text', standup(), { name: 'no id' }]);
      const loaded = valueOf(await new LocalStorageTemplateRepository(seeded(raw)).load());
      expect(loaded).toEqual([standup()]);
    });

    it('loads a literal snapshot of the current on-disk format back complete (format guard)', async () => {
      const snapshot =
        '[{"id":"standup","name":"Daily standup","systemRole":"a daily standup",' +
        '"mindMapStructure":"Yesterday \\u2192 Today \\u2192 Blockers",' +
        '"summaryKinds":["bullet_points","action_items"],' +
        '"featuredOrder":["action_items","bullet_points"],' +
        '"kindLabels":{"bullet_points":"Highlights"},' +
        '"promptOverrides":{"action_items":"List concrete action items."}}]';
      const loaded = valueOf(await new LocalStorageTemplateRepository(seeded(snapshot)).load());
      expect(loaded).toEqual([standup()]);
    });
  });

  describe('saving', () => {
    it('loads back what the real save path wrote, complete (format guard)', async () => {
      const storage = memoryStorage();
      await new LocalStorageTemplateRepository(storage).save(standup());
      const loaded = valueOf(await new LocalStorageTemplateRepository(storage).load());
      expect(loaded).toEqual([standup()]);
    });

    it('stores plain template data without the builtIn flag', async () => {
      const storage = memoryStorage();
      await new LocalStorageTemplateRepository(storage).save(standup());
      expect(JSON.parse(storage.getItem(STORAGE_KEY) ?? '')).toStrictEqual([
        {
          id: 'standup',
          name: 'Daily standup',
          systemRole: 'a daily standup',
          mindMapStructure: 'Yesterday → Today → Blockers',
          summaryKinds: ['bullet_points', 'action_items'],
          featuredOrder: ['action_items', 'bullet_points'],
          kindLabels: { bullet_points: 'Highlights' },
          promptOverrides: { action_items: 'List concrete action items.' },
        },
      ]);
    });

    it('adds to the others and replaces a template with the same id', async () => {
      const storage = memoryStorage();
      const repo = new LocalStorageTemplateRepository(storage);
      await repo.save(standup());
      await repo.save(retro());
      await repo.save({ ...standup(), name: 'Renamed' });

      const loaded = valueOf(await repo.load());
      expect(loaded.map((t) => [t.id, t.name])).toEqual([
        ['retro', 'Retro'],
        ['standup', 'Renamed'],
      ]);
    });

    it('refuses to change a built-in template, saying why', async () => {
      const error = failureOf(
        await new LocalStorageTemplateRepository(memoryStorage()).save({
          ...standup(),
          builtIn: true,
        }),
      );
      expect([error.code, error.reason, error.message]).toEqual([
        'CONFIG_INVALID',
        'builtin_readonly',
        'Built-in templates cannot be modified',
      ]);
    });

    it('refuses a custom template whose id is a built-in one, saying why', async () => {
      const storage = memoryStorage();
      const error = failureOf(
        await new LocalStorageTemplateRepository(storage).save({ ...standup(), id: 'generic' }),
      );
      expect([error.code, error.reason, error.message]).toEqual([
        'CONFIG_INVALID',
        'id_collision',
        'Template id collides with a built-in id',
      ]);
      expect(storage.getItem(STORAGE_KEY)).toBeNull();
    });

    it('accepts an id that only looks like an inherited property', async () => {
      const saved = await new LocalStorageTemplateRepository(memoryStorage()).save({
        ...standup(),
        id: 'constructor',
      });
      expect(saved.ok).toBe(true);
    });

    it('says the storage is full when saving runs out of quota', async () => {
      const storage = failingStorage({ setItem: quotaExceeded() });
      const error = failureOf(await new LocalStorageTemplateRepository(storage).save(standup()));
      expect([error.code, error.reason, error.message]).toEqual([
        'STORAGE_FAILED',
        'storage_full',
        'Failed to save template',
      ]);
    });

    it('passes a failed load through and leaves the stored value alone', async () => {
      const storage = seeded('{not json');
      const error = failureOf(await new LocalStorageTemplateRepository(storage).save(standup()));
      expect(error.message).toBe('Failed to load templates');
      expect(storage.getItem(STORAGE_KEY)).toBe('{not json');
    });
  });

  describe('deleting', () => {
    it('removes one template and keeps the rest', async () => {
      const storage = memoryStorage();
      const repo = new LocalStorageTemplateRepository(storage);
      await repo.save(standup());
      await repo.save(retro());

      expect((await repo.delete('standup')).ok).toBe(true);
      expect(storedIds(storage)).toEqual(['retro']);
    });

    it('does nothing for an id that is not there', async () => {
      const storage = memoryStorage();
      const repo = new LocalStorageTemplateRepository(storage);
      await repo.save(standup());
      expect((await repo.delete('missing')).ok).toBe(true);
      expect(storedIds(storage)).toEqual(['standup']);
    });

    it('refuses to delete a built-in template, saying why', async () => {
      const error = failureOf(
        await new LocalStorageTemplateRepository(memoryStorage()).delete('generic'),
      );
      expect([error.code, error.reason, error.message]).toEqual([
        'CONFIG_INVALID',
        'builtin_readonly',
        'Built-in templates cannot be deleted',
      ]);
    });

    it('deletes a template whose id only looks like an inherited property', async () => {
      const storage = memoryStorage();
      const repo = new LocalStorageTemplateRepository(storage);
      await repo.save({ ...standup(), id: 'toString' });
      expect((await repo.delete('toString')).ok).toBe(true);
      expect(storedIds(storage)).toEqual([]);
    });

    it('reports a failed write', async () => {
      const storage = memoryStorage();
      await new LocalStorageTemplateRepository(storage).save(standup());
      storage.setItem = () => {
        throw quotaExceeded();
      };
      const error = failureOf(await new LocalStorageTemplateRepository(storage).delete('standup'));
      expect([error.reason, error.message]).toEqual(['storage_full', 'Failed to delete template']);
    });

    it('passes a failed load through', async () => {
      const error = failureOf(
        await new LocalStorageTemplateRepository(seeded('{not json')).delete('standup'),
      );
      expect(error.message).toBe('Failed to load templates');
    });
  });
});
