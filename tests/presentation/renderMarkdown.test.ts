// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../src/presentation/util/renderMarkdown';

describe('renderMarkdown', () => {
  it('shifts headings under the card heading', () => {
    expect(renderMarkdown('# Title\n## Sub', { headingOffset: 3 })).toBe(
      '<h4>Title</h4><h5>Sub</h5>',
    );
  });

  it('renders bold, italic and inline code', () => {
    expect(renderMarkdown('a **bold** and *italic* and `code`')).toBe(
      '<p>a <strong>bold</strong> and <em>italic</em> and <code>code</code></p>',
    );
  });

  it('renders bullet lists with - and *', () => {
    expect(renderMarkdown('- one\n- two\n* three')).toBe(
      '<ul><li>one</li><li>two</li><li>three</li></ul>',
    );
  });

  it('renders ordered lists', () => {
    expect(renderMarkdown('1. first\n2. second')).toBe('<ol><li>first</li><li>second</li></ol>');
  });

  it('separates paragraphs by blank lines and keeps line breaks inside', () => {
    expect(renderMarkdown('first line\nsame paragraph\n\nnew paragraph')).toBe(
      '<p>first line<br/>same paragraph</p><p>new paragraph</p>',
    );
  });

  it('escapes HTML so injected markup is inert', () => {
    expect(renderMarkdown('<script>alert(1)</script>')).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
    );
  });

  it('does not let attributes in code spans break out', () => {
    expect(renderMarkdown('use `<img src=x onerror=alert(1)>`')).toBe(
      '<p>use <code>&lt;img src=x onerror=alert(1)&gt;</code></p>',
    );
  });

  it('mixes heading and following list', () => {
    expect(renderMarkdown('## Actions\n- do this\n- and that')).toBe(
      '<h2>Actions</h2><ul><li>do this</li><li>and that</li></ul>',
    );
  });

  it('reads an italic at the start of a line', () => {
    expect(renderMarkdown('*first* word')).toBe('<p><em>first</em> word</p>');
  });

  it.each([
    ['a heading marker with extra spaces', '#  Title', '<h1>Title</h1>'],
    ['a hash in the middle of a line', 'issue # 5 fixed', '<p>issue # 5 fixed</p>'],
    ['a heading cut by a stray carriage return', '# a\rb', '<p># a\rb</p>'],
    ['a bullet with extra spaces', '-   item', '<ul><li>item</li></ul>'],
    ['an indented number', '  3. third', '<ol><li>third</li></ol>'],
    ['a number of two digits', '10. ten', '<ol><li>ten</li></ol>'],
    ['a number with extra spaces', '1.   one', '<ol><li>one</li></ol>'],
    ['a number in the middle of a line', 'see 1. here', '<p>see 1. here</p>'],
    ['Windows line endings', 'a\r\nb\r\n\r\nc', '<p>a<br/>b</p><p>c</p>'],
    ['a line of spaces between paragraphs', 'a\n   \nb', '<p>a</p><p>b</p>'],
  ])('handles %s', (_label, markdown, html) => {
    expect(renderMarkdown(markdown)).toBe(html);
  });

  it('ends a list at the first line that is not an item', () => {
    expect(renderMarkdown('- a\n- b\ntext\n- c')).toBe(
      '<ul><li>a</li><li>b</li></ul><p>text</p><ul><li>c</li></ul>',
    );
    expect(renderMarkdown('1. a\n2. b\n- c')).toBe(
      '<ol><li>a</li><li>b</li></ol><ul><li>c</li></ul>',
    );
  });

  describe('markup in the text', () => {
    const hostile = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '<a href="javascript:alert(1)" onclick="x()">click</a>',
      '[click](javascript:alert(1))',
      '- <svg onload=alert(1)>',
      '# <iframe src="javascript:alert(1)"></iframe>',
      '1. **<b onmouseover=alert(1)>bold</b>**',
      '`<script>alert(1)</script>`',
    ];

    const render = (markdown: string): HTMLElement => {
      const host = document.createElement('div');
      host.innerHTML = renderMarkdown(markdown);
      return host;
    };

    it.each(hostile)('never becomes a script, handler or link: %s', (markdown) => {
      const host = render(markdown);
      const tags = [...host.querySelectorAll('*')].map((el) => el.tagName.toLowerCase());
      const attributes = [...host.querySelectorAll('*')].flatMap((el) => el.getAttributeNames());
      expect(
        tags.filter(
          (tag) => !['p', 'h1', 'ul', 'ol', 'li', 'strong', 'em', 'code', 'br'].includes(tag),
        ),
      ).toEqual([]);
      expect(attributes).toEqual([]);
      expect(host.innerHTML).not.toMatch(/<[^>]*\s(on\w+|href|src)=/i);
    });
  });
});
