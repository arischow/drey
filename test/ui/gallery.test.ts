import { doc, expect, expectOneLine, expectOnScreen, paragraph, test } from './drey.ts';

test('All cards lists every card, finds them, and makes new ones', async ({ drey, page }) => {
  await drey.make('loose', doc('Loose card', paragraph('Not on a board.')));
  await drey.open();
  await drey.openGallery();
  await expect(page.locator('.tile')).toHaveCount(6);
  await expect(page).toHaveTitle('All cards – drey');
  await drey.press('Meta+k');
  await expect(page.getByLabel('Search cards')).toBeFocused();
  await drey.type('ebbinghaus');
  await expect(page.locator('.tile')).toHaveCount(1);
  await expect(page.locator('.count')).toHaveText('1 found');
  await expect(drey.tile('Forgetting curve')).toContainText('Ebbinghaus');
  await page.getByLabel('Search cards').fill('');
  await expect(page.locator('.tile')).toHaveCount(6);

  await drey.button('New card').click();
  await expectOnScreen(drey.window);
  await expect(drey.editor).toBeFocused();
  await expectOneLine(drey.window.locator('.format-bar button'));
  await drey.type('Desirable difficulty');
  await drey.press('Escape');
  await drey.press('Escape');
  await expect(drey.window).toHaveCount(0);
  await expect(drey.tile('Desirable difficulty')).toBeVisible();
  await drey.saved();
  expect((await drey.api('boards/sample-board')).placements).toHaveLength(5);
});

test('a tile can be dropped on a board in the sidebar', async ({ drey, page }) => {
  await drey.make('loose', doc('Loose card', paragraph('Not on a board.')));
  await drey.open();
  await drey.openGallery();
  await drey.tile('Loose card').dragTo(page.locator('.board-list li').first());
  await expect(drey.toast).toContainText('Added to “How learning sticks”.');
  await expect.poll(() => drey.placement('loose')).toBeTruthy();
});

test('All cards can show only the ones that still need a board', async ({ drey, page }) => {
  await drey.make('loose', doc('Loose card'));
  await drey.open();
  await drey.openGallery();
  await expectOneLine(page.locator('.gallery > header > *'));
  await drey.button('Not on a board 1').click();
  await expect(page.locator('.count')).toHaveText('1 of 6');
  await drey.tile('Loose card').click();
  await drey.button('Add to a board…').click();
  await drey.pick('learning');
  await drey.button('Close', drey.window).click();
  await expect(page.locator('.empty')).toHaveText('Every card is on a board.');
});

test('an open card can go on a new board, and leads to the ones it is on', async ({ drey, page }) => {
  await drey.open();
  await drey.openGallery();
  await drey.tile('Spacing').click();
  const add = drey.button('Add to a board…');
  const boards = drey.picker.locator('li');
  await add.click();
  await expect(boards).toHaveText(['How learning sticksAlready on it']);
  const [search, button, card] = await Promise.all([drey.picker, add, drey.window].map(async (part) => (await part.boundingBox())!));
  expect(search.y + search.height, 'above the button').toBeLessThanOrEqual(button.y);
  expect(search.x + search.width, 'ends where the button does').toBeCloseTo(button.x + button.width, 0);
  expect(search.y, 'inside the window').toBeGreaterThan(card.y);
  await drey.pick('Memory');
  await expect(drey.toast).toContainText('Added to “Memory”.');
  await expect(drey.window.locator('footer li')).toHaveText(['How learning sticks', 'Memory']);

  await add.click();
  await drey.type('memory');
  // There is no need for a second one.
  await expect(boards).toHaveText(['MemoryAlready on it']);
  await drey.press('Enter');
  await expect(page).toHaveTitle('Memory – drey');
  await expect(drey.selected).toHaveText('Spacing');
});

test('empty cards can be deleted, one by one or all at once', async ({ drey, page }) => {
  for (const id of ['empty', 'also-empty']) await drey.make(id, doc(''));
  await drey.open();
  await drey.openGallery();
  await drey.button('New card').click();
  await expect(drey.editor).toBeFocused();
  await drey.button('Move card to the trash').click();
  await expect(drey.window).toHaveCount(0);
  await drey.button('Delete them').click();
  await expect(drey.toast).toContainText('Deleted 2 empty cards.');
  await expect(page.locator('.tile')).toHaveCount(5);
});

test('linking and following links in the window of a card', async ({ drey }) => {
  await drey.open();
  await drey.openGallery();
  await drey.tile('Forgetting curve').click();
  await expect(drey.editor).toBeFocused();
  await drey.press('Meta+ArrowDown');
  await drey.type(' [[');
  await expectOnScreen(drey.picker);
  await drey.pick('spacing');
  await drey.links.click();
  await expect(drey.window.locator('.card-title')).toHaveText('Spacing');
  await expect(drey.linkedFrom).toHaveText(['Forgetting curve']);
  await drey.linkedFrom.getByRole('button').click();
  await expect(drey.window.locator('.card-title')).toHaveText('Forgetting curve');
  await drey.press('Escape');
  await drey.press('Escape');
  await expect(drey.window).toHaveCount(0);
  await expect(drey.tile('Forgetting curve').locator('.card-link')).toHaveText(['Spacing']);
});
