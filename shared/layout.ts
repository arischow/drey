import type { Connection, Layout, Placement, Side } from './types.ts';

export const CARD_WIDTH = 280;

export type Box = { x: number; y: number; w: number; h: number };
const apart = (a: Box, b: Box, gap: number) =>
  a.x + a.w + gap <= b.x || b.x + b.w + gap <= a.x || a.y + a.h + gap <= b.y || b.y + b.h + gap <= a.y;

/** The first gap big enough for another card, reading a board from its top left. Groups count as taken. */
export function freeSpot({ placements, groups }: Pick<Layout, 'placements' | 'groups'>, w = CARD_WIDTH, h = 160, gap = 40): { x: number; y: number } {
  const taken = [...placements, ...groups];
  if (!taken.length) return { x: 0, y: 0 };
  const left = Math.min(...taken.map((t) => t.x));
  const top = Math.min(...taken.map((t) => t.y));
  const right = Math.max(left + 4 * (w + gap), ...taken.map((t) => t.x + t.w));
  // Always ends: below the lowest card everything is free.
  for (let y = top; ; y += gap) for (let x = left; x + w <= right; x += w + gap) if (taken.every((t) => apart({ x, y, w, h }, t, gap))) return { x, y };
}

/** The free spot for a card closest to the middle of what is in view, or nothing when there is no room. */
export function spotInView(taken: Box[], view: Box, w = CARD_WIDTH, h = 120, gap = 16): { x: number; y: number } | undefined {
  const start = { x: view.x + (view.w - w) / 2, y: view.y + (view.h - h) / 2 };
  let best: { x: number; y: number; far: number } | undefined;
  const step = Math.max(20, view.w / 60);
  const across = Math.floor((view.w - w) / 2 / step);
  const down = Math.floor((view.h - h) / 2 / step);
  for (let j = -down; j <= down; j++) {
    for (let i = -across; i <= across; i++) {
      const [x, y, far] = [start.x + i * step, start.y + j * step, Math.hypot(i, j)];
      if (best && far >= best.far) continue;
      if (taken.every((t) => apart({ x, y, w, h }, t, gap))) best = { x, y, far };
    }
  }
  return best && { x: best.x, y: best.y };
}

const MIDDLES: Record<Side, [number, number]> = { top: [0.5, 0], right: [1, 0.5], bottom: [0.5, 1], left: [0, 0.5] };
const middleOf = (b: Box, side: Side) => ({ x: b.x + b.w * MIDDLES[side][0], y: b.y + b.h * MIDDLES[side][1] });

/** All pairs of sides, the ones with the shortest way between them first. Only a side that is “auto” can be any side. */
function sidesBetween(from: Box, fromSide: string, to: Box, toSide: string): [Side, Side][] {
  const options = (side: string) => (side === 'auto' ? Object.keys(MIDDLES) : [side]) as Side[];
  const far = ([a, b]: [Side, Side]) => Math.hypot(middleOf(from, a).x - middleOf(to, b).x, middleOf(from, a).y - middleOf(to, b).y);
  return options(fromSide).flatMap((a) => options(toSide).map((b): [Side, Side] => [a, b])).sort((one, two) => far(one) - far(two));
}
export const closestSides = (...ends: Parameters<typeof sidesBetween>): [Side, Side] => sidesBetween(...ends)[0];

/* ---------- Cards that are put on a board without anyone looking at it ---------- */

/** How long a text is, in letters. Chinese and the like take twice the room. */
const letters = (text: string) => [...text].reduce((sum, c) => sum + (c > '\u2e80' ? 2 : 1), 0);

/** Roughly how high a card will be, and rather too high, so that nothing covers it. The page measures it once its board is open. */
export function roughHeight(title: string, body: string): number {
  const lines = (text: string, fit: number) => Math.max(1, Math.ceil(letters(text) / fit));
  return 28 + lines(title, 24) * 23 + (body ? body.split('\n') : []).reduce((sum, line) => sum + lines(line, 30) * 21 + 8, 0);
}

/** The group that a card is in, which is the smallest one that has its middle in it. */
export const groupOf = <T extends Box>(card: Box, groups: T[]): T | undefined => {
  const [x, y] = [card.x + card.w / 2, card.y + card.h / 2];
  return groups.filter((g) => x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + g.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
};

/** How wide the label of a connection is, at most. The page never makes one wider than 240. */
const labelWidth = (label: string) => (label ? Math.min(240, 20 + 8 * letters(label)) : 0);

/** Small boxes along a connection, and the one of its label. It has the same curve as on the page, which React Flow draws. */
function drawn(from: Box, fromSide: Side, to: Box, toSide: Side, label: string): { line: Box[]; label: Box } {
  const [a, b] = [middleOf(from, fromSide), middleOf(to, toSide)];
  const bend = (p: typeof a, side: Side, other: typeof a) => {
    const [dx, dy] = MIDDLES[side].map((part) => part * 2 - 1);
    const ahead = (other.x - p.x) * dx + (other.y - p.y) * dy;
    const by = ahead >= 0 ? ahead / 2 : 6.25 * Math.sqrt(-ahead);
    return { x: p.x + dx * by, y: p.y + dy * by };
  };
  const [c, d] = [bend(a, fromSide, b), bend(b, toSide, a)];
  const at = (t: number, w: number, h: number): Box => {
    const mix = (k: 'x' | 'y') => (1 - t) ** 3 * a[k] + 3 * (1 - t) ** 2 * t * c[k] + 3 * (1 - t) * t ** 2 * d[k] + t ** 3 * b[k];
    return { x: mix('x') - w / 2, y: mix('y') - h / 2, w, h };
  };
  return { line: Array.from({ length: 19 }, (_, i) => at((i + 1) / 20, 8, 8)), label: at(0.5, labelWidth(label) || 8, label ? 28 : 8) };
}

/** The ends are cards, not places on the board. */
export interface NewLink { from: string; to: string; label?: string }

/**
 * Adds cards to a board and connects them. What a connection comes from goes to the left of what it leads to if there is room,
 * and its line and label stay clear of everything else. What's on the board already stays as it is, except that a connection can get a new label.
 */
export function extend(layout: Layout, cards: { id: string; h: number }[], links: NewLink[], newId: () => string): Layout {
  const { groups } = layout;
  const placements = [...layout.placements];
  const connections = [...layout.connections];
  const placed = new Map(placements.map((p) => [p.cardId, p]));
  const boxes = new Map<string, Box>([...placements, ...groups].map((b) => [b.id, b]));
  const lines = connections.map((c) => drawn(boxes.get(c.source)!, c.sourceSide, boxes.get(c.target)!, c.targetSide, c.label));
  const between = Math.max(80, ...links.map((l) => 50 + labelWidth(l.label ?? '')));

  /** The sides for a connection that stays clear of everything, if there are any. */
  const clearSides = (from: Box, to: Box, label: string) => sidesBetween(from, 'auto', to, 'auto').slice(0, 4).find(([a, b]) => {
    const way = drawn(from, a, to, b, label);
    return placements.every((p) => p === from || p === to || [...way.line, way.label].every((box) => apart(box, p, 0)))
      // It starts and ends at the edges of its own cards, but doesn't run behind them.
      && [from, to].every((own) => apart(way.label, own, 0) && way.line.every((box) => apart(box, own, -12)))
      && lines.every((other) => apart(way.label, other.label, 4));
  });

  const beside = (card: Placement, h: number, step: 1 | -1, label = '') => {
    const edge = groupOf(card, groups) ?? card;
    const [right, left] = [edge.x + edge.w + between, edge.x - between - CARD_WIDTH];
    const taken: Box[] = [...placements, ...groups];
    const spots = (step > 0 ? [right, card.x, left] : [left, card.x, right]).flatMap((x, column) => {
      const above = taken.filter((t) => t.x < x + CARD_WIDTH + 40 && x < t.x + t.w + 40);
      const heights = [card.y, edge.y + edge.h + 80, edge.y - 80 - h, ...above.flatMap((t) => [t.y + t.h + 40, t.y - 40 - h])];
      return heights.map((y) => {
        const away = y - card.y;
        // Boards read to the right and down, so the other ways are only worth it if they are a lot shorter.
        return { x, y, w: CARD_WIDTH, h, cost: [0, 200, 600][column] + (away < 0 ? -1.2 * away : away) };
      });
    // Right above or below, the line and its label need more room than cards do.
    }).filter((spot) => taken.every((t) => apart(spot, t, 40)) && apart(spot, card, 80)).sort((a, b) => a.cost - b.cost);
    const { x, y } = spots.find((spot) => lines.every((l) => [...l.line, l.label].every((box) => apart(spot, box, 8))) && clearSides(card, spot, label)) ?? spots[0];
    return { x, y };
  };
  const below = () => {
    const taken = [...placements, ...groups];
    return taken.length ? { x: Math.min(...taken.map((t) => t.x)), y: Math.max(...taken.map((t) => t.y + t.h)) + 80 } : { x: 0, y: 0 };
  };
  const spotFor = ({ id, h }: { id: string; h: number }) => {
    for (const { from, to, label } of links) {
      if (to === id && placed.has(from)) return beside(placed.get(from)!, h, 1, label);
      if (from === id && placed.has(to)) return beside(placed.get(to)!, h, -1, label);
    }
  };

  let undrawn = links;
  const connect = () => {
    undrawn = undrawn.filter(({ from, to, label }) => {
      const [source, target] = [placed.get(from), placed.get(to)];
      if (!source || !target) return true;
      const there = connections.findIndex((c) => c.source === source.id && c.target === target.id);
      if (there >= 0) connections[there] = { ...connections[there], label: label ?? connections[there].label };
      else {
        const [sourceSide, targetSide] = clearSides(source, target, label ?? '') ?? closestSides(source, 'auto', target, 'auto');
        connections.push({ id: newId(), source: source.id, target: target.id, sourceSide, targetSide, label: label ?? '' } satisfies Connection);
        lines.push(drawn(source, sourceSide, target, targetSide, label ?? ''));
      }
      return false;
    });
  };

  connect();
  const linked = (id: string, end: 'from' | 'to') => links.some((l) => l[end] === id && l.from !== l.to);
  const hasNeighbour = ({ id }: { id: string }) => links.some((l) => (l.to === id && placed.has(l.from)) || (l.from === id && placed.has(l.to)));
  let waiting = cards.filter((c) => !placed.has(c.id));
  while (waiting.length) {
    const card = waiting.find(hasNeighbour) ?? waiting.find((c) => !linked(c.id, 'to')) ?? waiting[0];
    // A card that others will go next to needs more room than a gap has.
    const spot = spotFor(card) ?? (linked(card.id, 'from') || linked(card.id, 'to') ? below() : freeSpot({ placements, groups }, CARD_WIDTH, card.h));
    const placement: Placement = { id: newId(), cardId: card.id, ...spot, w: CARD_WIDTH, h: card.h, fit: true, color: 0 };
    placements.push(placement);
    placed.set(card.id, placement);
    waiting = waiting.filter((c) => c.id !== card.id);
    connect();
  }
  return { placements, groups, connections };
}
