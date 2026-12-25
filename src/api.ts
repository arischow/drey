import type { BackupInfo, Board, BoardContents, Card, CardSummary, DocNode, Layout, LinkedCard, Program, TrashItem } from '../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const res = await fetch(`/api/${path}`, {
    method,
    body: payload,
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    // Lets a save finish while the tab is closing. Browsers cap these at 64 KB.
    keepalive: !!payload && payload.length < 20_000,
  });
  const value = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, value.error ?? res.statusText);
  return value;
}

export const api = {
  /** The first `text` results come with their full text, and so do the first `text` without a board. */
  cards: (q: string, text = 0) => call<CardSummary[]>('GET', `cards?q=${encodeURIComponent(q)}&text=${text}`),
  card: (id: string) => call<Card>('GET', `cards/${id}`),
  boardsWith: (cardId: string) => call<Board[]>('GET', `cards/${cardId}/boards`),
  linksTo: (cardId: string) => call<Pick<Card, 'id' | 'title'>[]>('GET', `cards/${cardId}/links`),
  /** Every card that some other card links to. */
  linkedCards: () => call<LinkedCard[]>('GET', 'links'),
  createCard: (card: { id: string; doc: DocNode }) => call<Card>('POST', 'cards', card),
  updateCard: (id: string, change: { rev: number; doc: DocNode }) => call<Card>('PATCH', `cards/${id}`, change),
  deleteCard: (id: string) => call('DELETE', `cards/${id}`),
  /** Only deletes those that aren't on a board, and answers with their ids. */
  deleteEmptyCards: () => call<string[]>('DELETE', 'empty-cards'),
  boards: () => call<Board[]>('GET', 'boards'),
  board: (id: string) => call<BoardContents>('GET', `boards/${id}`),
  createBoard: (board: { id: string; name: string }) => call<Board>('POST', 'boards', board),
  renameBoard: (id: string, name: string) => call<Board>('PATCH', `boards/${id}`, { name }),
  deleteBoard: (id: string) => call('DELETE', `boards/${id}`),
  saveLayout: (id: string, rev: number, layout: Layout) => call<Board>('PUT', `boards/${id}/layout`, { rev, ...layout }),
  /** Changes when something other than this server changed the data. */
  version: () => call<string>('GET', 'version'),
  trash: () => call<TrashItem[]>('GET', 'trash'),
  /** Answers with the cards that changed because they link to a deleted one. */
  deleteForGood: (items: Pick<TrashItem, 'kind' | 'id'>[]) =>
    call<{ changed: string[] }>('DELETE', 'trash', { items: items.map(({ kind, id }) => ({ kind, id })) }),
  restore: (item: Pick<TrashItem, 'kind' | 'id'>) => call('POST', `trash/${item.id}/restore`, { kind: item.kind }),
  /** What an AI assistant uses to get to the cards. */
  assistant: () => call<Program>('GET', 'assistant'),
  backups: () => call<BackupInfo>('GET', 'backups'),
  backupNow: () => call<BackupInfo>('POST', 'backups', {}),
};
