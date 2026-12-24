import { doc, expect, expectOnScreen, paragraph, test, text } from './drey.ts';

test('⌘K adds a card to the board, or goes to one that is already there', async ({ drey }) => {
  await drey.make('loose', doc([text('Loose card')], paragraph(text('Not on a board.'))));
  await drey.open();
  await drey.press('Meta+k');
  await expect(drey.picker.getByRole('combobox', { name: 'Find a card' })).toBeFocused();
  await expectOnScreen(drey.picker);
  await expect(drey.picker.locator('li strong').first()).toHaveText('Loose card');
  await drey.type('nothing like this');
  await expect(drey.picker).toContainText('No cards mention');
  await expect(drey.picker.locator('.create')).toHaveCount(0);
  await drey.press('Meta+k');
  await expect(drey.picker).toHaveCount(0);

  await drey.button('Add existing').click();
  await expect(drey.picker.getByRole('combobox')).toBeFocused();
  await drey.type('spacing');
  await drey.press('Enter');
  await expect(drey.selected).toHaveText('Spacing');
  await expect(drey.cards).toHaveCount(5);
  await drey.press('Meta+k');
  await expect(drey.picker.getByRole('combobox')).toBeFocused();
  await drey.type('loose');
  await drey.press('Enter');
  await expect(drey.card('Loose card')).toBeVisible();
  await expect(drey.cards).toHaveCount(6);
});

test('the search for a link offers a new card only when there is none with that title', async ({ drey }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.button('Link to a card').click();
  await expect(drey.picker.getByRole('combobox', { name: 'Link to a card' })).toBeFocused();
  await drey.type('SPACIN');
  await expect(drey.picker.locator('.create')).toHaveText('Create “SPACIN”');
  const chosen = drey.picker.locator('li[aria-selected=true]');
  await drey.press('ArrowUp');
  await expect(chosen).toHaveText('Create “SPACIN”');
  await drey.press('ArrowDown');
  await expect(chosen.locator('strong')).toHaveText('Spacing');
  await drey.type('G');
  await expect(drey.picker.locator('.create')).toHaveCount(0);
  await expect(chosen.locator('strong')).toHaveText('Spacing');
});

test('a website link', async ({ drey, page }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.type(' ');
  await drey.button('Link to a website').click();
  await expect(page.getByLabel('Link address')).toBeFocused();
  await drey.type('example.com');
  await drey.press('Enter');
  await expect(drey.editor.locator('a')).toHaveText('example.com');
  await expect(drey.editor.locator('a')).toHaveAttribute('href', 'https://example.com');
  await expect(drey.editor).toBeFocused();
});

test('the search fits in a small window', async ({ drey, page }) => {
  await page.setViewportSize({ width: 700, height: 520 });
  await drey.open();
  await drey.write(drey.card('What do I'));
  await drey.press('Meta+k');
  await expect(drey.picker.locator('li')).toHaveCount(4);
  await expectOnScreen(drey.picker);
  expect((await drey.picker.boundingBox())!.height).toBeGreaterThan(120);
});
