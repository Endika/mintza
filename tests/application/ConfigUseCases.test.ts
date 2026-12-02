import { describe, expect, it } from 'vitest';
import { GetConfigUseCase } from '../../src/application/use-cases/GetConfigUseCase';
import { UpdateConfigUseCase } from '../../src/application/use-cases/UpdateConfigUseCase';
import { ValidateApiKeyUseCase } from '../../src/application/use-cases/ValidateApiKeyUseCase';
import type { ApiKeyValidator } from '../../src/domain/meeting/ports/ApiKeyValidator';
import { DEFAULT_CONFIG } from '../../src/domain/meeting/ports/ConfigRepository';
import { ok } from '../../src/shared/result/Result';
import { FakeConfigRepo } from '../fakes/FakeConfigRepo';

describe('config use cases', () => {
  it('reads what the repository holds and saves what it is given', async () => {
    const repo = new FakeConfigRepo();
    const config = { ...DEFAULT_CONFIG, language: 'eu' as const };
    expect((await new UpdateConfigUseCase(repo).execute({ config })).ok).toBe(true);
    const loaded = await new GetConfigUseCase(repo).execute();
    expect(loaded.ok && loaded.value).toEqual(config);
  });

  it('hands the provider and key to the validator and returns its verdict', async () => {
    const outcome = { checks: [{ service: 'models', ok: true }] };
    const seen: string[] = [];
    const validator: ApiKeyValidator = {
      validate: (provider, key) => {
        seen.push(provider, key);
        return Promise.resolve(ok(outcome));
      },
    };
    const result = await new ValidateApiKeyUseCase(validator).execute({
      provider: 'openai',
      key: 'sk-test',
    });
    expect(seen).toEqual(['openai', 'sk-test']);
    expect(result.ok && result.value).toEqual(outcome);
  });
});
