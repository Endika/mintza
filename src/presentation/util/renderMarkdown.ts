import { escapeHtml } from './escapeHtml';

const renderInline = (text: string): string => {
  let html = escapeHtml(text);
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  return html;
};

const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const BULLET_RE = /^\s*[-*]\s+/;
const ORDERED_RE = /^\s*\d+\.\s+/;

export interface RenderMarkdownOptions {
  readonly headingOffset?: number;
}

const isBlockStart = (line: string): boolean =>
  line.trim() === '' || HEADING_RE.test(line) || BULLET_RE.test(line) || ORDERED_RE.test(line);

/** Takes the lines from the front of the queue for as long as they match. */
const takeWhile = (pending: string[], matches: (line: string) => boolean): string[] => {
  const taken: string[] = [];
  for (let next = pending.at(-1); next !== undefined && matches(next); next = pending.at(-1)) {
    taken.push(next);
    pending.pop();
  }
  return taken;
};

const renderList = (tag: 'ul' | 'ol', lines: readonly string[], marker: RegExp): string =>
  `<${tag}>${lines.map((l) => `<li>${renderInline(l.replace(marker, ''))}</li>`).join('')}</${tag}>`;

const renderBlock = (line: string, pending: string[], offset: number): string => {
  if (line.trim() === '') return '';
  const heading = HEADING_RE.exec(line) as [string, string, string] | null;
  if (heading) {
    const level = Math.min(6, heading[1].length + offset);
    return `<h${level}>${renderInline(heading[2])}</h${level}>`;
  }
  if (BULLET_RE.test(line)) {
    return renderList('ul', [line, ...takeWhile(pending, (l) => BULLET_RE.test(l))], BULLET_RE);
  }
  if (ORDERED_RE.test(line)) {
    return renderList('ol', [line, ...takeWhile(pending, (l) => ORDERED_RE.test(l))], ORDERED_RE);
  }
  const paragraph = [line, ...takeWhile(pending, (l) => !isBlockStart(l))];
  return `<p>${paragraph.map(renderInline).join('<br/>')}</p>`;
};

export const renderMarkdown = (markdown: string, opts: RenderMarkdownOptions = {}): string => {
  const offset = opts.headingOffset ?? 0;
  const pending = markdown.replace(/\r\n/g, '\n').split('\n').reverse();
  const blocks: string[] = [];
  for (let line = pending.pop(); line !== undefined; line = pending.pop()) {
    blocks.push(renderBlock(line, pending, offset));
  }
  return blocks.join('');
};
