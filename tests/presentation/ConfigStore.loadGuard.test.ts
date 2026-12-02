import { describe, expect, it } from 'vitest';
import { ConfigStore } from '../../src/presentation/state/ConfigStore';
import {
  DEFAULT_CONFIG,
  type AppConfig,
  type ConfigRepository,
} from '../../src/domain/meeting/ports/ConfigRepository';
import { AppError } from '../../src/shared/errors/AppError';
import { err, ok, type Result } from '../../src/shared/result/Result';

class FailingLoadRepo implements ConfigRepository {
  saved: AppConfig | null = null;
  load(): Promise<Result<AppConfig, AppError>> {
    return Promise.resolve(err(new AppError('STORAGE_FAILED', 'Failed to load configuration')));
  }
  save(config: AppConfig): Promise<Result<void, AppError>> {
    this.saved = config;
    return Promise.resolve(ok(undefined));
  }
  clear(): Promise<Result<void, AppError>> {
    this.saved = null;
    return Promise.resolve(ok(undefined));
  }
}

describe('ConfigStore load guard', () => {
  it('records the load error and never writes on a failed hydrate', async () => {
    const repo = new FailingLoadRepo();
    const store = new ConfigStore(repo);
    await store.hydrate();
    expect(store.getLoadError()?.code).toBe('STORAGE_FAILED');
    expect(store.get()).toEqual(DEFAULT_CONFIG);
    expect(repo.saved).toBeNull();
  });

  it('blocks a later save instead of overwriting the unreadable stored config with defaults', async () => {
    const repo = new FailingLoadRepo();
    const store = new ConfigStore(repo);
    await store.hydrate();

    const attempted: AppConfig = { ...DEFAULT_CONFIG, apiKeys: { openai: 'sk-new' } };
    const result = await store.update(attempted);

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error('expected a blocked save');
    expect(result.error.message).toBe('Failed to load configuration');
    expect(repo.saved).toBeNull();
    expect(store.get()).toEqual(DEFAULT_CONFIG);
  });
});
