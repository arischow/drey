import type { Locator } from '@playwright/test';
import { doc, expect, expectOneLine, expectOnScreen, link, paragraph, test, text, type Drey } from './drey.ts';

const question = (drey: Drey) => drey.page.locator('dialog.confirm');
const inTrash = async (drey: Drey) => ((await drey.api('trash')) as { id: string }[]).map((item) => item.id).sort();

test('a deleted card and board wait in the trash and come back to where they were', async ({ drey, page }) => {
  await drey.api('boards', 'POST', { id: 'reading', name: 'Reading list' });
  await drey.open();
  const row = drey.button(/^Trash/, page.locator('.sidebar'));
  await expectOnScreen(row);
  // Below the boards, above the line with the settings.
  const [boards, trash, footer] = await Promise.all([page.locator('.board-list'), row, page.locator('.sidebar > footer')].map(async (l) => (await l.boundingBox())!));
  expect(trash.y).toBeGreaterThanOrEqual(boards.y + boards.height);
  expect(trash.y + trash.height).toBeLessThanOrEqual(footer.y);
  await expect(row).toHaveText('Trash');
  const icons = await page.locator('.sidebar > .row .icon, .sidebar > footer .icon').evaluateAll((all) => all.map((icon) => icon.getBoundingClientRect().x));
  expect(icons).toEqual([icons[0], icons[0], icons[0]]);

  const place = (await drey.api('boards/sample-board')).placements.find((p: { cardId: string }) => p.cardId === 'sample-spacing');
  await drey.card('Spacing').click();
  await drey.button('Open at the side').click();
  await drey.button('Move card to the trash').click();
  await expect(drey.card('Spacing')).toHaveCount(0);
  await expect(row).toHaveText('Trash 1');
  await drey.button('How learning sticks').first().hover();
  await drey.button('Move How learning sticks to the trash').click();
  await expect(row).toHaveText('Trash 2');

  await drey.openTrash();
  await expect(page.locator('.trash strong')).toHaveText(['How learning sticks', 'Spacing']);
  await expect(drey.trashed('How learning sticks')).toContainText('With 4 cards on it');
  await expectOneLine(drey.trashed('Spacing').getByRole('button'));
  const right = async (button: Locator) => { const box = (await button.boundingBox())!; return Math.round(box.x + box.width); };
  expect(await right(drey.button('Empty trash'))).toBe(await right(drey.button('Delete for good', drey.trashed('Spacing'))));
  // In a small window too, it says in full when something was deleted.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 700, height: 520 });
  await expectOnScreen(drey.button('Delete for good', drey.trashed('Spacing')));
  expect(await page.locator('.trash .where').evaluateAll((all) => all.filter((where) => where.scrollWidth > where.clientWidth).length)).toBe(0);
  await page.setViewportSize(size);
  await drey.button('Restore', drey.trashed('Spacing')).click();
  await expect(drey.toast).toContainText('Restored “Spacing”.');
  await drey.button('Restore', drey.trashed('How learning sticks')).click();
  await expect(page.locator('.trash li')).toHaveCount(0);
  await expect(page.locator('.empty')).toBeVisible();
  await expect(drey.button('Empty trash')).toBeDisabled();
  // It stays on this page, and the next thing can be restored too.
  await expect(page).toHaveTitle('Trash – drey');
  await expect(row).toHaveText('Trash');

  await drey.button('How learning sticks').first().click();
  await expect(drey.card('Spacing')).toBeVisible();
  await drey.saved();
  const { placements } = await drey.api('boards/sample-board');
  expect(placements.find((p: { cardId: string }) => p.cardId === 'sample-spacing')).toMatchObject({ id: place.id, x: place.x, y: place.y, w: place.w });
});

test('deleting a card for good asks first, and links to it keep their words', async ({ drey, page }) => {
  await drey.change('sample-forgetting', (d) => ({ ...d, content: [...d.content!, paragraph(text('Against it: '), link('sample-spacing'), text('.'))] }));
  await drey.open();
  // The page knows this card already, and has to notice that the link in it changed.
  await drey.openGallery();
  await drey.tile('Spacing').click();
  await drey.button('Move card to the trash').click();
  await drey.openTrash();
  await drey.button('Delete for good', drey.trashed('Spacing')).click();
  await expectOnScreen(question(drey));
  await expect(question(drey)).toContainText('Delete “Spacing” for good?');
  await expect(drey.button('Cancel', question(drey))).toBeFocused();
  await drey.press('Escape');
  await expect(question(drey)).toHaveCount(0);
  await expect(drey.trashed('Spacing')).toBeVisible();
  expect(await inTrash(drey)).toEqual(['sample-spacing']);

  await drey.button('Delete for good', drey.trashed('Spacing')).click();
  await drey.button('Delete for good', question(drey)).click();
  await expect(drey.toast).toContainText('Deleted “Spacing” for good.');
  await expect(page.locator('.trash li')).toHaveCount(0);
  expect(await inTrash(drey)).toEqual([]);

  await drey.openGallery();
  await expect(drey.tile('Forgetting curve')).toContainText('Against it: Spacing.');
  await expect(drey.tile('Spacing')).toHaveCount(0);
  await drey.tile('Forgetting curve').click();
  await expect(drey.editor).toContainText('Against it: Spacing.');
  await drey.press('Meta+ArrowDown');
  await drey.type(' Really.');
  await drey.window.locator('.card-link[data-gone]').click();
  await expect(drey.window.locator('.toast')).toContainText('That card no longer exists.');
  await drey.saved();
  // Writing in it right after doesn't make a second copy of the card.
  expect(await drey.titles('')).toEqual(['Forgetting curve', 'Retrieval practice', 'Start here', 'What do I still not get?']);
  expect(JSON.stringify(await drey.api('cards/sample-forgetting'))).toContain('Really.');
});

test('emptying the trash deletes what is in it, and keeps the cards of a board', async ({ drey, page }) => {
  await drey.api('boards', 'POST', { id: 'reading', name: 'Reading list' });
  await drey.make('loose', doc([text('Loose card')]));
  await drey.api('cards/loose', 'DELETE');
  await drey.api('boards/sample-board', 'DELETE');
  // Opening its address again goes back to the trash.
  await page.goto(`${drey.url}/#trash`);
  await expect(page).toHaveTitle('Trash – drey');
  await drey.button('Empty trash').click();
  await expect(question(drey)).toContainText('Delete 1 card and 1 board for good?');
  await expect(question(drey)).toContainText('Other cards on the board stay in All cards.');
  await expectOneLine(question(drey).getByRole('button'));
  // Deleted somewhere else while the question is open, so nobody has agreed to this one.
  await drey.api('cards/sample-start', 'DELETE');
  await drey.button('Delete for good', question(drey)).click();
  await expect(drey.toast).toContainText('Deleted 1 card and 1 board for good.');
  await expect(page.locator('.trash strong')).toHaveText(['Start here']);
  expect(await inTrash(drey)).toEqual(['sample-start']);
  await drey.openGallery();
  await expect(page.locator('.tile')).toHaveCount(4);
});

test('a second window follows what happens to the trash', async ({ drey, page, context }) => {
  await drey.change('sample-forgetting', (d) => ({ ...d, content: [...d.content!, paragraph(link('sample-spacing'))] }));
  await drey.api('cards/sample-spacing', 'DELETE');
  await page.goto(drey.url);
  const other = await context.newPage();
  await other.goto(drey.url);
  const count = other.locator('.sidebar .count');
  await expect(count).toHaveText('1');
  await expect(other.locator('.card-link[data-gone]')).toHaveText('Spacing');
  await drey.openTrash();
  await drey.button('Delete for good', drey.trashed('Spacing')).click();
  await drey.button('Delete for good', question(drey)).click();
  await expect(count).toHaveCount(0);
  await expect(other.locator('.card-link[data-gone]')).toHaveText('Spacing');
});
