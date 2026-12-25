import { doc, expect, expectOneLine, expectOnScreen, paragraph, test } from './drey.ts';

test('opens on the sample board, with everything in view', async ({ drey, page }) => {
  await drey.open();
  await expect(page).toHaveTitle('How learning sticks – drey');
  await expect(page.locator('.link-label')).toHaveText(['slowed by', 'slowed by', 'answer from memory']);
  await expect(page.locator('.section-label')).toHaveText('What works against it');
  for (const card of await drey.cards.all()) await expectOnScreen(card);
  await expectOnScreen(page.locator('.bottom-bar'));
  await expectOneLine(page.locator('.bottom-bar button'));
  expect(await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
});

test('a card written on an empty spot is still there after opening the page again', async ({ drey, page }) => {
  await drey.open();
  const board = page.locator('.react-flow__pane');
  await board.dblclick({ position: { x: 160, y: 700 } });
  await expect(drey.editor).toBeFocused();
  await drey.type('Interleaving');
  await drey.press('Enter');
  await drey.type('Mix the topics.');
  // A click on the empty board closes the search, and stops writing.
  await drey.press('Meta+k');
  await expect(drey.picker).toBeVisible();
  await board.click({ position: { x: 40, y: 40 } });
  await expect(drey.picker).toHaveCount(0);
  await expect(drey.editor).toHaveCount(0);
  await drey.saved();
  await drey.open();
  await expect(drey.cards).toHaveCount(6);
  await expect(drey.card('Interleaving')).toContainText('Mix the topics.');
});

test('a new card disappears if it stays empty, and Enter writes in the selected one', async ({ drey }) => {
  // The page deletes the empty card from the server too, which may not have it yet.
  drey.expected = [/404.*\/api\/cards\//];
  await drey.open();
  await drey.press('n');
  await expect(drey.editor).toBeFocused();
  await expect(drey.cards).toHaveCount(6);
  await drey.press('Escape');
  await expect(drey.cards).toHaveCount(5);
  await drey.button('New card').click();
  await expect(drey.editor).toBeFocused();
  await drey.type('Kept');
  await drey.press('Escape');
  await expect(drey.selected).toHaveText('Kept');
  await drey.press('Enter');
  await expect(drey.editor).toBeFocused();
  await drey.type(' for good');
  await drey.press('Escape');
  await expect(drey.card('Kept for good')).toBeVisible();
});

test('the buttons above a card format its text', async ({ drey }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await expectOnScreen(drey.page.locator('.format-bar'));
  await expectOneLine(drey.page.locator('.format-bar button'));
  await drey.press('Enter');
  await drey.button('Bold').click();
  await drey.type('strong');
  await drey.button('Bold').click();
  await drey.press('Enter');
  await drey.button('To-do list').click();
  await drey.type('first');
  await drey.press('Escape');
  const card = drey.card('Forgetting curve');
  await expect(card.locator('strong')).toHaveText('strong');
  await card.getByRole('checkbox').check();
  await drey.saved();
  await drey.open();
  await expect(card.locator('strong')).toHaveText('strong');
  await expect(card.getByRole('checkbox')).toBeChecked();
});

test('dragging moves a card, and undo puts it back', async ({ drey }) => {
  await drey.open();
  const before = await drey.placement('sample-question');
  await drey.drag(drey.card('What do I'), { x: 100, y: 80 });
  await drey.saved();
  const after = await drey.placement('sample-question');
  expect(after.x).toBeGreaterThan(before.x + 50);
  expect(after.y).toBeGreaterThan(before.y + 40);
  await drey.press('Meta+z');
  await drey.saved();
  expect(await drey.placement('sample-question')).toMatchObject({ x: before.x, y: before.y });
});

test('dragging from a dot connects two cards, or makes a new one', async ({ drey, page }) => {
  await drey.open();
  const lines = page.locator('.react-flow__edge');
  await expect(lines).toHaveCount(3);
  const from = drey.card('Start here');
  const dot = from.getByLabel('Connect from bottom');
  const middle = async (what: typeof dot) => { const box = (await what.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  await from.hover();
  const [start, other] = [await middle(dot), await middle(drey.card('What do I'))];
  await drey.drag(dot, { x: other.x - start.x, y: other.y - start.y });
  await expect(lines).toHaveCount(4);
  await from.hover();
  await drey.drag(dot, { y: 160 });
  await expect(drey.editor).toBeFocused();
  await drey.type('Follow-up');
  await drey.press('Escape');
  await expect(lines).toHaveCount(5);
  await drey.saved();
  await drey.open();
  await expect(lines).toHaveCount(5);
  await expect(drey.card('Follow-up')).toBeVisible();
});

test('a connection can get a label', async ({ drey, page }) => {
  await drey.open();
  await page.locator('.link-label button', { hasText: 'answer from memory' }).dblclick();
  await expect(page.getByLabel('Connection label')).toBeFocused();
  await drey.type('test yourself');
  await drey.press('Enter');
  await expect(page.locator('.link-label', { hasText: 'test yourself' })).toBeVisible();
});

test('several cards can be coloured, grouped and taken off the board together', async ({ drey, page }) => {
  await drey.open();
  await drey.card('Start here').click();
  await drey.card('Forgetting curve').click({ modifiers: ['Meta'] });
  const bar = page.locator('.node-bar');
  await expectOnScreen(bar);
  await drey.button('Purple', bar).click();
  await expect(page.locator('.card[data-color="6"]')).toHaveCount(2);
  await drey.button('Group', bar).click();
  await expect(page.locator('.section')).toHaveCount(2);
  await drey.card('Start here').click();
  await drey.card('Forgetting curve').click({ modifiers: ['Meta'] });
  await drey.press('Delete');
  await expect(drey.cards).toHaveCount(3);
  await expect(drey.toast).toContainText('Removed 2 cards from this board.');
  await drey.button('Undo', drey.toast).click();
  await expect(drey.cards).toHaveCount(5);
});

test('boards can be made, renamed, moved to the trash and brought back', async ({ drey, page }) => {
  await drey.open();
  await drey.button('New board').click();
  await expect(page.getByLabel('Board name')).toBeFocused();
  await drey.type('Reading list');
  await drey.press('Enter');
  await expect(page).toHaveTitle('Reading list – drey');
  await expect(page.getByText('Double-click anywhere to write your first card')).toBeVisible();
  await drey.button('How learning sticks').first().click();
  await expect(drey.cards).toHaveCount(5);
  await drey.button('Reading list').first().hover();
  await drey.button('Move Reading list to the trash').click();
  await expect(drey.toast).toContainText('Moved “Reading list” to the trash.');
  await expect(page.locator('.board-list li')).toHaveCount(1);
  await drey.button('Undo', drey.toast).click();
  await expect(page.locator('.board-list li')).toHaveText(['How learning sticks', 'Reading list']);
});

test('⌘K adds a card to the board, or goes to one that is already there', async ({ drey }) => {
  await drey.make('loose', doc('Loose card', paragraph('Not on a board.')));
  await drey.open();
  await drey.press('Meta+k');
  const search = drey.picker.getByRole('combobox', { name: 'Find a card' });
  await expect(search).toBeFocused();
  await expectOnScreen(drey.picker);
  await drey.type('nothing like this');
  await expect(drey.picker).toContainText('No cards mention');
  await drey.press('Meta+a');
  await drey.type('spacing');
  await drey.press('Enter');
  await expect(drey.selected).toHaveText('Spacing');
  await expect(drey.cards).toHaveCount(5);

  await drey.button('Add existing').click();
  await expect(search).toBeFocused();
  await drey.type('loose');
  await drey.press('Enter');
  await expect(drey.card('Loose card')).toBeVisible();
  await expect(drey.cards).toHaveCount(6);
});

test('zooming in, out and back to everything', async ({ drey, page }) => {
  await drey.open();
  const zoom = page.locator('.zoom');
  const start = await zoom.textContent();
  await drey.button('Zoom in').click();
  await expect(zoom).not.toHaveText(start!);
  await drey.still();
  await drey.press('Shift+Digit1');
  await expect(zoom).toHaveText(start!);
});

test('the tools and the search fit in a small window', async ({ drey, page }) => {
  await page.setViewportSize({ width: 700, height: 520 });
  await drey.open();
  await expectOnScreen(page.locator('.bottom-bar'));
  await expectOnScreen(page.locator('.sidebar'));
  await expectOneLine(page.locator('.bottom-bar button:visible'));
  await drey.write(drey.card('What do I'));
  await drey.press('Meta+k');
  await expect(drey.picker.locator('li')).toHaveCount(4);
  await expectOnScreen(drey.picker);
  expect((await drey.picker.boundingBox())!.height).toBeGreaterThan(120);
  await drey.press('Escape');
  await drey.press('Escape');
  await drey.button('Open at the side').click();
  await drey.button('Add to a board…').click();
  await expectOnScreen(drey.picker);
  await drey.press('Escape');
  await expect(drey.picker).toHaveCount(0);
  await expect(drey.editor).toBeFocused();
});
