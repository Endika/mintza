// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { metaLine } from '../../src/presentation/util/metaLine';

const render = (parts: string[]): HTMLElement => {
  const host = document.createElement('div');
  host.innerHTML = metaLine(parts);
  return host.firstElementChild as HTMLElement;
};

describe('metaLine', () => {
  it('escapes each value', () => {
    const row = render(['<img src=x>']);
    expect(row.querySelector('img')).toBeNull();
    expect(row.textContent).toBe('<img src=x>');
  });

  it('puts the values side by side with nothing between them', () => {
    const cell = (text: string): string =>
      `<span class="min-w-0 max-w-full break-words">${text}</span>`;
    expect(metaLine(['a', 'b'])).toBe(`<span class="meta-line">${cell('a')}${cell('b')}</span>`);
  });
});
