import type { DragEvent } from 'react';

export const CARD_DRAG = 'application/x-squirrel-card';

/** Lets a card be dragged onto the board or onto a board's name. */
export function dragCard(e: DragEvent, card: { id: string; title: string }) {
  e.dataTransfer.setData(CARD_DRAG, card.id);
  e.dataTransfer.effectAllowed = 'copy';
  // A small label under the pointer keeps the place you are aiming for in view.
  const chip = document.createElement('div');
  chip.className = 'drag-chip';
  chip.textContent = card.title || 'Untitled';
  document.body.append(chip);
  e.dataTransfer.setDragImage(chip, 12, 16);
  setTimeout(() => chip.remove());
}
