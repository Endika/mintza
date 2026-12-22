// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, type AppConfig } from '../../src/domain/meeting/ports/ConfigRepository';
import { ConfigStore } from '../../src/presentation/state/ConfigStore';
import { AppError } from '../../src/shared/errors/AppError';
import { err, type Result } from '../../src/shared/result/Result';
import { FakeConfigRepo } from '../fakes/FakeConfigRepo';

const withoutScreenAwake = (): AppConfig => {
  const { keepScreenAwake: _unset, ...rest } = DEFAULT_CONFIG;
  return rest;
};

const hydrated = async (config: AppConfig): Promise<ConfigStore> => {
  const store = new ConfigStore(new FakeConfigRepo(config));
  await store.hydrate();
  return store;
};

describe('ConfigStore', () => {
  it('reads each provider key and the Azure region from the loaded config', async () => {
    const store = await hydrated({
      ...DEFAULT_CONFIG,
      apiKeys: { openai: 'o', anthropic: 'a', google: 'g', azure: 'z' },
      azureRegion: 'francecentral',
    });
    expect([store.openAIKey(), store.anthropicKey(), store.googleKey(), store.azureKey()]).toEqual([
      'o',
      'a',
      'g',
      'z',
    ]);
    expect(store.azureRegion()).toBe('francecentral');
  });

  it('has no keys and the default region before anything is saved', () => {
    const store = new ConfigStore(new FakeConfigRepo());
    expect([store.openAIKey(), store.anthropicKey(), store.googleKey(), store.azureKey()]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(store.azureRegion()).toBe('westeurope');
  });

  it('keeps the screen awake unless the config says otherwise', async () => {
    expect((await hydrated(withoutScreenAwake())).keepScreenAwake()).toBe(true);
    expect((await hydrated({ ...DEFAULT_CONFIG, keepScreenAwake: false })).keepScreenAwake()).toBe(
      false,
    );
  });

  describe('listeners', () => {
    it('tell every subscriber about a saved config, until they unsubscribe', async () => {
      const store = new ConfigStore(new FakeConfigRepo());
      const [first, second] = [vi.fn(), vi.fn()];
      const stopFirst = store.subscribe(first);
      store.subscribe(second);
      const saved: AppConfig = { ...DEFAULT_CONFIG, azureRegion: 'northeurope' };

      await store.update(saved);
      stopFirst();
      await store.update({ ...saved, azureRegion: 'uksouth' });

      expect(first.mock.calls).toEqual([[saved]]);
      expect(second.mock.calls.map(([c]) => (c as AppConfig).azureRegion)).toEqual([
        'northeurope',
        'uksouth',
      ]);
    });

    it('stay quiet, and the config stays put, when the save fails', async () => {
      class FailingSave extends FakeConfigRepo {
        override save(): Promise<Result<void, AppError>> {
          return Promise.resolve(err(new AppError('STORAGE_FAILED', 'full')));
        }
      }
      const store = new ConfigStore(new FailingSave());
      const listener = vi.fn();
      store.subscribe(listener);

      const result = await store.update({ ...DEFAULT_CONFIG, azureRegion: 'northeurope' });

      expect(result.ok).toBe(false);
      expect(listener).not.toHaveBeenCalled();
      expect(store.azureRegion()).toBe('westeurope');
    });
  });
});
