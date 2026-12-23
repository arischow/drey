import type { DocNode } from './types.ts';

export const emptyDoc = (title = ''): DocNode => ({
  type: 'doc',
  content: [{ type: 'title', content: title ? [{ type: 'text', text: title }] : [] }],
});

function inlineText(node: DocNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  return (node.content ?? []).map(inlineText).join('');
}

export function titleOf(doc: DocNode): string {
  const first = doc.content?.[0];
  return first?.type === 'title' ? inlineText(first).trim() : '';
}

/** Plain text of everything under the title, one line per text block. */
export function bodyText(doc: DocNode): string {
  const lines: string[] = [];
  const visit = (node: DocNode) => {
    const children = node.content ?? [];
    if (children.some((c) => c.type === 'text' || c.type === 'hardBreak')) lines.push(inlineText(node));
    else children.forEach(visit);
  };
  (doc.content ?? []).filter((n) => n.type !== 'title').forEach(visit);
  return lines.join('\n').trim();
}

export const isBlank = (doc: DocNode): boolean => {
  if (titleOf(doc) || bodyText(doc)) return false;
  return !JSON.stringify(doc).includes('"horizontalRule"');
};
