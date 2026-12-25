// Lets AI assistants work with the cards and boards, over MCP. The assistant's app starts this program and talks to it
// through its input and output, so nothing else may be written to the output.
//
//   DREY_DATA=/some/folder node server/mcp.ts
//
// It uses the same database as drey itself, whether or not drey is open. An open page notices the changes.
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { bodyText, linkedIds } from '../shared/doc.ts';
import { extend, groupOf, roughHeight } from '../shared/layout.ts';
import type { Board, BoardContents, Card, DocNode } from '../shared/types.ts';
import { blocksToText, keepSame, linkTo, textToBlocks, textToTitle, titleToText } from './cardText.ts';
import { localDate, snippet, Store } from './store.ts';

const dataFolder = resolve(process.env.DREY_DATA ?? join(import.meta.dirname, '..', 'data'));
const COLORS = ['', 'red', 'orange', 'yellow', 'green', 'blue', 'purple'];

const INSTRUCTIONS = `drey is the user's own whiteboard app for learning and thinking. It keeps cards and boards on their computer.

- A card has a title and text. It exists on its own, and can be on any number of boards, or on none.
- A board shows cards next to each other, with connections between them that can have a label, and groups around them.
- [Title](card:ID) is a link to a card. Write links like that in a card too, with the ID of a card that exists. If the words in it are the card's title, the link follows when the title changes.
- The text of a card is Markdown: # to ### headings, lists, - [ ] to-dos, quotes, code, **bold**, *italic*, ~~strikethrough~~, <u>underline</u> and links. There are no tables, images or formulas. Something that folds is <details><summary>its line</summary>, an empty line, what's inside, an empty line, </details>. With <details open> it starts unfolded.
- The title isn't part of the text, so don't repeat it there as a heading.
- Cards work best when each is about one idea, in a few sentences. Look for cards that are already there before you make new ones, and connect or link to them.
- A new card isn't on a board until add_to_board puts it there. That also finds a place for it, so nobody has to think about positions. Use one call for all cards and connections that belong together.
- These are the user's own notes. Change or delete only what they asked for. A change to a card can't be undone.`;

/** Opened for each call, so that this always sees the data drey has now, also after a backup was put in its place. */
function open<T>(work: (store: Store) => T, changes = false): T {
  const store = new Store(dataFolder, { guest: true });
  try {
    if (changes) {
      try { store.backupIfDue(); } catch (error) { console.error('Backup failed:', error); }
    }
    return work(store);
  } finally {
    store.close();
  }
}

const answer = (...texts: string[]) => ({ content: texts.map((text) => ({ type: 'text' as const, text })) });
const list = (lines: string[]) => lines.map((line) => `- ${line}`).join('\n');
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
const plainId = (id: string) => id.trim().replace(/^card:/, '');

function cardOf(store: Store, id: string): Card {
  try {
    return store.card(plainId(id));
  } catch {
    throw new Error(`There's no card with the ID ${plainId(id)}. It may be in the trash.`);
  }
}
function boardOf(store: Store, id: string): BoardContents {
  try {
    return store.boardContents(id.trim());
  } catch {
    throw new Error(`There's no board with the ID ${id.trim()}. list_boards has them all.`);
  }
}
const linkToCard = (card: Pick<Card, 'id' | 'title'>) => linkTo(card.id, card.title);
const describeBoard = (board: Board) => `${board.name} (board ID ${board.id})`;

/** Links to nowhere would only be noticed much later, by the user. */
function checkLinks(store: Store, doc: DocNode, before: string[] = []) {
  for (const id of linkedIds(doc).filter((linked) => !before.includes(linked))) {
    try { store.card(id); } catch { throw new Error(`Nothing was saved, because it links to a card that doesn't exist or is in the trash: ${id}.`); }
  }
}

const cardId = z.string().describe('The ID of a card, with or without "card:" in front.');
const boardId = z.string().describe('The ID of a board, from list_boards.');
const reads = { readOnlyHint: true, openWorldHint: false };
const adds = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

function makeServer() {
  const server = new McpServer({ name: 'drey', version: '0.1.0' }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });

  server.registerTool('search_cards', {
    title: 'Search cards',
    description: 'Finds cards that have every one of the given words in their title or text, also as parts of longer words. Without words, it lists the cards that changed last.',
    inputSchema: z.object({
      query: z.string().default('').describe('A few words. Fewer words find more cards.'),
      limit: z.number().int().min(1).max(100).default(20),
    }),
    annotations: reads,
  }, ({ query, limit }) => open((store) => {
    const found = store.searchCards(query);
    if (!found.length) return answer(query.trim() ? 'No card has all of these words.' : 'There are no cards yet.');
    const lines = found.slice(0, limit).map((c) =>
      `${linkToCard(c)}, changed ${localDate(new Date(c.updatedAt))}${c.loose ? ', not on a board' : ''}${c.snippet && `: ${c.snippet}`}`);
    return answer(`${count(found.length, 'card')}${found.length > limit ? `, here are the first ${limit}` : ''}:\n\n${list(lines)}`);
  }));

  server.registerTool('read_cards', {
    title: 'Read cards',
    description: 'Gives the whole text of cards, the boards they are on, and the cards that link to them.',
    inputSchema: z.object({ card_ids: z.array(cardId).min(1).max(30) }),
    annotations: reads,
  }, ({ card_ids }) => open((store) => answer(...card_ids.map((id) => {
    const card = cardOf(store, id);
    const [boards, links] = [store.boardsWith(card.id), store.linksTo(card.id)];
    return [
      `Title: ${titleToText(card.doc, store.findTitle) || '(none)'}`,
      `ID: ${card.id}`,
      `Changed: ${localDate(new Date(card.updatedAt))}`,
      `On boards: ${boards.map(describeBoard).join(', ') || 'none'}`,
      ...(links.length ? [`Linked from: ${links.map(linkToCard).join(', ')}`] : []),
      '',
      blocksToText(card.doc.content!.slice(1), store.findTitle) || '(no text)',
    ].join('\n');
  }))));

  server.registerTool('create_card', {
    title: 'Create a card',
    description: 'Makes a new card. It isn\'t on any board until add_to_board puts it on one.',
    inputSchema: z.object({
      title: z.string().describe('Plain text on one line. It can have links to cards in it.'),
      text: z.string().default('').describe('Markdown, without the title.'),
    }),
    annotations: adds,
  }, ({ title, text }) => open((store) => {
    const doc: DocNode = { type: 'doc', content: [textToTitle(title, store.findTitle), ...textToBlocks(text, store.findTitle)] };
    checkLinks(store, doc);
    return answer(`Created ${linkToCard(store.createCard({ id: randomUUID(), doc }))}.`);
  }, true));

  server.registerTool('edit_card', {
    title: 'Edit a card',
    description: 'Changes the title of a card, replaces parts of its text, or adds to the end of it. Everything else in the card stays as it is. Read the card first, because the parts to replace have to be exactly as read_cards gives them.',
    inputSchema: z.object({
      card_id: cardId,
      title: z.string().optional().describe('A new title.'),
      replace: z.array(z.object({
        old: z.string().min(1).describe('A part of the text that is in it exactly once, such as a sentence.'),
        new: z.string().describe('What to put in its place. Empty to take it out.'),
      })).default([]),
      append: z.string().default('').describe('Markdown to add below the text.'),
    }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, ({ card_id, title, replace, append }) => open((store) => {
    const card = cardOf(store, card_id);
    const [oldTitle, ...before] = card.doc.content!;
    let text = blocksToText(before, store.findTitle);
    for (const part of replace) {
      const [start, ...rest] = text.split(part.old);
      if (!rest.length) throw new Error(`Nothing was changed, because this isn't in the text of the card: ${JSON.stringify(part.old)}. Read the card again, and copy the part exactly.`);
      if (rest.length > 1) throw new Error(`Nothing was changed, because this is in the text ${rest.length} times: ${JSON.stringify(part.old)}. Give more of the text around it.`);
      text = start + part.new + rest[0];
    }
    if (append.trim()) text = [text, append].filter(Boolean).join('\n\n');
    const changed = replace.length || append.trim();
    const doc: DocNode = {
      type: 'doc', content: [
        title === undefined ? oldTitle : textToTitle(title, store.findTitle),
        ...(changed ? keepSame(before, textToBlocks(text, store.findTitle), store.findTitle) : before),
      ],
    };
    if (JSON.stringify(doc) === JSON.stringify(card.doc)) return answer('That\'s what the card says already.');
    checkLinks(store, doc, linkedIds(card.doc));
    return answer(`Changed ${linkToCard(store.updateCard(card.id, { rev: card.rev, doc }))}.`);
  }, true));

  server.registerTool('delete_card', {
    title: 'Move a card to the trash',
    description: 'Moves a card to the trash and takes it off every board. Only the user can restore it, in drey. Only use this if they asked for it.',
    inputSchema: z.object({ card_id: cardId }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, ({ card_id }) => open((store) => {
    const card = cardOf(store, card_id);
    store.deleteCard(card.id);
    return answer(`Moved “${card.title || 'Untitled'}” to the trash. The user can restore it there.`);
  }, true));

  server.registerTool('list_boards', {
    title: 'List boards',
    description: 'Lists all boards.',
    inputSchema: z.object({}),
    annotations: reads,
  }, () => open((store) => {
    const boards = store.boards();
    return answer(boards.length ? list(boards.map((b) => `${describeBoard(b)}, changed ${localDate(new Date(b.updatedAt))}`)) : 'There are no boards yet.');
  }));

  server.registerTool('read_board', {
    title: 'Read a board',
    description: 'Gives the cards on a board, each with the start of its text, the groups they are in, and the connections between them. read_cards has the whole text of the cards.',
    inputSchema: z.object({ board_id: boardId }),
    annotations: reads,
  }, ({ board_id }) => open((store) => {
    const { board, cards, placements, groups, connections } = boardOf(store, board_id);
    const byId = new Map(cards.map((c) => [c.id, c]));
    const names = new Map([
      ...placements.map((p) => [p.id, linkToCard(byId.get(p.cardId)!)] as const),
      ...groups.map((g) => [g.id, `the group “${g.title || 'Untitled'}”`] as const),
    ]);
    const inOrder = placements.toSorted((a, b) => a.y - b.y || a.x - b.x);
    const color = (c: number) => (c ? ` (${COLORS[c]})` : '');
    const describe = (p: (typeof placements)[number]) => {
      const start = snippet(bodyText(byId.get(p.cardId)!.doc, store.findTitle).replaceAll('\n', ' · '), []);
      return `${names.get(p.id)}${color(p.color)}${start && `: ${start}`}`;
    };
    const parts = [
      `Board: ${describeBoard(board)}`,
      ...groups.map((g) => `In ${names.get(g.id)}${color(g.color)}:\n${list(inOrder.filter((p) => groupOf(p, groups) === g).map(describe)) || '(no cards)'}`),
      `${groups.length ? 'Other cards' : 'Cards'}:\n${list(inOrder.filter((p) => !groupOf(p, groups)).map(describe)) || '(none)'}`,
      ...(connections.length ? [`Connections:\n${list(connections.map((c) => `${names.get(c.source)} → ${names.get(c.target)}${c.label && `: ${c.label}`}`))}`] : []),
    ];
    return answer(parts.join('\n\n'));
  }));

  server.registerTool('create_board', {
    title: 'Create a board',
    description: 'Makes a new, empty board.',
    inputSchema: z.object({ name: z.string().min(1).max(200) }),
    annotations: adds,
  }, ({ name }) => open((store) => answer(`Created ${describeBoard(store.createBoard({ id: randomUUID(), name }))}.`), true));

  server.registerTool('add_to_board', {
    title: 'Add to a board',
    description: 'Puts cards on a board and draws connections between cards, each with an arrow at its end. New cards go to free places next to the ones they are connected to. What\'s on the board already stays where it is, so cards that are there can be given again.',
    inputSchema: z.object({
      board_id: boardId,
      card_ids: z.array(cardId).max(200).default([]).describe('Cards to put on the board.'),
      connections: z.array(z.object({
        from: cardId, to: cardId,
        label: z.string().max(200).optional().describe('A few words on it, such as "leads to". If these cards are connected already, this replaces the label.'),
      })).max(400).default([]).describe('Between cards that are on the board or in card_ids.'),
    }),
    annotations: adds,
  }, ({ board_id, card_ids, connections }) => open((store) => {
    const { board, cards: there, ...layout } = boardOf(store, board_id);
    const known = new Set(there.map((c) => c.id));
    const cards = [...new Set(card_ids.map(plainId))].filter((id) => !known.has(id)).map((id) => cardOf(store, id));
    for (const card of cards) known.add(card.id);
    const links = connections.map((c) => ({ ...c, from: plainId(c.from), to: plainId(c.to) }));
    for (const id of links.flatMap((l) => [l.from, l.to])) {
      if (!known.has(id)) throw new Error(`Nothing was added, because ${linkToCard(cardOf(store, id))} isn't on the board. Put it in card_ids too.`);
    }
    if (links.some((l) => l.from === l.to)) throw new Error('Nothing was added, because a card can\'t be connected to itself.');
    const sized = cards.map((c) => ({ id: c.id, h: roughHeight(c.title, bodyText(c.doc, store.findTitle)) }));
    const next = extend(layout, sized, links, randomUUID);
    if (JSON.stringify(next) === JSON.stringify(layout)) return answer('All of that is on the board already.');
    store.saveLayout(board.id, { rev: board.rev, ...next });
    const added = next.connections.length - layout.connections.length;
    return answer(`Added ${count(cards.length, 'card')} and ${count(added, 'connection')} to “${board.name}”.`);
  }, true));

  return server;
}

serveStdio(makeServer);
