import type { DocNode } from './types.ts';

export const emptyDoc = (title = ''): DocNode => ({
  type: 'doc',
  content: [{ type: 'title', content: title ? [{ type: 'text', text: title }] : [] }],
});

/** Finds a card's title line, which can itself contain links to other cards. */
export type FindTitle = (cardId: string) => DocNode | undefined;

export const titleLine = (doc: DocNode): DocNode | undefined => (doc.content?.[0]?.type === 'title' ? doc.content[0] : undefined);

/**
 * What a link to a card shows: the name it was given, or else the card's current title.
 * `within` lists the cards whose titles are being worked out. A link back to one of them is left out, or titles that link to each other would never end.
 * `budget` keeps a tangle of such titles from taking forever.
 */
export function linkText(link: DocNode, find: FindTitle, within: string[] = [], budget = { links: 200 }): string {
  if (link.attrs?.name) return String(link.attrs.name);
  const cardId = String(link.attrs?.cardId);
  if (within.includes(cardId) || budget.links-- <= 0) return '';
  const title = find(cardId);
  return (title && inlineText(title, find, [...within, cardId], budget).trim()) || 'Untitled';
}

function inlineText(node: DocNode, find: FindTitle, within?: string[], budget?: { links: number }): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'cardLink') return linkText(node, find, within, budget);
  return (node.content ?? []).map((n) => inlineText(n, find, within, budget)).join('');
}

export function titleOf(cardId: string, doc: DocNode, find: FindTitle): string {
  const title = titleLine(doc);
  return title ? inlineText(title, find, [cardId], { links: 200 }).trim() : '';
}

/** Plain text of everything under the title, one line per text block. */
export function bodyText(doc: DocNode, find: FindTitle): string {
  const lines: string[] = [];
  const visit = (node: DocNode) => {
    const children = node.content ?? [];
    if (children.some((c) => c.type === 'text' || c.type === 'hardBreak' || c.type === 'cardLink')) lines.push(inlineText(node, find));
    else children.forEach(visit);
  };
  (doc.content ?? []).filter((n) => n.type !== 'title').forEach(visit);
  return lines.join('\n').trim();
}

export const isBlank = (node: DocNode): boolean => {
  if (node.type === 'text') return !node.text?.trim();
  if (node.type === 'horizontalRule' || node.type === 'cardLink') return false;
  return (node.content ?? []).every(isBlank);
};

/** Replaces every link to a card. `text` is what the link shows where it stands. */
export function mapLinks(cardId: string, doc: DocNode, find: FindTitle, change: (link: DocNode, text: string) => DocNode): DocNode {
  const visit = (node: DocNode, within: string[]): DocNode => {
    if (node.type === 'cardLink') return change(node, linkText(node, find, within));
    return node.content ? { ...node, content: node.content.map((n) => visit(n, node.type === 'title' ? [cardId] : within)) } : node;
  };
  return visit(doc, []);
}

const linkCache = new WeakMap<DocNode, string[]>();
/** The cards that a card links to. */
export function linkedIds(doc: DocNode): string[] {
  let ids = linkCache.get(doc);
  if (!ids) {
    const found = new Set<string>();
    const visit = (node: DocNode) => {
      if (node.type === 'cardLink') found.add(String(node.attrs?.cardId));
      node.content?.forEach(visit);
    };
    visit(doc);
    linkCache.set(doc, ids = [...found]);
  }
  return ids;
}
