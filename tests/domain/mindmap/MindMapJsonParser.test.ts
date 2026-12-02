import { describe, expect, it } from 'vitest';
import { MindMapJsonParser } from '../../../src/domain/mindmap/services/MindMapJsonParser';

describe('MindMapJsonParser', () => {
  const parser = new MindMapJsonParser();

  it('parses a valid nested mind map', () => {
    const mindMap = parser.parse(
      JSON.stringify({
        label: 'Project',
        children: [
          { label: 'Goals', children: [{ label: 'Ship MVP', children: [] }] },
          { label: 'Risks', children: [] },
        ],
      }),
    );
    expect(mindMap.root.label).toBe('Project');
    expect(mindMap.root.children).toHaveLength(2);
    expect(mindMap.nodeCount()).toBe(4);
  });

  const nest = (depth: number): unknown =>
    depth === 0
      ? { label: 'leaf', children: [] }
      : { label: `d${depth}`, children: [nest(depth - 1)] };

  it.each([
    ['a json fence', '```json\n{"label":"R","children":[]}\n```'],
    ['an untagged fence', '```\n{"label":"R","children":[]}\n```'],
    ['a fence tagged in capitals', '```JSON\n{"label":"R","children":[]}\n```'],
    ['a fence with no line breaks', '```json{"label":"R","children":[]}```'],
    ['whitespace around the fence', '\n  ```json\n{"label":"R","children":[]}\n```\n '],
    ['a multi-line body', '```json\n{\n  "label": "R",\n  "children": []\n}\n```'],
    ['unusual whitespace around bare JSON', '\u00a0{"label":"R","children":[]}\u00a0'],
  ])('reads a mind map wrapped in %s', (_name, raw) => {
    expect(parser.parse(raw).root.label).toBe('R');
  });

  it.each([
    ['text before the fence', 'Here you go:\n```json\n{"label":"R","children":[]}\n```'],
    ['text after the fence', '```json\n{"label":"R","children":[]}\n```\nHope it helps'],
  ])('does not unwrap a fence with %s', (_name, raw) => {
    expect(() => parser.parse(raw)).toThrow();
  });

  it('trims labels and treats missing children as none', () => {
    const { root } = parser.parse('{"label":"  Spaced  "}');
    expect(root.label).toBe('Spaced');
    expect(root.children).toEqual([]);
  });

  it.each([
    ['missing', '{"children": []}'],
    ['not a string', '{"label": 5}'],
    ['blank', '{"label": "  "}'],
  ])('rejects a node whose label is %s', (_name, raw) => {
    expect(() => parser.parse(raw)).toThrow('Mind map node label missing');
  });

  it('accepts the deepest allowed mind map and rejects one level more', () => {
    expect(parser.parse(JSON.stringify(nest(6))).root.label).toBe('d6');
    expect(() => parser.parse(JSON.stringify(nest(7)))).toThrow('maximum depth');
  });
});
