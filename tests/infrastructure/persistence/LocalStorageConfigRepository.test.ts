import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type AppConfig } from '../../../src/domain/meeting/ports/ConfigRepository';
import { LocalStorageConfigRepository } from '../../../src/infrastructure/persistence/LocalStorageConfigRepository';
import type { AppError } from '../../../src/shared/errors/AppError';
import type { Result } from '../../../src/shared/result/Result';
import { failingStorage, memoryStorage, quotaExceeded } from '../../fakes/memoryStorage';

const KEY = 'mintza:config:v1';

const config = (): AppConfig => ({
  language: 'es',
  defaultTemplate: 'interview',
  transcriptionQuality: 'premium',
  summaryQuality: 'cheap',
  apiKeys: {
    openai: 'sk-openai',
    anthropic: 'sk-anthropic',
    google: 'sk-google',
    azure: 'sk-azure',
  },
  azureRegion: 'francecentral',
  keepScreenAwake: false,
});

const seeded = (raw: string): Storage => {
  const storage = memoryStorage();
  storage.setItem(KEY, raw);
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

describe('LocalStorageConfigRepository', () => {
  describe('loading', () => {
    it.each([
      ['nothing stored', undefined],
      ['an empty string', ''],
    ])('returns the defaults for %s', async (_label, raw) => {
      const storage = raw === undefined ? memoryStorage() : seeded(raw);
      expect(valueOf(await new LocalStorageConfigRepository(storage).load())).toEqual(
        DEFAULT_CONFIG,
      );
    });

    it('fills what an older version did not store with the defaults', async () => {
      const loaded = valueOf(
        await new LocalStorageConfigRepository(seeded('{"language":"eu"}')).load(),
      );
      expect(loaded).toEqual({ ...DEFAULT_CONFIG, language: 'eu', apiKeys: {} });
    });

    it('reports corrupt JSON as a storage failure with the cause', async () => {
      const error = failureOf(await new LocalStorageConfigRepository(seeded('{not json')).load());
      expect([error.code, error.reason, error.message]).toEqual([
        'STORAGE_FAILED',
        'storage_unavailable',
        'Failed to load configuration',
      ]);
      expect(error.cause).toBeInstanceOf(SyntaxError);
    });

    it('reports blocked storage the same way', async () => {
      const storage = failingStorage({ getItem: new Error('blocked') });
      expect(failureOf(await new LocalStorageConfigRepository(storage).load()).code).toBe(
        'STORAGE_FAILED',
      );
    });

    it('never writes while loading, whether missing or corrupt', async () => {
      for (const raw of [undefined, 'not json']) {
        const storage = raw === undefined ? memoryStorage() : seeded(raw);
        storage.setItem = () => {
          throw new Error('reading must never write');
        };
        await new LocalStorageConfigRepository(storage).load();
      }
    });

    it('loads a literal snapshot of the current on-disk format back complete (format guard)', async () => {
      // Pinned to today's on-disk shape: renaming a field in both save and load without a
      // migration must break this test, not just round-trip clean.
      const snapshot =
        '{"language":"es","defaultTemplate":"interview","transcriptionQuality":"premium",' +
        '"summaryQuality":"cheap","apiKeys":{"openai":"sk-openai","anthropic":"sk-anthropic",' +
        '"google":"sk-google","azure":"sk-azure"},"azureRegion":"francecentral","keepScreenAwake":false}';
      const loaded = valueOf(await new LocalStorageConfigRepository(seeded(snapshot)).load());
      expect(loaded).toEqual(config());
    });
  });

  describe('saving', () => {
    it('loads back what the real save path wrote, complete (format guard)', async () => {
      const storage = memoryStorage();
      await new LocalStorageConfigRepository(storage).save(config());
      expect(valueOf(await new LocalStorageConfigRepository(storage).load())).toEqual(config());
    });

    it('says the storage is full when the browser runs out of quota', async () => {
      const storage = failingStorage({ setItem: quotaExceeded() });
      const error = failureOf(await new LocalStorageConfigRepository(storage).save(config()));
      expect([error.code, error.reason, error.message]).toEqual([
        'STORAGE_FAILED',
        'storage_full',
        'Failed to save configuration',
      ]);
    });

    it('says the storage is unavailable for any other failure', async () => {
      const storage = failingStorage({ setItem: new Error('blocked') });
      const error = failureOf(await new LocalStorageConfigRepository(storage).save(config()));
      expect(error.reason).toBe('storage_unavailable');
    });
  });

  describe('clearing', () => {
    it('removes the stored configuration', async () => {
      const storage = seeded('{"language":"eu"}');
      const repo = new LocalStorageConfigRepository(storage);
      expect((await repo.clear()).ok).toBe(true);
      expect(storage.getItem(KEY)).toBeNull();
      expect(valueOf(await repo.load())).toEqual(DEFAULT_CONFIG);
    });

    it('reports a failure to clear', async () => {
      const storage = failingStorage({ removeItem: new Error('blocked') });
      const error = failureOf(await new LocalStorageConfigRepository(storage).clear());
      expect([error.code, error.reason, error.message]).toEqual([
        'STORAGE_FAILED',
        'storage_unavailable',
        'Failed to clear configuration',
      ]);
    });
  });
});
