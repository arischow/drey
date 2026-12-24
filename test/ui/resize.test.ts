import type { Locator } from '@playwright/test';
import { expect, test, type Drey } from './drey.ts';

const edge = (drey: Drey, side: string) => drey.page.locator(`.react-flow__resize-control.${side}`);
/** Away from the dot in the middle, which draws a line. */
const low = { x: 0.5, y: 0.8 };
const left = { x: 0.2, y: 0.5 };
async function size(what: Locator) {
  const { width, height } = (await what.boundingBox())!;
  return { width: Math.round(width), height: Math.round(height) };
}
/** Nothing is cut off: the text is as high as the room for it. */
const textFits = (card: Locator) => card.locator('.card-scroll').evaluate((e) => e.scrollHeight <= e.clientHeight + 1);

test('a wider card needs less height, and undo and redo go back and forth', async ({ drey }) => {
  await drey.open();
  const card = drey.card('Forgetting curve');
  await card.click();
  const before = await size(card);
  await drey.drag(edge(drey, 'right'), { x: 150 }, low);
  await expect.poll(async () => (await size(card)).width).toBeGreaterThan(before.width + 140);
  await expect.poll(async () => (await size(card)).height).toBeLessThan(before.height);
  expect(await textFits(card)).toBe(true);
  const after = await size(card);
  // It still ends where the mouse let go of it, and not a little further on.
  expect(after.width).toBeLessThan(before.width + 160);

  await drey.press('Meta+z');
  await expect.poll(() => size(card)).toEqual(before);
  await expect(drey.button('Undo')).toBeDisabled();
  await drey.press('Meta+Shift+z');
  await expect.poll(() => size(card)).toEqual(after);
  await expect(drey.button('Redo')).toBeDisabled();
  await drey.button('Undo').click();
  await expect.poll(() => size(card)).toEqual(before);
  await drey.button('Redo').click();
  await expect.poll(() => size(card)).toEqual(after);

  await drey.saved();
  await drey.open();
  await expect.poll(() => size(card)).toEqual(after);
});

test('a card can be lower than its text, until a double-click makes it fit again', async ({ drey, page }) => {
  await drey.open();
  const card = drey.card('Forgetting curve');
  await card.click();
  const before = await size(card);
  await drey.drag(edge(drey, 'bottom'), { y: -80 }, left);
  await expect.poll(async () => (await size(card)).height).toBeLessThan(before.height - 70);
  const after = await size(card);
  expect(after.width).toBe(before.width);
  await drey.saved();
  await drey.open();
  await expect.poll(() => size(card)).toEqual(after);

  // The rest of the text is there when you scroll, and the board stays where it is.
  await card.click();
  const board = await page.locator('.react-flow__viewport').getAttribute('style');
  await card.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => card.locator('.card-scroll').evaluate((e) => e.scrollTop + e.clientHeight >= e.scrollHeight - 1)).toBe(true);
  expect(await page.locator('.react-flow__viewport').getAttribute('style')).toBe(board);

  const box = (await edge(drey, 'bottom').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width * 0.2, box.y + box.height / 2);
  await expect.poll(() => size(card)).toEqual(before);
  expect(await textFits(card)).toBe(true);
  await drey.press('Meta+z');
  await expect.poll(() => size(card)).toEqual(after);
});

test('a card grows with what is written in it', async ({ drey }) => {
  await drey.open();
  const card = drey.card('What do I');
  const before = await size(card);
  await drey.write(card);
  for (let i = 0; i < 4; i++) {
    await drey.press('Enter');
    await drey.type(`Line ${i}`);
  }
  await expect.poll(async () => (await size(card)).height).toBeGreaterThan(before.height + 60);
  expect(await textFits(card)).toBe(true);
  await drey.press('Escape');
  await expect.poll(() => textFits(card)).toBe(true);
});

test('a group gets bigger without moving its cards', async ({ drey, page }) => {
  await drey.open();
  const group = page.locator('.react-flow__node-section');
  const cards = () => Promise.all(['Spacing', 'Retrieval'].map((title) => drey.card(title).boundingBox()));
  await page.locator('.section-label').click();
  const [before, inside] = [await size(group), await cards()];
  await drey.drag(page.locator('.react-flow__resize-control.handle.bottom.left'), { x: -60, y: 40 });
  await expect.poll(async () => (await size(group)).width - before.width).toBeGreaterThan(50);
  await expect.poll(async () => (await size(group)).height - before.height).toBeGreaterThan(30);
  expect(await cards()).toEqual(inside);
  const after = await size(group);
  await drey.press('Meta+z');
  await expect.poll(() => size(group)).toEqual(before);
  await drey.press('Meta+Shift+z');
  await expect.poll(() => size(group)).toEqual(after);
  expect(await cards()).toEqual(inside);
  await drey.saved();
  await drey.open();
  await expect(group).toBeVisible();
  const { groups } = await drey.api('boards/sample-board');
  expect(groups[0].w).toBeGreaterThan(350);
  expect(groups[0].h).toBeGreaterThan(550);
});
