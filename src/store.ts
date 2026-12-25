import type { Edge, Node, NodeChangeset, EdgeChangeset, XYPosition } from '@xyflow/react';
import { create } from 'zustand';
import { emptyDoc, isBlank, linkText, titleLine, titleOf, type FindTitle } from '../shared/doc.ts';
import { CARD_WIDTH, freeSpot } from '../shared/layout.ts';
import type { Board, BoardContents, Card, CardSummary, Color, DocNode, Layout, LinkedCard, Side, TrashItem } from '../shared/types.ts';
import { api, ApiError } from './api.ts';
import { Saver, type SaveState } from './saver.ts';

export type CardNode = Node<{ cardId: string; fit: boolean; h: number; color: Color }, 'card'>;
export type SectionNode = Node<{ title: string; color: Color }, 'section'>;
export type BoardNode = CardNode | SectionNode;
export type LinkEdge = Edge<{ label: string }, 'link'>;

type Editing = { cardId: string; place: 'board' | 'panel'; fresh?: boolean } | null;
/** An open search for a card to link to. */
export interface Linking {
  /** The card being written in. */
  cardId: string;
  words: string;
  /** Where the link will go, on the screen. */
  at: { left: number; top: number; bottom: number };
  pick: (cardId: string) => void;
  /** `goBack` returns to the text. Without it, the user already went somewhere else. */
  close: (goBack: boolean) => void;
}
interface Toast { id: number; text: string; action?: { label: string; run: () => void } }

interface State {
  boards: Board[];
  /** The open board. It stays loaded while another page is showing. */
  board: Board | null;
  page: 'board' | 'cards' | 'trash';
  /** The deleted cards and boards that can still be restored, newest first. */
  trash: TrashItem[];
  loaded: boolean;
  nodes: BoardNode[];
  edges: LinkEdge[];
  cards: Record<string, Card>;
  /** The cards that links lead to. Most of them aren't in `cards`, and some are in the trash. */
  linked: Record<string, Pick<LinkedCard, 'title' | 'inTrash'>>;
  linking: Linking | null;
  /** Bumped when a card's text was replaced from outside, so open editors reload it. */
  epochs: Record<string, number>;
  editing: Editing;
  editingEdge: string | null;
  /** The card open at the side of a board, or in a window over the gallery. */
  panelCardId: string | null;
  /** Every card that matches `query`. */
  library: CardSummary[];
  query: string;
  /** Whether the gallery only shows cards that aren't on any board. */
  onlyLoose: boolean;
  /** How many cards the gallery shows. */
  shown: number;
  saveState: SaveState;
  toast: Toast | null;
  past: Layout[];
  future: Layout[];
  /** Ask the board to centre on a card once it is showing. */
  focusCardId: string | null;
}

const PAGE = 300;
export const useStore = create<State>(() => ({
  boards: [], board: null, page: 'board', trash: [], loaded: false, nodes: [], edges: [], cards: {}, linked: {}, linking: null, epochs: {}, editing: null, editingEdge: null,
  panelCardId: null, library: [], query: '', onlyLoose: false, shown: PAGE, saveState: 'saved', toast: null, past: [], future: [], focusCardId: null,
}));
const get = useStore.getState;
const set = useStore.setState;

const HISTORY = 100;
export const newId = () => crypto.randomUUID();
/** Set by the open board: where a new card should go to land in the middle of the screen. */
export const view = { spot: (): XYPosition => ({ x: 0, y: 0 }) };

const saver = new Saver((saveState) => {
  if (get().saveState !== saveState) set({ saveState });
});
/** Cards that exist here but have not reached the database yet. */
const unsaved = new Set<string>();
const otherTabs = new BroadcastChannel('drey');
const tell = (message: { type: 'card' | 'board' | 'lists'; id?: string }) => otherTabs.postMessage(message);

/* ---------- Messages ---------- */

let toastTimer: ReturnType<typeof setTimeout>;
export function toast(text: string, action?: Toast['action']) {
  clearTimeout(toastTimer);
  set({ toast: { id: Date.now(), text, action } });
  toastTimer = setTimeout(() => set({ toast: null }), action ? 8000 : 4000);
}
export const dismissToast = () => set({ toast: null });

/** Runs something that needs the server and says so plainly if it fails. */
async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    toast(error instanceof ApiError ? `${error.message}.` : 'drey isn’t responding. Check that it’s still running in your terminal.');
    return undefined;
  }
}

/* ---------- Layout ↔ React Flow ---------- */

export const heightOf = (n: BoardNode) => n.height ?? n.measured?.height ?? (n.type === 'card' ? n.data.h : 200);
export const widthOf = (n: BoardNode) => n.width ?? n.measured?.width ?? CARD_WIDTH;

function toLayout(nodes: BoardNode[], edges: LinkEdge[]): Layout {
  const box = (n: BoardNode) => ({ id: n.id, x: n.position.x, y: n.position.y, w: widthOf(n), h: Math.max(1, heightOf(n)) });
  return {
    placements: nodes.filter((n) => n.type === 'card').map((n) => ({ ...box(n), cardId: n.data.cardId, fit: n.data.fit, color: n.data.color })),
    groups: nodes.filter((n) => n.type === 'section').map((n) => ({ ...box(n), title: n.data.title, color: n.data.color })),
    connections: edges.map((e) => ({
      id: e.id, source: e.source, target: e.target, label: e.data?.label ?? '',
      sourceSide: (e.sourceHandle ?? 'right') as Side, targetSide: (e.targetHandle ?? 'left') as Side,
    })),
  };
}

const cardNode = (id: string, cardId: string, position: XYPosition, w = CARD_WIDTH, h = 100, fit = true, color: Color = 0): CardNode =>
  ({ id, type: 'card', position, width: w, height: fit ? undefined : h, zIndex: 2, data: { cardId, fit, h, color } });
const sectionNode = (id: string, position: XYPosition, w: number, h: number, title: string, color: Color): SectionNode => ({
  id, type: 'section', position, width: w, height: h, zIndex: 0, dragHandle: '.section-label',
  // The inside of a group stays part of the board: you can double-click, select and pan there.
  style: { pointerEvents: 'none' },
  data: { title, color },
});
const linkEdge = (id: string, source: string, target: string, sourceSide: Side, targetSide: Side, label = ''): LinkEdge => ({
  id, type: 'link', source, target, sourceHandle: sourceSide, targetHandle: targetSide, zIndex: 1, data: { label },
});

function fromLayout(layout: Layout, previous: BoardNode[] = []): { nodes: BoardNode[]; edges: LinkEdge[] } {
  const before = new Map(previous.map((n) => [n.id, n]));
  const { cards } = get();
  // Reusing measurements avoids a flicker while React Flow measures everything again.
  const keep = <T extends BoardNode>(n: T): T => ({ ...n, measured: before.get(n.id)?.measured, selected: before.get(n.id)?.selected });
  const nodes: BoardNode[] = [
    ...layout.groups.map((g) => keep(sectionNode(g.id, { x: g.x, y: g.y }, g.w, g.h, g.title, g.color))),
    ...layout.placements.filter((p) => cards[p.cardId]).map((p) => keep(cardNode(p.id, p.cardId, { x: p.x, y: p.y }, p.w, p.h, p.fit, p.color))),
  ];
  const ids = new Set(nodes.map((n) => n.id));
  const edges = layout.connections
    .filter((c) => ids.has(c.source) && ids.has(c.target))
    .map((c) => linkEdge(c.id, c.source, c.target, c.sourceSide, c.targetSide, c.label));
  return { nodes, edges };
}

/* ---------- Undo ---------- */

const snapshot = () => toLayout(get().nodes, get().edges);
/** Automatic heights follow the text, so they don't count as something the user moved. */
const comparable = (l: Layout) => JSON.stringify({ ...l, placements: l.placements.map((p) => (p.fit ? { ...p, h: 0 } : p)) });

/** An “Undo” message is only right until the next change, after which it would undo something else. */
const currentToast = (s: State) => (s.toast?.action?.run === undo ? null : s.toast);

export function record(before: Layout = snapshot()) {
  set((s) => ({ past: [...s.past, before].slice(-HISTORY), future: [], toast: currentToast(s) }));
}
function travel(from: 'past' | 'future', to: 'past' | 'future') {
  const s = get();
  const target = s[from].at(-1);
  if (!target) return;
  set({
    [from]: s[from].slice(0, -1), [to]: [...s[to], snapshot()], editing: null, editingEdge: null, toast: currentToast(s),
    ...fromLayout(target, s.nodes),
  } as Partial<State>);
  saveLayout();
}
export const undo = () => travel('past', 'future');
export const redo = () => travel('future', 'past');

/* ---------- Saving ---------- */

function saveLayout() {
  const { board } = get();
  if (!board) return;
  const boardId = board.id;
  saver.schedule(`layout:${boardId}`, async () => {
    if (get().board?.id !== boardId) return;
    // The database only accepts positions for cards it knows, so new cards go first.
    if (unsaved.size && !(await saver.flush('card:'))) throw new Error('Waiting for cards to save');
    const s = get();
    if (s.board?.id !== boardId) return;
    try {
      const saved = await api.saveLayout(boardId, s.board.rev, toLayout(s.nodes, s.edges));
      if (get().board?.id === boardId) set({ board: saved });
      tell({ type: 'board', id: boardId });
      refreshLibrary();
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      toast('This board was changed somewhere else. Showing the latest version.');
      await loadBoard(boardId);
    }
  });
}

function saveCard(cardId: string) {
  saver.schedule(`card:${cardId}`, async () => {
    const card = get().cards[cardId];
    if (!card) return;
    try {
      const saved = unsaved.has(cardId)
        ? await api.createCard({ id: cardId, doc: card.doc })
        : await api.updateCard(cardId, { rev: card.rev, doc: card.doc });
      unsaved.delete(cardId);
      // Only take the revision: the text may have moved on while this was saving.
      set((s) => (s.cards[cardId] ? { cards: { ...s.cards, [cardId]: { ...s.cards[cardId], rev: saved.rev, updatedAt: saved.updatedAt } } } : s));
      tell({ type: 'card', id: cardId });
      refreshLibrary();
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) return resolveConflict(cardId);
      if (!isMissing(error)) throw error;
      // It was deleted right here, such as a new card that stayed empty.
      if (!get().cards[cardId]) return;
      // Whoever deleted it didn't know about these words.
      await saveCopy(cardId);
      forget(cardId);
      toast('This card was deleted somewhere else. Your version is saved as a separate card.');
      // This may open another board, which waits for every save to finish, also this one.
      void reloadLists();
    }
  });
}

const isMissing = (error: unknown) => error instanceof ApiError && error.status === 404;

/** Saves what a card says in this window as a card of its own, also what is written while that is on its way. */
async function saveCopy(cardId: string) {
  const id = newId();
  let rev = 0;
  let saved: DocNode | undefined;
  for (let card; (card = get().cards[cardId]) && card.doc !== saved; saved = card.doc) {
    const [, ...body] = card.doc.content ?? [];
    const title = emptyDoc(`${titleOf(cardId, card.doc, findTitle) || 'Untitled'} (your copy)`);
    const doc = { ...title, content: [...title.content!, ...body] };
    ({ rev } = saved ? await api.updateCard(id, { rev, doc }) : await api.createCard({ id, doc }));
  }
}

/** Someone else saved this card first. Keep both versions rather than picking a winner. */
async function resolveConflict(cardId: string) {
  const latest = await api.card(cardId);
  unsaved.delete(cardId);
  if (JSON.stringify(latest.doc) !== JSON.stringify(get().cards[cardId].doc)) {
    await saveCopy(cardId);
    toast('This card was also edited somewhere else. Your version is saved as a separate card.');
  }
  replaceCard(latest);
  refreshLibrary();
}

function replaceCard(card: Card) {
  set((s) => ({ cards: { ...s.cards, [card.id]: card }, epochs: { ...s.epochs, [card.id]: (s.epochs[card.id] ?? 0) + 1 } }));
}

/** Takes a card that was deleted out of everything this window shows. Returns whether it was on the open board. */
function forget(cardId: string) {
  const gone = new Set(get().nodes.filter((n) => n.type === 'card' && n.data.cardId === cardId).map((n) => n.id));
  set((s) => {
    const { [cardId]: _, ...cards } = s.cards;
    return {
      cards, library: s.library.filter((c) => c.id !== cardId),
      nodes: s.nodes.filter((n) => !gone.has(n.id)), edges: s.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)),
      panelCardId: s.panelCardId === cardId ? null : s.panelCardId, editing: s.editing?.cardId === cardId ? null : s.editing,
    };
  });
  return gone.size > 0;
}

let libraryTimer: ReturnType<typeof setTimeout>;
let libraryRequest = 0;
export function refreshLibrary(delay = 250) {
  clearTimeout(libraryTimer);
  libraryTimer = setTimeout(async () => {
    const request = ++libraryRequest;
    const { query, page, shown } = get();
    // The database doesn't know about links that haven't been saved yet.
    const unsavedLinks = saver.busy;
    const [found, linked] = await Promise.all([api.cards(query, page === 'cards' && !query ? shown : 0), api.linkedCards()]).catch(() => []);
    if (!found || !linked || request !== libraryRequest) return;
    // Keeping the same text object for an unchanged card saves the gallery from drawing it again.
    const before = new Map(get().library.map((c) => [c.id, c]));
    set((s) => ({
      library: found.map((c) => {
        const old = before.get(c.id);
        return old?.doc && old.rev === c.rev ? { ...c, doc: old.doc } : c;
      }),
      linked: { ...(unsavedLinks ? s.linked : {}), ...byId(linked) },
    }));
  }, delay);
}
export function search(query: string) {
  set({ query, shown: PAGE });
  refreshLibrary(80);
}
export const showOnlyLoose = (onlyLoose: boolean) => set({ onlyLoose, shown: PAGE });
export function showMore() {
  set((s) => ({ shown: s.shown + PAGE }));
  refreshLibrary(0);
}

/* ---------- Loading ---------- */

const HASHES = { cards: '#cards', trash: '#trash' };

function takeBoard(contents: BoardContents) {
  set((s) => {
    const cards = { ...s.cards };
    const epochs = { ...s.epochs };
    for (const card of contents.cards) {
      if (saver.isDirty(`card:${card.id}`)) continue;
      if (cards[card.id] && cards[card.id].rev !== card.rev) epochs[card.id] = (epochs[card.id] ?? 0) + 1;
      cards[card.id] = card;
    }
    return { cards, epochs };
  });
  set((s) => {
    const again = s.board?.id === contents.board.id;
    const { nodes, edges } = fromLayout(contents, again ? s.nodes : []);
    const same = again && comparable(toLayout(nodes, edges)) === comparable(snapshot());
    return {
      board: contents.board,
      // An older layout would undo what was changed somewhere else too.
      ...(!same && { nodes, edges, past: [], future: [] }),
      editingEdge: edges.some((e) => e.id === s.editingEdge) ? s.editingEdge : null,
      editing: s.editing?.place === 'board' && !nodes.some((n) => n.type === 'card' && n.data.cardId === s.editing?.cardId) ? null : s.editing,
    };
  });
}
const loadBoard = async (boardId: string) => takeBoard(await api.board(boardId));

/** Shows what was changed on the open board somewhere else. Returns whether it could, which has to wait while the user is changing the board too. */
async function followBoard(boardId: string): Promise<boolean> {
  const ready = () => get().board?.id === boardId && !saver.isDirty(`layout:${boardId}`) && !before;
  const contents = ready() && await api.board(boardId).catch(() => undefined);
  if (!contents || !ready()) return false;
  takeBoard(contents);
  return true;
}

export async function openBoard(boardId: string, focusCardId: string | null = null) {
  const { board, page } = get();
  if (board?.id === boardId && page === 'board') return void set({ focusCardId });
  stopEditing();
  if (board?.id === boardId) return showBoard(boardId, focusCardId);
  if (!(await saver.flush())) return toast('Your last changes haven’t saved yet, so this board is staying open.');
  await attempt(() => loadBoard(boardId));
  if (get().board?.id !== boardId) return;
  showBoard(boardId, focusCardId);
}

function showBoard(boardId: string, focusCardId: string | null) {
  // A card open over the gallery closes with it. One at the side stays open from board to board.
  set((s) => ({ page: 'board', focusCardId, panelCardId: s.page === 'board' ? s.panelCardId : null }));
  history.replaceState(null, '', `#${boardId}`);
  localStorage.setItem('drey:board', boardId);
}

export function openPage(page: 'cards' | 'trash') {
  if (get().page === page) return;
  stopEditing();
  set({ page, editingEdge: null, panelCardId: null });
  history.replaceState(null, '', HASHES[page]);
  refreshLibrary(0);
}

export async function start() {
  const lists = await attempt(async () => {
    seen = await api.version();
    return Promise.all([api.boards(), api.linkedCards(), api.trash()]);
  });
  if (!lists) return;
  const [boards, linked, trash] = lists;
  set({ boards, linked: byId(linked), trash });
  for (const page of ['cards', 'trash'] as const) {
    if (location.hash !== HASHES[page]) continue;
    openPage(page);
    return set({ loaded: true });
  }
  refreshLibrary(0);
  const wanted = [location.hash.slice(1), localStorage.getItem('drey:board')];
  const first = boards.find((b) => b.id === wanted[0]) ?? boards.find((b) => b.id === wanted[1]) ?? boards[0];
  if (first) await openBoard(first.id);
  set({ loaded: true });
}

otherTabs.onmessage = async ({ data }) => {
  refreshLibrary();
  const s = get();
  if (data.type === 'card') {
    await followCard(data.id);
  } else if (data.type === 'board' && s.board?.id === data.id) {
    await followBoard(data.id);
  } else if (data.type === 'lists') {
    await reloadLists();
  }
};

/** Takes over a change that was made to a card somewhere else, or that it was deleted, unless it's being changed here too. */
async function followCard(cardId: string) {
  const known = () => get().cards[cardId] && !saver.isDirty(`card:${cardId}`);
  if (!known()) return;
  const card = await api.card(cardId).catch((error) => (isMissing(error) ? null : undefined));
  if (card === undefined || !known()) return;
  const { cards, panelCardId, editing } = get();
  if (card) {
    if (card.rev !== cards[cardId].rev) replaceCard(card);
    return;
  }
  if (panelCardId === cardId || editing?.cardId === cardId) {
    toast('This card was deleted somewhere else. If it’s still in the trash, you can restore it there.');
  }
  forget(cardId);
}

/** Returns whether everything is up to date after it. */
async function reloadLists(): Promise<boolean> {
  refreshLibrary(0);
  const lists = await Promise.all([api.boards(), api.trash()]).catch(() => undefined);
  if (!lists) return false;
  const [boards, trash] = lists;
  set({ boards, trash });
  const { board } = get();
  if (board && boards.some((b) => b.id === board.id)) return followBoard(board.id);
  set({ board: null, nodes: [], edges: [], past: [], future: [] });
  if (boards[0] && get().page === 'board') await openBoard(boards[0].id);
  return true;
}

/** The version of the data that this window shows. */
let seen = '';
let looking = false;
/** Takes over what another program changed, such as an AI assistant. */
async function followOthers() {
  if (looking || document.hidden || !get().loaded) return;
  looking = true;
  try {
    const version = await api.version();
    if (version === seen) return;
    const revs = new Map((await api.cards('')).map((c) => [c.id, c.rev]));
    await Promise.all(Object.values(get().cards).filter((c) => revs.get(c.id) !== c.rev).map((c) => followCard(c.id)));
    // What has to wait gets its turn the next time.
    if (await reloadLists()) seen = version;
  } catch {
    // drey isn't responding. That only matters when there is something to save, and then the page says so.
  } finally {
    looking = false;
  }
}
setInterval(() => void followOthers(), 2000);
document.addEventListener('visibilitychange', () => void followOthers());

const flushOnLeave = () => void saver.flush();
document.addEventListener('visibilitychange', () => document.hidden && flushOnLeave());
window.addEventListener('pagehide', flushOnLeave);
window.addEventListener('beforeunload', (event) => {
  flushOnLeave();
  // Only stop the user from leaving when work would really be lost.
  if (get().saveState === 'failing') event.preventDefault();
});

/* ---------- Boards ---------- */

async function makeBoard(name: string): Promise<Board | undefined> {
  const board = await attempt(() => api.createBoard({ id: newId(), name }));
  if (!board) return;
  set((s) => ({ boards: [...s.boards, board] }));
  tell({ type: 'lists' });
  return board;
}

export async function createBoard(): Promise<string | undefined> {
  const board = await makeBoard('Untitled board');
  if (board) await openBoard(board.id);
  return board?.id;
}

export async function renameBoard(boardId: string, name: string) {
  const board = await attempt(() => api.renameBoard(boardId, name));
  if (!board) return;
  set((s) => ({
    boards: s.boards.map((b) => (b.id === boardId ? board : b)),
    board: s.board?.id === boardId ? { ...s.board, name: board.name } : s.board,
  }));
  refreshLibrary();
  tell({ type: 'lists' });
}

export async function deleteBoard(board: Board) {
  const { board: current, page } = get();
  if (current?.id === board.id) {
    stopEditing();
    await saver.flush();
  }
  if (!(await attempt(() => api.deleteBoard(board.id)))) return;
  await reloadLists();
  tell({ type: 'lists' });
  toast(`Moved “${board.name}” to the trash. Its cards are still in All cards.`, {
    label: 'Undo', run: () => void restore('board', board.id).then((ok) => { if (ok && page === 'board') void openBoard(board.id); }),
  });
}

export async function restore(kind: 'card' | 'board', id: string): Promise<boolean> {
  await saver.flush();
  if (!(await attempt(() => api.restore({ kind, id })))) return false;
  await reloadLists();
  tell({ type: 'lists' });
  return true;
}

/** Deletes things in the trash so that they can't be restored. The user has to agree to this first. */
export async function deleteForGood(items: TrashItem[]): Promise<boolean> {
  // The server is about to change the cards that link to these, which would clash with a change it doesn't have yet.
  if (!(await saver.flush())) {
    toast('Your last changes haven’t saved yet, so nothing was deleted. Try again in a moment.');
    return false;
  }
  const done = await attempt(() => api.deleteForGood(items));
  if (!done) return false;
  const cards = [...done.changed, ...items.filter((i) => i.kind === 'card').map((i) => i.id)];
  await Promise.all(cards.map(followCard));
  for (const id of cards) tell({ type: 'card', id });
  await reloadLists();
  tell({ type: 'lists' });
  return true;
}

/* ---------- Cards ---------- */

export function stopEditing() {
  const { editing } = get();
  if (!editing) return;
  set({ editing: null });
  if (editing.fresh) discardIfBlank(editing.cardId);
}

export function edit(cardId: string, place: 'board' | 'panel', fresh = false) {
  const { editing } = get();
  if (editing?.cardId === cardId && editing.place === place) return;
  if (editing?.cardId !== cardId) stopEditing();
  set((s) => ({ editing: { cardId, place, fresh: fresh || (s.editing?.cardId === cardId && s.editing.fresh) }, editingEdge: null }));
}

/** A new card left empty was probably a stray double-click, so it disappears again. */
function discardIfBlank(cardId: string) {
  const card = get().cards[cardId];
  if (!card || !isBlank(card.doc)) return;
  const wasOnBoard = forget(cardId);
  if (wasOnBoard) set((s) => ({ past: s.past.slice(0, -1) }));
  const wasSaved = !unsaved.delete(cardId) || saver.isRunning(`card:${cardId}`);
  saver.cancel(`card:${cardId}`);
  if (wasSaved) void api.deleteCard(cardId).then(() => refreshLibrary(), () => undefined);
  if (wasOnBoard) saveLayout();
}

export function updateDoc(cardId: string, doc: DocNode) {
  if (!get().cards[cardId]) return;
  set((s) => ({ cards: { ...s.cards, [cardId]: { ...s.cards[cardId], doc, title: titleOf(cardId, doc, findTitle) } } }));
  saveCard(cardId);
}

/** Changes the given one of a card's to-dos or toggles, counted from the top as on the page. */
function flip(cardId: string, type: string, attr: string, index: number) {
  const card = get().cards[cardId];
  if (!card) return;
  let seen = -1;
  const visit = (node: DocNode): DocNode => {
    let next = node;
    if (node.type === type && ++seen === index) next = { ...node, attrs: { ...node.attrs, [attr]: !node.attrs?.[attr] } };
    return next.content ? { ...next, content: next.content.map(visit) } : next;
  };
  updateDoc(cardId, visit(card.doc));
  set((s) => ({ epochs: { ...s.epochs, [cardId]: (s.epochs[cardId] ?? 0) + 1 } }));
}
export const toggleTask = (cardId: string, index: number) => flip(cardId, 'taskItem', 'checked', index);
export const toggleFold = (cardId: string, index: number) => flip(cardId, 'toggle', 'folded', index);

const selectOnly = (nodes: BoardNode[], ids: Set<string>) => nodes.map((n) => (!!n.selected === ids.has(n.id) ? n : { ...n, selected: ids.has(n.id) }));

function blankCard(): Card {
  const now = Date.now();
  const card: Card = { id: newId(), title: '', doc: emptyDoc(), rev: 1, createdAt: now, updatedAt: now };
  unsaved.add(card.id);
  set((s) => ({ cards: { ...s.cards, [card.id]: card } }));
  return card;
}

/** Creates an empty card that isn't on any board and starts writing in it. */
export function createLooseCard() {
  stopEditing();
  if (get().query) search('');
  const card = blankCard();
  set({ panelCardId: card.id });
  saveCard(card.id);
  edit(card.id, 'panel', true);
}

/** Creates an empty card on the board and starts writing in it. */
export function createCard(at: XYPosition, from?: { nodeId: string; side: Side; enter: Side }) {
  if (!get().board) return;
  stopEditing();
  const card = blankCard();
  // React Flow hides a card until it knows its size, and a hidden card can't take the keyboard.
  const node = { ...cardNode(newId(), card.id, at), initialHeight: 50 };
  record();
  set((s) => ({
    nodes: [...selectOnly(s.nodes, new Set()), { ...node, selected: true }],
    edges: from ? [...s.edges, linkEdge(newId(), from.nodeId, node.id, from.side, from.enter)] : s.edges,
  }));
  saveCard(card.id);
  saveLayout();
  edit(card.id, 'board', true);
}

export async function placeCard(cardId: string, at: XYPosition) {
  const { board } = get();
  if (!board) return;
  if (get().nodes.some((n) => n.type === 'card' && n.data.cardId === cardId)) {
    set({ focusCardId: cardId });
    return toast('That card is already on this board.');
  }
  if (!get().cards[cardId]) {
    const card = await attempt(() => api.card(cardId));
    if (!card || get().board?.id !== board.id) return;
    set((s) => ({ cards: { ...s.cards, [cardId]: card } }));
  }
  record();
  set((s) => ({ nodes: [...selectOnly(s.nodes, new Set()), { ...cardNode(newId(), cardId, at), selected: true }] }));
  saveLayout();
}

/** Puts a card in a free spot on any board, whether or not that board is showing. */
export async function addToBoard(boardId: string, cardId: string) {
  const name = get().boards.find((b) => b.id === boardId)?.name ?? 'the board';
  const { board, page } = get();
  const open = { label: 'Open board', run: () => void openBoard(boardId, cardId) };
  const has = (l: Pick<Layout, 'placements'>) => l.placements.some((p) => p.cardId === cardId);

  if (board?.id === boardId) {
    const layout = snapshot();
    if (!has(layout)) await placeCard(cardId, freeSpot(layout));
    if (page === 'board') return set({ focusCardId: cardId });
    return toast(has(layout) ? `That card is already on “${name}”.` : `Added to “${name}”.`, open);
  }
  if (!(await saver.flush())) return toast('Your last changes haven’t saved yet. Try again in a moment.');
  const contents = await attempt(() => api.board(boardId));
  if (!contents) return;
  if (has(contents)) return toast(`That card is already on “${name}”.`, open);
  const { placements, groups, connections } = contents;
  const added = { id: newId(), cardId, ...freeSpot(contents), w: CARD_WIDTH, h: 100, fit: true, color: 0 as Color };
  if (!(await attempt(() => api.saveLayout(boardId, contents.board.rev, { placements: [...placements, added], groups, connections })))) return;
  tell({ type: 'board', id: boardId });
  refreshLibrary(0);
  toast(`Added to “${name}”.`, open);
}

/** Makes a board with this card on it. It doesn't open, because the card may still be being written. */
export async function addToNewBoard(name: string, cardId: string) {
  const board = await makeBoard(name);
  if (board) await addToBoard(board.id, cardId);
}

export async function openPanel(cardId: string) {
  if (!get().cards[cardId]) {
    const card = await attempt(() => api.card(cardId));
    if (!card) return;
    set((s) => ({ cards: { ...s.cards, [cardId]: card } }));
  }
  set({ panelCardId: cardId });
  edit(cardId, 'panel');
}
export function closePanel() {
  if (get().editing?.place === 'panel') stopEditing();
  set({ panelCardId: null });
}

export async function deleteCard(cardId: string) {
  const card = get().cards[cardId];
  if (!card) return;
  const title = titleOf(cardId, card.doc, findTitle) || 'Untitled';
  stopEditing();
  // That already threw away a new card with nothing in it.
  if (!get().cards[cardId]) return;
  await saver.flush();
  if (!(await attempt(() => api.deleteCard(cardId)))) return;
  forget(cardId);
  await reloadLists();
  tell({ type: 'card', id: cardId });
  tell({ type: 'lists' });
  if (isBlank(card.doc)) return toast('Deleted an empty card.');
  toast(`Moved “${title}” to the trash.`, { label: 'Undo', run: () => void restore('card', cardId) });
}

/** Deletes the cards that have nothing in them and aren't on a board. */
export async function deleteEmptyCards() {
  if (!(await saver.flush())) return toast('Your last changes haven’t saved yet. Try again in a moment.');
  const gone = await attempt(() => api.deleteEmptyCards());
  if (!gone) return;
  gone.forEach(forget);
  refreshLibrary(0);
  for (const id of gone) tell({ type: 'card', id });
  tell({ type: 'lists' });
  toast(gone.length === 1 ? 'Deleted an empty card.' : `Deleted ${gone.length} empty cards.`);
}

/* ---------- Links between cards ---------- */

const byId = (linked: LinkedCard[]) => Object.fromEntries(linked.map(({ id, title, inTrash }) => [id, { title, inTrash }]));

export const findTitle: FindTitle = (cardId) => {
  const { cards, linked } = get();
  return cards[cardId] ? titleLine(cards[cardId].doc) : linked[cardId]?.title;
};

/** What a link says right now. `within` is the card whose title the link is in, if it is in one. */
export const linkLabel = (link: DocNode, within: string[] = []) => linkText(link, findTitle, within);

/** Whether the card that a link leads to was deleted. */
export function isGone(cardId: string) {
  const { cards, linked } = get();
  return linked[cardId]?.inTrash ?? !cards[cardId];
}

/** Makes the title of a card known before the first link to it is saved. */
export function knowTitle(cardId: string, title: string) {
  set((s) => (s.linked[cardId] ? s : { linked: { ...s.linked, [cardId]: { title: titleLine(emptyDoc(title))!, inTrash: false } } }));
}

/** Creates a card from the search for a card to link to. It isn't on any board. */
export async function createTitled(title: string): Promise<string | undefined> {
  const card = await attempt(() => api.createCard({ id: newId(), doc: emptyDoc(title) }));
  if (!card) return;
  tell({ type: 'card', id: card.id });
  refreshLibrary();
  return card.id;
}

/** Shows a card: where it is on the open board, or else on its own. */
export function goToCard(cardId: string) {
  const { page, nodes, editing } = get();
  if (page !== 'board' || !nodes.some((n) => n.type === 'card' && n.data.cardId === cardId)) return void openPanel(cardId);
  // A card open at the side stays as it is.
  if (editing?.place === 'board') stopEditing();
  set({ focusCardId: cardId });
}

export function followLink(cardId: string) {
  if (!isGone(cardId)) return goToCard(cardId);
  if (!get().linked[cardId]) return toast('That card no longer exists.');
  toast('That card is in the trash.', { label: 'Restore', run: () => void restore('card', cardId) });
}

/** Colours cards and groups on this board only. */
export function setColor(nodeIds: string[], color: Color) {
  const ids = new Set(nodeIds);
  if (get().nodes.every((n) => !ids.has(n.id) || n.data.color === color)) return;
  record();
  set((s) => ({ nodes: s.nodes.map((n) => (ids.has(n.id) ? { ...n, data: { ...n.data, color } } as BoardNode : n)) }));
  saveLayout();
}

/* ---------- Things on the board ---------- */

export function connect(source: string, target: string, sourceSide: Side, targetSide: Side) {
  if (source === target) return;
  const { edges } = get();
  if (edges.some((e) => e.source === source && e.target === target && e.sourceHandle === sourceSide && e.targetHandle === targetSide)) return;
  record();
  set((s) => ({
    nodes: selectOnly(s.nodes, new Set()),
    edges: [...s.edges.map((e) => (e.selected ? { ...e, selected: false } : e)), { ...linkEdge(newId(), source, target, sourceSide, targetSide), selected: true }],
  }));
  saveLayout();
}

export function setLabel(edgeId: string, label: string) {
  const edge = get().edges.find((e) => e.id === edgeId);
  set({ editingEdge: null });
  if (!edge || (edge.data?.label ?? '') === label) return;
  record();
  set((s) => ({ edges: s.edges.map((e) => (e.id === edgeId ? { ...e, data: { label } } : e)) }));
  saveLayout();
}

export function createSection(nodeIds: string[], fallback?: XYPosition) {
  const inside = get().nodes.filter((n) => nodeIds.includes(n.id));
  if (!inside.length && !fallback) return;
  const pad = 32;
  const left = Math.min(...inside.map((n) => n.position.x));
  const top = Math.min(...inside.map((n) => n.position.y));
  const right = Math.max(...inside.map((n) => n.position.x + widthOf(n)));
  const bottom = Math.max(...inside.map((n) => n.position.y + heightOf(n)));
  const node = inside.length
    ? sectionNode(newId(), { x: left - pad, y: top - pad }, right - left + pad * 2, bottom - top + pad * 2, '', 0)
    : sectionNode(newId(), fallback!, 420, 300, '', 0);
  record();
  set((s) => ({ nodes: [{ ...node, selected: true }, ...selectOnly(s.nodes, new Set())] }));
  saveLayout();
}

export function setSectionTitle(nodeId: string, title: string) {
  const node = get().nodes.find((n) => n.id === nodeId);
  if (node?.type !== 'section' || node.data.title === title) return;
  record();
  set((s) => ({ nodes: s.nodes.map((n) => (n.id === nodeId && n.type === 'section' ? { ...n, data: { ...n.data, title } } : n)) }));
  saveLayout();
}

/** Switches a card between growing with its text and keeping a fixed height. */
export function setFit(nodeId: string, fit: boolean) {
  set((s) => ({
    nodes: s.nodes.map((n) => (n.id === nodeId && n.type === 'card' && n.data.fit !== fit
      ? { ...n, height: fit ? undefined : heightOf(n), data: { ...n.data, fit } } : n)),
  }));
  saveLayout();
}

export function removeFromBoard(nodeIds: string[], edgeIds: string[] = []) {
  const ids = new Set(nodeIds);
  const links = new Set(edgeIds);
  const { nodes } = get();
  const cards = nodes.filter((n) => ids.has(n.id) && n.type === 'card').length;
  stopEditing();
  record();
  set((s) => ({
    nodes: s.nodes.filter((n) => !ids.has(n.id)),
    edges: s.edges.filter((e) => !links.has(e.id) && !ids.has(e.source) && !ids.has(e.target)),
  }));
  saveLayout();
  if (cards) {
    toast(cards === 1 ? 'Removed from this board. The card is still in All cards.' : `Removed ${cards} cards from this board. They’re still in All cards.`,
      { label: 'Undo', run: undo });
  }
}

/* ---------- Dragging and resizing ---------- */

let before: Layout | null = null;
let carried: { leader: string; origin: XYPosition; items: Map<string, XYPosition> }[] = [];
let lastNudge = 0;

export function beginChange() {
  before = snapshot();
}
export function endChange() {
  if (before && comparable(before) !== comparable(snapshot())) {
    record(before);
    saveLayout();
  }
  before = null;
  carried = [];
}

/** Dragging a group takes along everything that sits inside it. */
export function beginDrag(dragged: BoardNode[]) {
  beginChange();
  const { nodes } = get();
  const moving = new Set(dragged.map((n) => n.id));
  carried = nodes.filter((n) => moving.has(n.id) && n.type === 'section').map((section) => {
    const { x, y } = section.position;
    const [w, h] = [widthOf(section), heightOf(section)];
    const within = (px: number, py: number) => px >= x && px <= x + w && py >= y && py <= y + h;
    const items = nodes.filter((n) => {
      if (moving.has(n.id)) return false;
      const [nw, nh] = [widthOf(n), heightOf(n)];
      return n.type === 'card'
        ? within(n.position.x + nw / 2, n.position.y + nh / 2)
        : within(n.position.x, n.position.y) && within(n.position.x + nw, n.position.y + nh);
    });
    items.forEach((n) => moving.add(n.id));
    return { leader: section.id, origin: section.position, items: new Map(items.map((n) => [n.id, n.position])) };
  });
}
function carry(nodes: BoardNode[]): BoardNode[] {
  const moves = new Map<string, XYPosition>();
  for (const { leader, origin, items } of carried) {
    const now = nodes.find((n) => n.id === leader)?.position;
    if (now) for (const [id, p] of items) moves.set(id, { x: p.x + now.x - origin.x, y: p.y + now.y - origin.y });
  }
  return moves.size ? nodes.map((n) => (moves.has(n.id) ? { ...n, position: moves.get(n.id)! } : n)) : nodes;
}

export function changeNodes(changes: NodeChangeset<BoardNode>) {
  const s = get();
  const byId = new Map(s.nodes.map((n) => [n.id, n]));
  let save = false;
  if (!before && changes.getByType('position').some((c) => c.position)) {
    // Moved with the arrow keys. A run of presses counts as one step for undo.
    if (Date.now() - lastNudge > 800) record();
    lastNudge = Date.now();
    save = true;
  }
  for (const c of changes.getByType('dimensions')) {
    const n = byId.get(c.id);
    if (n?.type === 'card' && n.data.fit && c.dimensions && Math.abs((n.measured?.height ?? n.data.h) - c.dimensions.height) > 1) save = true;
  }
  set({ nodes: carry(changes.applyTo(s.nodes)) });
  if (save) saveLayout();
}
export function changeEdges(changes: EdgeChangeset<LinkEdge>) {
  set((s) => ({ edges: changes.applyTo(s.edges) }));
}

export function selectAll() {
  set((s) => ({ nodes: selectOnly(s.nodes, new Set(s.nodes.map((n) => n.id))) }));
}
export function selectCard(nodeId: string) {
  set((s) => ({ nodes: selectOnly(s.nodes, new Set([nodeId])), focusCardId: null }));
}

export const saveEverything = () => saver.flush();
