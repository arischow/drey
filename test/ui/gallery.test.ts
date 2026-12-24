import { doc, expect, expectOneLine, expectOnScreen, link, paragraph, test, text } from './drey.ts';

test('All cards lists every card, finds them, and makes new ones', async ({ drey, page }) => {
  await drey.make('loose', doc([text('Loose card')], paragraph(text('Not on a board.'))));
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
  await drey.make('loose', doc([text('Loose card')], paragraph(text('Not on a board.'))));
  await drey.open();
  await drey.openGallery();
  await drey.tile('Loose card').dragTo(page.locator('.board-list li').first());
  await expect(drey.toast).toContainText('Added to “How learning sticks”.');
  await expect.poll(async () => (await drey.api('boards/sample-board')).placements.length).toBe(6);
});

test('All cards can show only the ones that still need a board', async ({ drey, page }) => {
  await drey.make('loose', doc([text('Loose card')]));
  await drey.open();
  await drey.openGallery();
  await expectOneLine(page.locator('.gallery > header > *'));
  await drey.button('Not on a board 1').click();
  await expect(page.locator('.count')).toHaveText('1 of 6');
  await drey.tile('Loose card').click();
  await drey.window.getByLabel('Add to a board').selectOption('How learning sticks');
  await drey.button('Close', drey.window).click();
  await expect(page.locator('.empty')).toHaveText('Every card is on a board.');
});

test('empty cards can be deleted, one by one or all at once', async ({ drey, page }) => {
  for (const id of ['empty', 'also-empty']) await drey.make(id, doc([]));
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

test('linking and following links in the window of a card', async ({ drey, page }) => {
  await drey.open();
  await drey.openGallery();
  await drey.tile('Forgetting curve').click();
  await expect(drey.editor).toBeFocused();
  await drey.press('Meta+ArrowDown');
  await drey.type(' ');
  await drey.press('Meta+k');
  await expect(drey.window.getByRole('combobox', { name: 'Link to a card' })).toBeFocused();
  await expectOnScreen(drey.picker);
  await drey.press('Escape');
  await expect(drey.picker).toHaveCount(0);
  await expect(drey.window).toBeVisible();
  await expect(drey.editor).toBeFocused();
  await drey.type('[[');
  await drey.picker.locator('li', { hasText: /^Spacing/ }).click();
  await expect(drey.links).toHaveText(['Spacing']);
  await expect(drey.editor).toBeFocused();
  await drey.press('Meta+k');
  await expect(drey.picker.getByRole('combobox')).toBeFocused();
  await drey.type('Desirable difficulty');
  await drey.picker.locator('.create').click();
  await expect(drey.links).toHaveText(['Spacing', 'Desirable difficulty']);
  await expect(drey.editor).toBeFocused();

  await drey.press('ArrowLeft');
  await drey.press('Meta+k');
  await expect(page.getByLabel('Name of this link')).toBeFocused();
  await drey.press('Escape');
  await expect(page.getByLabel('Name of this link')).toHaveCount(0);
  await expect(drey.window).toBeVisible();

  await drey.links.nth(1).click();
  await expect(drey.window.locator('.card-title')).toHaveText('Desirable difficulty');
  await expect(drey.linkedFrom).toHaveText(['Forgetting curve']);
  await drey.linkedFrom.getByRole('button').click();
  await expect(drey.window.locator('.card-title')).toHaveText('Forgetting curve');
  await drey.press('Escape');
  await drey.press('Escape');
  await expect(drey.window).toHaveCount(0);
  await expect(drey.tile('Forgetting curve').locator('.card-link')).toHaveText(['Spacing', 'Desirable difficulty']);
});

test('on a slow computer, the search for a card to link to stays open', async ({ drey, page }) => {
  await drey.open();
  await drey.openGallery();
  // Anything that the page puts off until the next frame comes half a second later.
  await page.evaluate(() => { window.requestAnimationFrame = (draw) => window.setTimeout(() => draw(performance.now()), 500); });
  await drey.tile('Forgetting curve').click();
  await expect(drey.editor).toBeFocused();
  await drey.press('Meta+k');
  await expect(drey.picker.getByRole('combobox')).toBeFocused();
  await page.waitForTimeout(700);
  await expect(drey.picker.getByRole('combobox')).toBeFocused();
});

test('writing in a long card starts at the end of it', async ({ drey }) => {
  await drey.make('long', doc([text('Long card')], ...Array.from({ length: 80 }, (_, i) => paragraph(text(`Line ${i + 1}`)))));
  await drey.open();
  await drey.openGallery();
  await drey.tile('Long card').click();
  await expect(drey.editor).toBeFocused();
  await expect(drey.editor.locator('p').last()).toBeInViewport();
  await drey.type(', the end');
  await expect(drey.editor.locator('p').last()).toHaveText('Line 80, the end');
});

test('a card in the trash can be brought back from a link to it', async ({ drey, page }) => {
  await drey.change('sample-forgetting', (d) => ({ ...d, content: [...d.content!, paragraph(link('sample-spacing'))] }));
  await drey.open();
  await drey.openGallery();
  await drey.tile('Spacing').click();
  await drey.button('Move card to the trash').click();
  await expect(drey.window).toHaveCount(0);
  await expect(drey.tile('Spacing')).toHaveCount(0);
  await drey.tile('Forgetting curve').click();
  await drey.window.locator('.card-link[data-gone]').click();
  const message = drey.window.locator('.toast');
  await expect(message).toContainText('That card is in the trash.');
  await drey.button('Restore', message).click();
  await expect(page.locator('.card-link[data-gone]')).toHaveCount(0);
  await drey.window.locator('.card-link').click();
  await expect(drey.window.locator('.card-title')).toHaveText('Spacing');
});

test('a long title in All cards goes on in the next line, with room below it', async ({ drey }) => {
  const title = 'What spacing, testing and sleep have to do with each other, and with forgetting';
  await drey.make('long-title', doc([text(title)], { type: 'heading', attrs: { level: 1 }, content: [text('A heading')] }));
  await drey.open();
  await drey.openGallery();
  const tile = drey.tile(title);
  // The titles are there a moment before the rest of the cards, with only the words of it below them.
  await expect(tile.locator('h1', { hasText: 'A heading' })).toBeVisible();
  const { edge, words, lines, gap } = await tile.evaluate((element) => {
    const [name, heading] = element.querySelectorAll('h1');
    // How wide the words are, and not only the line they are in.
    const range = document.createRange();
    range.selectNodeContents(name!);
    const [box, below] = [name!.getBoundingClientRect(), heading!.getBoundingClientRect()];
    return {
      edge: element.getBoundingClientRect().right, words: range.getBoundingClientRect().right,
      lines: box.height / parseFloat(getComputedStyle(name!).lineHeight), gap: below.top - box.bottom,
    };
  });
  expect(words).toBeLessThan(edge - 10);
  expect(lines).toBeGreaterThan(1.9);
  expect(gap).toBeGreaterThan(4);
});
