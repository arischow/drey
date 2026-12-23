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
