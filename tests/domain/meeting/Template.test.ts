import { describe, expect, it } from 'vitest';
import {
  Template,
  type TemplateDefinition,
} from '../../../src/domain/meeting/value-objects/Template';
import { SUMMARY_KINDS } from '../../../src/domain/summary/value-objects/SummaryKind';

describe('Template', () => {
  it.each(['work', 'interview', 'generic'] as const)(
    '%s template features all 8 summary kinds exactly once',
    (kind) => {
      const order = Template.of(kind).featuredSummaryOrder();
      expect(order).toHaveLength(SUMMARY_KINDS.length);
      expect(new Set(order)).toEqual(new Set(SUMMARY_KINDS));
    },
  );

  it('work template leads with decisions and action items', () => {
    const order = Template.work().featuredSummaryOrder();
    expect(order[0]).toBe('decisions');
    expect(order[1]).toBe('action_items');
  });

  it('interview template leads with sentiment', () => {
    expect(Template.interview().featuredSummaryOrder()[0]).toBe('sentiment');
  });

  it('rejects unknown kinds', () => {
    expect(() => Template.of('unknown')).toThrow();
  });

  describe('custom definitions', () => {
    const definition: TemplateDefinition = {
      id: 'standup',
      name: 'Standup',
      builtIn: false,
      systemRole: 'a daily standup',
      mindMapStructure: 'Team → Done',
      summaryKinds: ['one_liner', 'decisions'],
      featuredOrder: ['keywords', 'decisions', 'one_liner'],
      kindLabels: { one_liner: 'TL;DR' },
      promptOverrides: { decisions: 'Be brief.' },
    };

    it.each([
      ['id', { id: ' ' }],
      ['name', { name: ' ' }],
      ['summary kinds', { summaryKinds: [] }],
    ])('rejects a blank or empty %s', (_field, patch) => {
      expect(() => Template.fromDefinition({ ...definition, ...patch })).toThrow();
    });

    it('exposes its labels and prompt overrides', () => {
      const template = Template.fromDefinition(definition);
      expect(template.kindLabels).toEqual({ one_liner: 'TL;DR' });
      expect(template.promptOverrides).toEqual({ decisions: 'Be brief.' });
    });

    it('features only the kinds it summarizes, in its own order', () => {
      expect(Template.fromDefinition(definition).featuredSummaryOrder()).toEqual([
        'decisions',
        'one_liner',
      ]);
    });
  });

  it('tells built-in ids from custom ones', () => {
    expect(Template.isBuiltInId('work')).toBe(true);
    expect(Template.isBuiltInId('standup')).toBe(false);
    expect(Template.isBuiltInId('constructor')).toBe(false);
  });
});
