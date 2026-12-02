import { describe, expect, it } from 'vitest';
import { MindMapNode } from '../../../src/domain/mindmap/value-objects/MindMapNode';

describe('MindMapNode', () => {
  it('rejects empty labels', () => {
    expect(() => new MindMapNode('  ', [])).toThrow();
  });

  it('computes nested depth', () => {
    const grandchild = new MindMapNode('grand', []);
    const child = new MindMapNode('child', [grandchild]);
    const root = new MindMapNode('root', [child]);
    expect(root.depth()).toBe(3);
    expect(new MindMapNode('r', [new MindMapNode('a', []), child]).depth()).toBe(3);
  });
});
