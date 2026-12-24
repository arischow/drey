// Brings a board over from a Heptabase backup, with its cards and all the cards they lead to:
//
//   node server/heptabase.ts ~/Documents/Heptabase/Heptabase-Data-Backup-… "Name of the board" /some/folder
//
// The folder is where drey keeps its data. Cards that are already there stay as they are.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Color, Connection, DocNode, Layout, Side } from '../shared/types.ts';
import { HttpError, Store } from './store.ts';

/** `All-Data.json` in the backup: a list for every kind of thing in Heptabase. */
export type Backup = Record<string, any[]>;
export interface Imported {
  board: { id: string; name: string };
  cards: { id: string; doc: DocNode; createdAt: number; updatedAt: number }[];
  layout: Layout;
  /** What drey has no place for. */
  leftOut: string[];
}

const COLORS: Record<string, Color> = { white: 0, red: 1, orange: 2, yellow: 3, green: 4, blue: 5, purple: 6 };
// drey has no coloured words. Bold keeps them standing out.
const MARKS: Record<string, string> = { strong: 'bold', em: 'italic', underline: 'underline', strike: 'strike', code: 'code', color: 'bold' };
const SIDES: Record<Side, [number, number]> = { top: [0.5, 0], right: [1, 0.5], bottom: [0.5, 1], left: [0, 0.5] };

const text = (value: string, marks: DocNode['marks'] = []): DocNode => ({ type: 'text', text: value, ...(marks.length && { marks }) });
const node = (type: string, content: DocNode[], attrs?: DocNode['attrs']): DocNode => ({ type, ...(attrs && { attrs }), ...(content.length && { content }) });
const cardLink = (cardId: string, name: string | null = null) => node('cardLink', [], { cardId, name });
const website = (href: string, label = href) => node('paragraph', [text(label, [{ type: 'link', attrs: { href } }])]);
const isEmpty = (n?: DocNode) => n?.type === 'paragraph' && !n.content;
const plain = (n: any): string => n.text ?? (n.content ?? []).map(plain).join('');

/** Anything unknown stops the import. Leaving it out without a word would be worse. */
const unknown = (what: string, where: string): never => { throw new Error(`“${where}” has something that can’t be brought over yet: ${what}`); };

export function convert(backup: Backup, boardName: string): Imported {
  const lookup = (list: string) => {
    const items = new Map(backup[list].map((x) => [x.id, x]));
    return (id: string, where: string) => items.get(id) ?? unknown(`something missing from ${list}`, where);
  };
  const [cardOf, highlightOf, sourceOf, sectionOf, boardOf] = ['cardList', 'highlightElements', 'sources', 'sections', 'whiteBoardList'].map(lookup);
  const boards = backup.whiteBoardList.filter((b) => b.name === boardName && !b.isTrashed);
  if (boards.length !== 1) throw new Error(`There are ${boards.length} boards called “${boardName}” in this backup.`);
  const [board] = boards;

  /** Cards to bring over. It grows while they are converted, because every link adds the card it leads to. */
  const wanted = new Set<string>();
  const linkTo = (cardId: string, where: string, name?: string) => {
    cardOf(cardId, where);
    wanted.add(cardId);
    return cardLink(cardId, name);
  };

  const inline = (nodes: any[] = [], where: string): DocNode[] => nodes.map((n) => {
    switch (n.type) {
      case 'text': {
        const href = n.marks?.find((m: any) => m.type === 'link')?.attrs.href;
        const linked = href?.match(/^https:\/\/app\.heptabase\.com\/[\w-]+\/card\/([\w-]+)$/)?.[1];
        if (linked) return linkTo(linked, where, n.text);
        const names = new Set((n.marks ?? []).filter((m: any) => m.type !== 'link' && !(m.type === 'color' && !m.attrs.color))
          .map((m: any) => MARKS[m.type] ?? unknown(m.type, where)));
        // Code can't have any other formatting in drey. An address matters more than looking like code.
        if (names.has('code')) { if (href) names.delete('code'); else return text(n.text, [{ type: 'code' }]); }
        return text(n.text, [...(href ? [{ type: 'link', attrs: { href } }] : []), ...[...names].map((type) => ({ type: type as string }))]);
      }
      case 'card': return linkTo(n.attrs.cardId, where);
      case 'hard_break': return node('hardBreak', []);
      case 'date': return text(n.attrs.date);
      // Only cards can be linked to in drey, so these keep just their name.
      case 'section': return text(sectionOf(n.attrs.sectionId, where).title || 'Untitled group');
      case 'whiteboard': return text(boardOf(n.attrs.whiteboardId, where).name || 'Untitled board');
      default: return unknown(n.type, where);
    }
  });

  const blocks = (nodes: any[] = [], where: string): DocNode[] => {
    const out: DocNode[] = [];
    // Heptabase has no lists, only items next to each other.
    const bullet = (n: any) => {
      const item = node('listItem', blocks(n.content, where));
      const last = out.at(-1);
      if (last?.type === 'bulletList') last.content!.push(item);
      else out.push(node('bulletList', [item]));
    };
    for (const n of nodes) {
      switch (n.type) {
        case 'paragraph': out.push(node('paragraph', inline(n.content, where))); break;
        case 'heading': out.push(node('heading', inline(n.content, where), { level: n.attrs.level })); break;
        case 'bullet_list_item': bullet(n); break;
        case 'toggle_list_item': {
          const content = blocks(n.content, where);
          // In drey, its first line is always text or a heading.
          if (!['paragraph', 'heading'].includes(content[0]?.type)) content.unshift(node('paragraph', []));
          out.push(node('toggle', content, { folded: !!n.attrs?.folded }));
          break;
        }
        case 'image': out.push(website(n.attrs.src ?? unknown('an image file', where), 'Image')); break;
        case 'video': out.push(website(n.attrs.url ?? unknown('a video file', where))); break;
        case 'embed': {
          if (n.attrs.objectType === 'note') { out.push(node('paragraph', [linkTo(n.attrs.objectId, where)])); break; }
          if (n.attrs.objectType !== 'highlightElement') unknown(n.attrs.objectType, where);
          const highlight = highlightOf(n.attrs.objectId, where);
          out.push(quote(highlight, where), ...blocks(highlight.note.content, where).filter((b) => !isEmpty(b)));
          break;
        }
        default: unknown(n.type, where);
      }
    }
    return out;
  };

  /** A highlight from a book, and where it is from, unless the card is about that book. */
  const quote = (highlight: any, where: string, about = where): DocNode => {
    const { title, subtitle } = sourceOf(highlight.sourceId, where);
    return node('blockquote', [
      ...blocks(highlight.highlight.content, where),
      ...(title === about ? [] : [node('paragraph', [text(`— ${[subtitle, title].filter(Boolean).join(', ')}`)])]),
    ]);
  };

  /** The first line is the title. It has no formatting. */
  const titled = (first: any, rest: DocNode[], where: string): DocNode => {
    const body = [...rest];
    while (isEmpty(body.at(-1))) body.pop();
    const title = inline(first?.content, where).map((n) => (n.type === 'cardLink' ? n : text(n.text ?? ' ')));
    return node('doc', [node('title', title), ...body]);
  };

  const cards: Imported['cards'] = [];
  const add = (from: any, doc: DocNode) => cards.push({ id: from.id, doc, createdAt: Date.parse(from.createdTime), updatedAt: Date.parse(from.lastEditedTime) });
  const here = (list: string) => backup[list].filter((x) => x.whiteboardId === board.id);
  const placements = here('cardInstances').map((p) => {
    wanted.add(p.cardId);
    return { ...place(p), cardId: p.cardId as string };
  });

  // drey only has cards on a board. The text and the highlights that lie next to them in Heptabase become cards too.
  for (const element of here('textElements')) {
    add(element, titled(undefined, blocks(JSON.parse(element.content).content, board.name), board.name));
    placements.push({ ...place(element), fit: true, cardId: element.id });
  }
  for (const element of here('highlightElementInstances')) {
    const highlight = highlightOf(element.highlightElementId, board.name);
    const [note, ...more] = highlight.note.content;
    add(highlight, titled(note, [quote(highlight, board.name, ''), ...blocks(more, board.name)], board.name));
    placements.push({ ...place(element), cardId: highlight.id });
  }
  const known = new Set(['cardInstances', 'textElements', 'highlightElementInstances', 'sections', 'connections', 'whiteboardInstances']);
  for (const [list, items] of Object.entries(backup)) {
    if (Array.isArray(items) && !known.has(list) && items.some((x) => x.whiteboardId === board.id)) unknown(list, board.name);
  }
  if (backup.whiteboardInstances.some((x) => x.containerId === board.id)) unknown('a board inside it', board.name);

  for (const cardId of wanted) {
    const card = cardOf(cardId, board.name);
    let [first, ...rest] = JSON.parse(card.content).content;
    // A card can also start with a list. The words of its first item are the title then, as in Heptabase.
    while (first.type.endsWith('_list_item')) [first, ...rest] = [...first.content, ...rest];
    if (!['heading', 'paragraph'].includes(first.type)) unknown(`a first line that is a ${first.type}`, card.title);
    add(card, titled(first, blocks(rest, card.title), card.title));
  }

  const groups = here('sections').map((s) => ({ id: s.id, title: s.title, ...box(s), color: COLORS[s.color] ?? unknown(s.color, board.name) }));
  const boxes = new Map([...placements, ...groups].map((b) => [b.id as string, b]));
  const connections = here('connections').map((c): Connection => {
    if (c.beginStyle !== 'none' && c.endStyle !== 'none') unknown('a line with an arrow at both ends', board.name);
    const ends = [{ id: c.beginId, side: c.beginPos }, { id: c.endId, side: c.endPos }];
    // In drey the arrow is always at the target.
    const [source, target] = c.beginStyle === 'none' ? ends : ends.reverse();
    const [from, to] = [source, target].map(({ id }) => boxes.get(id) ?? unknown('a line to nowhere', board.name));
    const [sourceSide, targetSide] = closestSides(from, source.side, to, target.side);
    return { id: c.id, source: source.id, target: target.id, sourceSide, targetSide, label: plain(JSON.parse(c.description)) };
  });

  const tags = new Map(backup.tagList.map((t) => [t.id, t.name]));
  const properties = new Map(backup.properties.map((p) => [p.id, p.name]));
  const leftOut = [...wanted].flatMap((id) => {
    const names = [
      ...backup.cardTagList.filter((t) => t.cardId === id).map((t) => `the tag “${tags.get(t.tagId)}”`),
      ...backup.objectPropertyRelations.filter((p) => p.objectId === id).map((p) => `the property “${properties.get(p.propertyId)}”`),
    ];
    return names.length ? [`${cardOf(id, '').title}: ${names.join(', ')}`] : [];
  });
  return { board: { id: board.id, name: board.name }, cards, layout: { placements, groups, connections }, leftOut };
}

type Box = Pick<Layout['groups'][number], 'x' | 'y' | 'w' | 'h'>;
const box = (b: any): Box => ({ x: b.x, y: b.y, w: b.width, h: b.height });
const place = (p: any) => ({ id: p.id as string, ...box(p), fit: !!p.isAutoHeight, color: COLORS[p.color ?? 'white'] ?? unknown(p.color, 'A card') });

/** Heptabase picks a side by itself when it says “auto”. Here it's the pair with the shortest way between them. */
function closestSides(from: Box, fromSide: string, to: Box, toSide: string): [Side, Side] {
  const options = (side: string) => (side === 'auto' ? Object.keys(SIDES) : [side]) as Side[];
  const at = (b: Box, side: Side) => [b.x + b.w * SIDES[side][0], b.y + b.h * SIDES[side][1]];
  const far = (a: Side, b: Side) => Math.hypot(at(from, a)[0] - at(to, b)[0], at(from, a)[1] - at(to, b)[1]);
  return options(fromSide).flatMap((a) => options(toSide).map((b): [Side, Side] => [a, b])).reduce((best, next) => (far(...next) < far(...best) ? next : best));
}

/** Puts it all into drey. Returns how many cards were there already. */
export function save(store: Store, { board, cards, layout }: Imported): number {
  if ([...store.boards(), ...store.trash()].some((b) => b.id === board.id)) throw new Error(`“${board.name}” is already in drey, or in its trash.`);
  let already = 0;
  for (const { id, doc, ...dates } of cards) {
    try {
      store.createCard({ id, doc }, dates);
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 409)) throw error;
      already++;
    }
  }
  store.saveLayout(board.id, { rev: store.createBoard(board).rev, ...layout });
  return already;
}

if (import.meta.main) {
  const [folder, name, data] = process.argv.slice(2);
  if (!data) throw new Error('It needs the folder of the backup, the name of a board, and the folder where drey keeps its data.');
  const imported = convert(JSON.parse(readFileSync(join(folder, 'All-Data.json'), 'utf8')), name);
  const store = new Store(data);
  if (!store.isNew) store.backupNow();
  const already = save(store, imported);
  store.close();
  const { cards, layout, leftOut } = imported;
  console.log(`Brought over “${name}”: ${layout.placements.length} cards on the board and ${cards.length - layout.placements.length} more that they lead to, `
    + `${layout.groups.length} groups, ${layout.connections.length} lines.${already ? ` ${already} cards were already in drey and stayed as they are.` : ''}`);
  for (const what of leftOut) console.log(`Left out from ${what}`);
}
