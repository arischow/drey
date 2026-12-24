import { mapLinks, type FindTitle } from './doc.ts';
import { docToMarkdown } from './markdown.ts';
import type { Board, Card, Color, DocNode, Layout } from './types.ts';

export interface ExportData {
  cards: Card[];
  boards: (Layout & { board: Board })[];
}

function safeName(name: string): string {
  let clean = name
    .normalize('NFC')
    .replace(/[\\/:*?"<>|#^[\]\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  // Most file systems stop at 255 bytes; leave room for a suffix and extension.
  while (new TextEncoder().encode(clean).length > 200) clean = [...clean].slice(0, -1).join('');
  return clean.trim() || 'Untitled';
}

function namer() {
  const used = new Set<string>();
  return (name: string) => {
    const base = safeName(name);
    let candidate = base;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base} ${n}`;
    used.add(candidate.toLowerCase());
    return candidate;
  };
}

const color = (c: Color) => (c ? { color: String(c) } : {});

/** Returns every exported file as path → text. Boards follow the JSON Canvas 1.0 spec. `find` also knows the cards in the trash, which aren't exported. */
export function buildExport(data: ExportData, find: FindTitle): Record<string, string> {
  const files: Record<string, string> = {};
  const cardName = namer();
  const boardName = namer();
  const cards = new Map(data.cards.map((c) => [c.id, { card: c, path: `Cards/${cardName(c.title)}.md` }]));
  // All cards are in the same folder, so a link only needs the file's name.
  const toFile = (link: DocNode, text: string): DocNode => {
    const path = cards.get(String(link.attrs?.cardId))?.path;
    const href = path?.slice('Cards/'.length).replace(/[%\s]/g, encodeURIComponent);
    const marks = (link.marks ?? []).filter((m) => m.type !== 'link');
    return { type: 'text', text, marks: href ? [...marks, { type: 'link', attrs: { href } }] : marks };
  };
  for (const { card, path } of cards.values()) files[path] = docToMarkdown(mapLinks(card.id, card.doc, find, toFile));

  for (const { board, placements, groups, connections } of data.boards) {
    const placed = placements.filter((p) => cards.has(p.cardId));
    const ids = new Set([...placed, ...groups].map((n) => n.id));
    const box = (n: { x: number; y: number; w: number; h: number }) => ({
      x: Math.round(n.x), y: Math.round(n.y), width: Math.round(n.w), height: Math.round(n.h),
    });
    const canvas = {
      nodes: [
        ...groups.map((g) => ({ id: g.id, type: 'group', ...box(g), ...color(g.color), label: g.title })),
        ...placed.map((p) => {
          const { path } = cards.get(p.cardId)!;
          return { id: p.id, type: 'file', ...box(p), ...color(p.color), file: path };
        }),
      ],
      edges: connections
        .filter((c) => ids.has(c.source) && ids.has(c.target))
        .map((c) => ({
          id: c.id, fromNode: c.source, fromSide: c.sourceSide, toNode: c.target, toSide: c.targetSide,
          ...(c.label ? { label: c.label } : {}),
        })),
    };
    files[`Boards/${boardName(board.name)}.canvas`] = JSON.stringify(canvas, null, 2);
  }

  files['drey.json'] = JSON.stringify({ format: 'drey', version: 2, ...data }, null, 2);
  return files;
}
