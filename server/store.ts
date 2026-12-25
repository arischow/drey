import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { bodyText, isBlank, linkedIds, mapLinks, titleLine, titleOf, type FindTitle } from '../shared/doc.ts';
import type { ExportData } from '../shared/export.ts';
import type {
  BackupInfo, Board, BoardContents, Card, CardSummary, Color, Connection, DocNode, Group, Layout, LinkedCard, Placement, Side, TrashItem,
} from '../shared/types.ts';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const SCHEMA_VERSION = 2;
const SCHEMA = `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE cards (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, doc TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
  ) STRICT;
  CREATE VIRTUAL TABLE cards_fts USING fts5(card_id UNINDEXED, title, body, tokenize = 'trigram');
  CREATE TABLE boards (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER
  ) STRICT;
  CREATE TABLE placements (
    id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL, fit INTEGER NOT NULL, z INTEGER NOT NULL,
    color INTEGER NOT NULL DEFAULT 0,
    UNIQUE (board_id, card_id)
  ) STRICT;
  CREATE INDEX placements_card ON placements(card_id);
  CREATE TABLE groups (
    id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE, title TEXT NOT NULL,
    x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL, color INTEGER NOT NULL, z INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE connections (
    id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    source TEXT NOT NULL, target TEXT NOT NULL, source_side TEXT NOT NULL, target_side TEXT NOT NULL, label TEXT NOT NULL
  ) STRICT;
`;

/** Changes that bring data saved by an older version up to date, by the version they start from. */
const UPGRADES: Record<number, string> = {
  // Colour moved from the card itself to its place on each board.
  1: `
    ALTER TABLE placements ADD COLUMN color INTEGER NOT NULL DEFAULT 0;
    UPDATE placements SET color = (SELECT color FROM cards WHERE cards.id = placements.card_id);
    ALTER TABLE cards DROP COLUMN color;
  `,
};

type Row = Record<string, SQLInputValue>;
const SIDES = new Set(['top', 'right', 'bottom', 'left']);

/* Input checks: everything that arrives over HTTP passes through these. */
const bad = (what: string): never => { throw new HttpError(400, `Invalid ${what}`); };
const id = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : bad('id'));
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : bad('number'));
const size = (v: unknown) => (num(v) > 0 ? (v as number) : bad('size'));
const str = (v: unknown, max = 2000) => (typeof v === 'string' && v.length <= max ? v : bad('text'));
const col = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 6 ? (v as Color) : bad('colour'));
const side = (v: unknown) => (SIDES.has(v as string) ? (v as Side) : bad('side'));
const list = (v: unknown): any[] => (Array.isArray(v) ? v : bad('list'));
/** What a card says, without what is folded in it. */
const said = (doc: DocNode) => JSON.stringify(doc, (key, value) => (key === 'folded' ? undefined : value));
const document = (v: unknown): DocNode => {
  const doc = v as DocNode;
  return doc?.type === 'doc' && doc.content?.[0]?.type === 'title' ? doc : bad('document');
};

export function parseLayout(input: any): Layout {
  return {
    placements: list(input?.placements).map((p) => ({
      id: id(p.id), cardId: id(p.cardId), x: num(p.x), y: num(p.y), w: size(p.w), h: size(p.h), fit: !!p.fit, color: col(p.color),
    })),
    groups: list(input?.groups).map((g) => ({
      id: id(g.id), title: str(g.title), x: num(g.x), y: num(g.y), w: size(g.w), h: size(g.h), color: col(g.color),
    })),
    connections: list(input?.connections).map((c) => ({
      id: id(c.id), source: id(c.source), target: id(c.target),
      sourceSide: side(c.sourceSide), targetSide: side(c.targetSide), label: str(c.label),
    })),
  };
}

const toCard = (r: Row): Card => ({
  id: r.id as string, title: r.title as string, doc: JSON.parse(r.doc as string),
  rev: r.rev as number, createdAt: r.created_at as number, updatedAt: r.updated_at as number,
});
const toBoard = (r: Row): Board => ({
  id: r.id as string, name: r.name as string, rev: r.rev as number,
  createdAt: r.created_at as number, updatedAt: r.updated_at as number,
});

export class Store {
  private db: DatabaseSync;
  readonly isNew: boolean;
  readonly backupFolder: string;

  /** With `guest`, it only opens data that drey itself has made ready, because an older drey may have it open right now. */
  constructor(dataFolder: string, { guest = false } = {}) {
    const file = join(dataFolder, 'drey.db');
    const notReady = `Open drey once first, so that it can get its data ready. It’s expected in ${dataFolder}.`;
    if (guest && !existsSync(file)) throw new Error(notReady);
    this.backupFolder = join(dataFolder, 'backups');
    mkdirSync(this.backupFolder, { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA busy_timeout = 3000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
    const version = this.db.prepare('PRAGMA user_version').get()!.user_version as number;
    if (version > SCHEMA_VERSION) throw new Error('This data was saved by a newer version of drey.');
    if (guest && version < SCHEMA_VERSION) throw new Error(notReady);
    this.isNew = version === 0;
    if (this.isNew) {
      this.transaction(() => {
        this.db.exec(SCHEMA);
        this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      });
    } else if (version < SCHEMA_VERSION) {
      this.backupNow();
      this.transaction(() => {
        for (let v = version; v < SCHEMA_VERSION; v++) this.db.exec(UPGRADES[v]);
        this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      });
    }
  }

  close() {
    this.db.close();
  }

  private readonly opened = Date.now();
  /** Changes when another program, such as server/mcp.ts, has changed something. */
  version(): string {
    return `${this.opened}-${this.get('PRAGMA data_version')!.data_version}`;
  }

  private all(sql: string, ...args: SQLInputValue[]) { return this.db.prepare(sql).all(...args) as Row[]; }
  private get(sql: string, ...args: SQLInputValue[]) { return this.db.prepare(sql).get(...args) as Row | undefined; }
  private run(sql: string, ...args: SQLInputValue[]) { return this.db.prepare(sql).run(...args); }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** A transaction that also records when the data last changed, so backups know if they are due. */
  private write<T>(work: (now: number) => T): T {
    return this.transaction(() => {
      const now = Date.now();
      this.run("INSERT INTO meta VALUES ('changed_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(now));
      return work(now);
    });
  }

  /* ---------- Cards ---------- */

  card(cardId: string): Card {
    const row = this.get('SELECT * FROM cards WHERE id = ? AND deleted_at IS NULL', cardId);
    if (!row) throw new HttpError(404, 'Card not found');
    return toCard(row);
  }

  private index(card: { id: string; title: string; body: string }) {
    this.run('DELETE FROM cards_fts WHERE card_id = ?', card.id);
    this.run('INSERT INTO cards_fts (card_id, title, body) VALUES (?, ?, ?)', card.id, card.title, card.body);
  }

  /** `dates` is for cards that were first written somewhere else. */
  createCard(input: any, dates?: { createdAt: number; updatedAt: number }): Card {
    const cardId = id(input?.id);
    const doc = document(input.doc);
    return this.write((now) => {
      const title = titleOf(cardId, doc, this.findTitle);
      const body = bodyText(doc, this.findTitle);
      if (this.get('SELECT 1 FROM cards WHERE id = ?', cardId)) throw new HttpError(409, 'Card already exists');
      this.run(
        'INSERT INTO cards (id, title, body, doc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        cardId, title, body, JSON.stringify(doc), dates?.createdAt ?? now, dates?.updatedAt ?? now,
      );
      this.index({ id: cardId, title, body });
      this.renameLinks(cardId);
      return this.card(cardId);
    });
  }

  updateCard(cardId: string, input: any): Card {
    return this.write((now) => {
      const current = this.card(cardId);
      if (input?.rev !== current.rev) throw new HttpError(409, 'Card was changed somewhere else');
      const doc = document(input.doc);
      const title = titleOf(cardId, doc, this.findTitle);
      const body = bodyText(doc, this.findTitle);
      this.run(
        'UPDATE cards SET title = ?, body = ?, doc = ?, rev = rev + 1, updated_at = ? WHERE id = ?',
        title, body, JSON.stringify(doc),
        // Folding something to read it isn't a change that brings the card to the top of the list.
        said(doc) === said(current.doc) ? current.updatedAt : now, cardId,
      );
      this.index({ id: cardId, title, body });
      if (title !== current.title) this.renameLinks(cardId);
      return this.card(cardId);
    });
  }

  /* ---------- Links between cards ---------- */

  /** Also finds cards in the trash, so a link to one keeps its title. */
  readonly findTitle: FindTitle = (cardId) => {
    const row = this.get('SELECT doc FROM cards WHERE id = ?', cardId);
    return row && titleLine(JSON.parse(row.doc as string));
  };

  private linkingTo(cardId: string): Row[] {
    return this.all('SELECT * FROM cards WHERE instr(doc, ?) > 0 ORDER BY updated_at DESC', `"cardId":"${cardId}"`)
      // The search above is only a quick first pass over the saved text.
      .filter((r) => linkedIds(JSON.parse(r.doc as string)).includes(cardId));
  }

  /** The title and searchable text of a card include the titles it links to, so they follow when one of those changes. */
  private renameLinks(cardId: string) {
    for (const row of this.linkingTo(cardId)) {
      const linking = row.id as string;
      const doc = JSON.parse(row.doc as string);
      const title = titleOf(linking, doc, this.findTitle);
      const body = bodyText(doc, this.findTitle);
      if (title === row.title && body === row.body) continue;
      this.run('UPDATE cards SET title = ?, body = ? WHERE id = ?', title, body, linking);
      if (row.deleted_at === null) this.index({ id: linking, title, body });
      // Ends even when titles link in a circle, because the second time around nothing changes.
      if (title !== row.title) this.renameLinks(linking);
    }
  }

  linksTo(cardId: string): Pick<Card, 'id' | 'title'>[] {
    return this.linkingTo(cardId).filter((r) => r.deleted_at === null && r.id !== cardId)
      .map((r) => ({ id: r.id as string, title: r.title as string }));
  }

  /** Every card that some card links to, so that any link can show its title. */
  linkedCards(): LinkedCard[] {
    const ids = new Set(this.all(`SELECT doc FROM cards WHERE instr(doc, '"cardLink"') > 0`).flatMap((r) => linkedIds(JSON.parse(r.doc as string))));
    return [...ids].flatMap((cardId) => {
      const row = this.get('SELECT doc, deleted_at FROM cards WHERE id = ?', cardId);
      const title = row && titleLine(JSON.parse(row.doc as string));
      return title ? [{ id: cardId, title, inTrash: row.deleted_at !== null }] : [];
    });
  }

  /** Moves a card to the trash. Its positions on boards are kept so that restoring brings them back. */
  deleteCard(cardId: string) {
    this.write((now) => {
      const card = this.card(cardId);
      if (isBlank(card.doc)) this.run('DELETE FROM cards WHERE id = ?', cardId);
      else this.run('UPDATE cards SET deleted_at = ? WHERE id = ?', now, cardId);
      this.run('DELETE FROM cards_fts WHERE card_id = ?', cardId);
    });
  }

  /** Deletes the empty cards that aren't on a board. Nothing is in them, so they don't go to the trash. Returns which ones they were. */
  deleteEmptyCards(): string[] {
    return this.write(() => {
      const ids = this.searchCards('').filter((c) => c.empty && c.loose).map((c) => c.id);
      for (const cardId of ids) {
        this.run('DELETE FROM cards WHERE id = ?', cardId);
        this.run('DELETE FROM cards_fts WHERE card_id = ?', cardId);
      }
      return ids;
    });
  }

  /**
   * Finds cards, newest first when there is nothing to search for. The first `withText` results include their full text,
   * and so do the first `withText` of those without a board, because the gallery can show only them.
   */
  searchCards(query: string, withText = 0): CardSummary[] {
    const terms = query.trim().split(/\s+/).filter(Boolean).slice(0, 12);
    let rows: Row[];
    if (!terms.length) {
      rows = this.all('SELECT * FROM cards WHERE deleted_at IS NULL ORDER BY updated_at DESC');
    } else if (terms.every((t) => [...t].length >= 3)) {
      const match = terms.map((t) => `"${t.replaceAll('"', '""')}"`).join(' ');
      rows = this.all(
        `SELECT c.* FROM cards_fts f JOIN cards c ON c.id = f.card_id
         WHERE cards_fts MATCH ? AND c.deleted_at IS NULL ORDER BY bm25(cards_fts, 0, 10, 1), c.updated_at DESC`, match,
      );
    } else {
      // The trigram index needs three characters, which many Chinese and Japanese words don't have.
      const like = terms.map((t) => `%${t.replace(/[\\%_]/g, '\\$&')}%`);
      rows = this.all(
        `SELECT * FROM cards WHERE deleted_at IS NULL
         ${terms.map(() => "AND (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')").join(' ')}
         ORDER BY title LIKE ? ESCAPE '\\' DESC, updated_at DESC`,
        ...like.flatMap((l) => [l, l]), like[0],
      );
    }
    const onBoards = new Set(this.all(
      'SELECT DISTINCT p.card_id FROM placements p JOIN boards b ON b.id = p.board_id WHERE b.deleted_at IS NULL',
    ).map((r) => r.card_id));
    const withDoc = new Set([...rows.slice(0, withText), ...rows.filter((r) => !onBoards.has(r.id)).slice(0, withText)]);
    return rows.map((r) => ({
      id: r.id as string, title: r.title as string, rev: r.rev as number, updatedAt: r.updated_at as number,
      snippet: snippet(r.body as string, terms),
      loose: !onBoards.has(r.id), empty: !r.title && !r.body && isBlank(JSON.parse(r.doc as string)),
      ...(withDoc.has(r) ? { doc: JSON.parse(r.doc as string) } : {}),
    }));
  }

  /* ---------- Boards ---------- */

  boards(): Board[] {
    return this.all('SELECT * FROM boards WHERE deleted_at IS NULL ORDER BY created_at').map(toBoard);
  }

  boardsWith(cardId: string): Board[] {
    return this.all(
      `SELECT b.* FROM boards b JOIN placements p ON p.board_id = b.id
       WHERE p.card_id = ? AND b.deleted_at IS NULL ORDER BY b.created_at`, cardId,
    ).map(toBoard);
  }

  private board(boardId: string): Board {
    const row = this.get('SELECT * FROM boards WHERE id = ? AND deleted_at IS NULL', boardId);
    if (!row) throw new HttpError(404, 'Board not found');
    return toBoard(row);
  }

  createBoard(input: any): Board {
    const boardId = id(input?.id);
    const name = str(input.name, 200).trim() || 'Untitled board';
    return this.write((now) => {
      this.run('INSERT INTO boards (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', boardId, name, now, now);
      return this.board(boardId);
    });
  }

  renameBoard(boardId: string, input: any): Board {
    const name = str(input?.name, 200).trim() || 'Untitled board';
    return this.write(() => {
      this.board(boardId);
      this.run('UPDATE boards SET name = ? WHERE id = ?', name, boardId);
      return this.board(boardId);
    });
  }

  deleteBoard(boardId: string) {
    this.write((now) => {
      this.board(boardId);
      this.run('UPDATE boards SET deleted_at = ? WHERE id = ?', now, boardId);
    });
  }

  private layout(boardId: string): Layout {
    const placements = this.all(
      `SELECT p.* FROM placements p JOIN cards c ON c.id = p.card_id
       WHERE p.board_id = ? AND c.deleted_at IS NULL ORDER BY p.z`, boardId,
    ).map((r): Placement => ({
      id: r.id as string, cardId: r.card_id as string, x: r.x as number, y: r.y as number,
      w: r.w as number, h: r.h as number, fit: !!r.fit, color: r.color as Color,
    }));
    const groups = this.all('SELECT * FROM groups WHERE board_id = ? ORDER BY z', boardId).map((r): Group => ({
      id: r.id as string, title: r.title as string, x: r.x as number, y: r.y as number,
      w: r.w as number, h: r.h as number, color: r.color as Color,
    }));
    const visible = new Set([...placements, ...groups].map((n) => n.id));
    const connections = this.all('SELECT * FROM connections WHERE board_id = ?', boardId)
      .map((r): Connection => ({
        id: r.id as string, source: r.source as string, target: r.target as string,
        sourceSide: r.source_side as Side, targetSide: r.target_side as Side, label: r.label as string,
      }))
      .filter((c) => visible.has(c.source) && visible.has(c.target));
    return { placements, groups, connections };
  }

  boardContents(boardId: string): BoardContents {
    const board = this.board(boardId);
    const cards = this.all(
      `SELECT c.* FROM cards c JOIN placements p ON p.card_id = c.id
       WHERE p.board_id = ? AND c.deleted_at IS NULL`, boardId,
    ).map(toCard);
    return { board, cards, ...this.layout(boardId) };
  }

  /** Replaces a board's layout. Anything belonging to a card in the trash is left alone. */
  saveLayout(boardId: string, input: any): Board {
    const { placements, groups, connections } = parseLayout(input);
    return this.write((now) => {
      const board = this.board(boardId);
      if (input.rev !== board.rev) throw new HttpError(409, 'Board was changed somewhere else');
      const hidden = `SELECT p.id FROM placements p JOIN cards c ON c.id = p.card_id
                      WHERE p.board_id = ?1 AND c.deleted_at IS NOT NULL`;
      this.run(
        `DELETE FROM connections WHERE board_id = ?1 AND source NOT IN (${hidden}) AND target NOT IN (${hidden})`, boardId,
      );
      this.run(`DELETE FROM placements WHERE board_id = ?1 AND id NOT IN (${hidden})`, boardId);
      this.run('DELETE FROM groups WHERE board_id = ?', boardId);

      const known = new Set<string>();
      placements.forEach((p, z) => {
        // A card may have been deleted in another window a moment ago; skip it instead of failing the save.
        if (!this.get('SELECT 1 FROM cards WHERE id = ? AND deleted_at IS NULL', p.cardId)) return;
        this.run(
          'INSERT INTO placements (id, board_id, card_id, x, y, w, h, fit, z, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          p.id, boardId, p.cardId, p.x, p.y, p.w, p.h, +p.fit, z, p.color,
        );
        known.add(p.id);
      });
      groups.forEach((g, z) => {
        this.run('INSERT INTO groups VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', g.id, boardId, g.title, g.x, g.y, g.w, g.h, g.color, z);
        known.add(g.id);
      });
      for (const c of connections) {
        if (!known.has(c.source) || !known.has(c.target)) continue;
        this.run('INSERT INTO connections VALUES (?, ?, ?, ?, ?, ?, ?)', c.id, boardId, c.source, c.target, c.sourceSide, c.targetSide, c.label);
      }
      this.run('UPDATE boards SET rev = rev + 1, updated_at = ? WHERE id = ?', now, boardId);
      return this.board(boardId);
    });
  }

  /* ---------- Trash ---------- */

  trash(): TrashItem[] {
    return this.all(
      `SELECT 'card' AS kind, id, title, body, 0 AS cards, deleted_at FROM cards WHERE deleted_at IS NOT NULL
       UNION ALL SELECT 'board', id, name, '',
         (SELECT count(*) FROM placements p JOIN cards c ON c.id = p.card_id WHERE p.board_id = boards.id AND c.deleted_at IS NULL),
         deleted_at FROM boards WHERE deleted_at IS NOT NULL
       ORDER BY deleted_at DESC`,
    ).map((r) => ({
      kind: r.kind, id: r.id, title: r.title, deletedAt: r.deleted_at, snippet: snippet(r.body as string, []), cards: r.cards,
    }) as TrashItem);
  }

  restore(kind: string, itemId: string) {
    this.write(() => {
      const table = kind === 'card' ? 'cards' : kind === 'board' ? 'boards' : bad('kind');
      const { changes } = this.run(`UPDATE ${table} SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL`, itemId);
      if (!changes) throw new HttpError(404, 'Not in the trash');
      if (kind === 'card') {
        const row = this.get('SELECT id, title, body FROM cards WHERE id = ?', itemId)!;
        this.index({ id: itemId, title: row.title as string, body: row.body as string });
      }
    });
  }

  /** Deletes things that are in the trash for good. Returns the cards that changed with it, because they link to a deleted one. */
  deleteForGood(input: any): { changed: string[] } {
    const wanted = new Set(list(input?.items).map((i) => `${i?.kind} ${id(i?.id)}`));
    return this.write(() => {
      const items = this.trash().filter((i) => wanted.has(`${i.kind} ${i.id}`));
      if (!items.length) throw new HttpError(404, 'Not in the trash');
      const cards = items.filter((i) => i.kind === 'card').map((i) => i.id);
      const changed = this.nameLinks(new Set(cards));
      for (const cardId of cards) {
        const places = 'SELECT id FROM placements WHERE card_id = ?1';
        this.run(`DELETE FROM connections WHERE source IN (${places}) OR target IN (${places})`, cardId);
        this.run('DELETE FROM cards WHERE id = ?', cardId);
      }
      for (const { kind, id: boardId } of items) if (kind === 'board') this.run('DELETE FROM boards WHERE id = ?', boardId);
      return { changed };
    });
  }

  /** Gives links to these cards the title they show as a name of their own, so the text around them still makes sense without the cards. */
  private nameLinks(cards: Set<string>): string[] {
    if (!cards.size) return [];
    return this.all(`SELECT id, doc FROM cards WHERE instr(doc, '"cardLink"') > 0`).flatMap((row) => {
      const cardId = row.id as string;
      const doc = JSON.parse(row.doc as string);
      if (cards.has(cardId) || !linkedIds(doc).some((linked) => cards.has(linked))) return [];
      const named = JSON.stringify(mapLinks(cardId, doc, this.findTitle, (link, text) =>
        (cards.has(String(link.attrs?.cardId)) && !link.attrs?.name ? { ...link, attrs: { ...link.attrs, name: text || null } } : link)));
      if (named === row.doc) return [];
      // It says the same as before, so its title, the search and its place in the list stay as they are.
      this.run('UPDATE cards SET doc = ?, rev = rev + 1 WHERE id = ?', named, cardId);
      return [cardId];
    });
  }

  /* ---------- Export and backups ---------- */

  exportData(): ExportData {
    return {
      cards: this.all('SELECT * FROM cards WHERE deleted_at IS NULL ORDER BY created_at').map(toCard),
      boards: this.boards().map((board) => ({ board, ...this.layout(board.id) })),
    };
  }

  backups(): BackupInfo {
    const files = readdirSync(this.backupFolder)
      .filter((name) => /^drey-.*\.db$/.test(name))
      .map((name) => {
        const s = statSync(join(this.backupFolder, name));
        return { name, size: s.size, createdAt: s.mtimeMs };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
    return { folder: this.backupFolder, files };
  }

  private backupTo(name: string) {
    const target = join(this.backupFolder, name);
    const partial = `${target}.partial`;
    rmSync(partial, { force: true });
    this.run('VACUUM INTO ?', partial);
    renameSync(partial, target);
  }

  backupNow(now = new Date()) {
    this.backupTo(`drey-${localDate(now)}-${now.toTimeString().slice(0, 8).replaceAll(':', '')}.db`);
  }

  /** At most one automatic copy a day, only when something changed. Keeps the newest 14; manual copies are never removed. */
  backupIfDue(now = new Date(), keep = 14): boolean {
    const name = `drey-${localDate(now)}.db`;
    const { files } = this.backups();
    const changedAt = Number(this.get("SELECT value FROM meta WHERE key = 'changed_at'")?.value ?? 0);
    if (files.some((f) => f.name === name) || changedAt <= (files[0]?.createdAt ?? 0)) return false;
    this.backupTo(name);
    const automatic = readdirSync(this.backupFolder).filter((n) => /^drey-\d{4}-\d\d-\d\d\.db$/.test(n)).sort().reverse();
    for (const old of automatic.slice(keep)) rmSync(join(this.backupFolder, old));
    return true;
  }
}

export const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function snippet(body: string, terms: string[]): string {
  const flat = body.replace(/\s+/g, ' ');
  const hits = terms.map((t) => flat.toLowerCase().indexOf(t.toLowerCase())).filter((i) => i >= 0);
  const start = hits.length ? Math.max(0, Math.min(...hits) - 30) : 0;
  let end = start + 140;
  // End after a whole word, unless the text has no spaces, as in Chinese.
  if (end < flat.length) end = Math.max(flat.lastIndexOf(' ', end), end - 20);
  return (start ? '…' : '') + flat.slice(start, end).trimEnd() + (end < flat.length ? '…' : '');
}
