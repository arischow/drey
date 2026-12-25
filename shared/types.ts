export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

/** 0 is "no colour"; 1–6 match the preset colours in the JSON Canvas spec. */
export type Color = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type Side = 'top' | 'right' | 'bottom' | 'left';

export interface Card {
  id: string;
  title: string;
  doc: DocNode;
  rev: number;
  createdAt: number;
  updatedAt: number;
}

export interface CardSummary {
  id: string;
  title: string;
  snippet: string;
  /** Goes up with every change to the text. */
  rev: number;
  /** The full text, only sent to the gallery. */
  doc?: DocNode;
  updatedAt: number;
  /** Isn't on any board, or only on ones in the trash. */
  loose: boolean;
  /** Has no title and no text. */
  empty: boolean;
}

/** A card that some other card links to. */
export interface LinkedCard {
  id: string;
  /** The first line of the card, which can contain links itself. */
  title: DocNode;
  inTrash: boolean;
}

export interface Board {
  id: string;
  name: string;
  rev: number;
  createdAt: number;
  updatedAt: number;
}

/** One card's place and look on one board. The same card can be placed on many boards, and nothing here belongs to the card itself. */
export interface Placement {
  id: string;
  cardId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** When true the card grows with its text and `h` is only the last measured height. */
  fit: boolean;
  color: Color;
}

export interface Group {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: Color;
}

export interface Connection {
  id: string;
  source: string;
  target: string;
  sourceSide: Side;
  targetSide: Side;
  label: string;
}

export interface Layout {
  placements: Placement[];
  groups: Group[];
  connections: Connection[];
}

export interface BoardContents extends Layout {
  board: Board;
  cards: Card[];
}

export interface TrashItem {
  kind: 'card' | 'board';
  id: string;
  title: string;
  deletedAt: number;
  /** The start of a card's text. Empty for a board. */
  snippet: string;
  /** How many cards a board has on it, without those in the trash. */
  cards: number;
}

/** How to start a program. */
export interface Program {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface BackupInfo {
  folder: string;
  files: { name: string; size: number; createdAt: number }[];
}
