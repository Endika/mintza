import { describe, expect, it } from 'vitest';
import { Template } from '../../src/domain/meeting/value-objects/Template';
import { languageName } from '../../src/presentation/i18n/languageName';
import { templateDisplayName } from '../../src/presentation/i18n/templateDisplayName';
import { Translator } from '../../src/presentation/i18n/Translator';

describe('languageName', () => {
  it.each([
    ['en', 'English'],
    ['es', 'Español'],
    ['eu', 'Euskara'],
  ] as const)('writes %s in its own language', (code, name) => {
    expect(languageName(code)).toBe(name);
  });
});

describe('templateDisplayName', () => {
  it.each([
    ['work', 'template.builtin.work'],
    ['interview', 'template.builtin.interview'],
    ['generic', 'template.builtin.generic'],
  ] as const)('translates the built-in %s template', (id, key) => {
    const translator = new Translator('es');
    const template = Template.of(id);
    expect(templateDisplayName(template, translator)).toBe(translator.t(key));
  });

  it('shows the name of a custom template as it was written', () => {
    const custom = Template.fromDefinition({
      id: 'work',
      name: 'My own work',
      builtIn: false,
      systemRole: 'x',
      mindMapStructure: 'x',
      summaryKinds: ['bullet_points'],
      featuredOrder: ['bullet_points'],
      kindLabels: {},
      promptOverrides: {},
    });
    expect(templateDisplayName(custom, new Translator('en'))).toBe('My own work');
  });
});
