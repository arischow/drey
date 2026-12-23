import type { Layout } from './types.ts';

export const CARD_WIDTH = 280;

/** The first gap big enough for another card, reading a board from its top left. Groups count as taken. */
export function freeSpot({ placements, groups }: Pick<Layout, 'placements' | 'groups'>, w = CARD_WIDTH, h = 160, gap = 40): { x: number; y: number } {
  const taken = [...placements, ...groups];
  if (!taken.length) return { x: 0, y: 0 };
  const left = Math.min(...taken.map((t) => t.x));
  const top = Math.min(...taken.map((t) => t.y));
  const right = Math.max(left + 4 * (w + gap), ...taken.map((t) => t.x + t.w));
  const free = (x: number, y: number) =>
    taken.every((t) => x + w + gap <= t.x || t.x + t.w + gap <= x || y + h + gap <= t.y || t.y + t.h + gap <= y);
  // Always ends: below the lowest card everything is free.
  for (let y = top; ; y += gap) for (let x = left; x + w <= right; x += w + gap) if (free(x, y)) return { x, y };
}

type Box = { x: number; y: number; w: number; h: number };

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
      if (taken.every((t) => x + w + gap <= t.x || t.x + t.w + gap <= x || y + h + gap <= t.y || t.y + t.h + gap <= y)) best = { x, y, far };
    }
  }
  return best && { x: best.x, y: best.y };
}
