import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateRegistry } from '../../../src/domain/meeting/services/TemplateRegistry';
import type { TemplateRepository } from '../../../src/domain/meeting/ports/TemplateRepository';
import type { TemplateDefinition } from '../../../src/domain/meeting/value-objects/Template';
import { ok } from '../../../src/shared/result/Result';

const definition = (id: string): TemplateDefinition => ({
  id,
  name: 'Custom',
  builtIn: false,
  systemRole: 'a role',
  mindMapStructure: 'structure',
  summaryKinds: ['decisions'],
  featuredOrder: ['decisions'],
  kindLabels: {},
  promptOverrides: {},
});

describe('TemplateRegistry', () => {
  const save = vi.fn();
  const remove = vi.fn();
  let registry: TemplateRegistry;

  beforeEach(() => {
    save.mockReset().mockResolvedValue(ok(undefined));
    remove.mockReset().mockResolvedValue(ok(undefined));
    const repository: TemplateRepository = {
      load: () => Promise.resolve(ok([])),
      save,
      delete: remove,
    };
    registry = new TemplateRegistry(repository);
  });

  it.each(['', '   '])('refuses to save a template with the blank id %j', async (id) => {
    const result = await registry.save(definition(id));
    expect(result.ok).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('saves a template with an id through the repository', async () => {
    const saved = definition('standup');
    expect((await registry.save(saved)).ok).toBe(true);
    expect(save).toHaveBeenCalledWith(saved);
  });

  it('deletes through the repository', async () => {
    expect((await registry.delete('standup')).ok).toBe(true);
    expect(remove).toHaveBeenCalledWith('standup');
  });
});
