import { doc, expect, expectOneLine, expectOnScreen, link, paragraph, test } from './drey.ts';

test('[[ finds a card and links to it, and typing goes on', async ({ drey }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.type(' See [[');
  await expect(drey.picker.getByRole('combobox', { name: 'Link to a card' })).toBeFocused();
  await expectOnScreen(drey.picker);
  // Every card but the one this is written in.
  await expect(drey.picker.locator('li')).toHaveCount(4);
  await expect(drey.picker.locator('li strong', { hasText: 'Forgetting curve' })).toHaveCount(0);
  await drey.press('Escape');
  await expect(drey.editor).toBeFocused();
  await expect(drey.editor).toContainText('See [[');
  await drey.press('Backspace');
  await drey.press('Backspace');
  await drey.type('[[');
  await drey.pick('spacing');
  await expect(drey.links).toHaveText(['Spacing']);
  await drey.type(' and more.');
  await expect.poll(async () => (await drey.lines()).at(-1)).toMatch(/in 1885\. See \[\[sample-spacing\]\] and more\.$/);
});

test('selected words become the name of a link, which can be changed', async ({ drey, page }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  for (let i = 0; i < 5; i++) await drey.press('Shift+ArrowLeft');
  await expect.poll(() => page.evaluate(() => String(getSelection()))).toBe('1885.');
  await drey.press('Meta+k');
  await expect(drey.picker.getByRole('combobox')).toHaveValue('1885.');
  await drey.pick('spacing');
  await expect(drey.links).toHaveText(['1885.']);

  await drey.press('ArrowLeft');
  await drey.press('Meta+k');
  const name = page.getByLabel('Name of this link');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue('1885.');
  await drey.type('gaps');
  await drey.press('Enter');
  await expect(drey.links).toHaveText(['gaps']);
  // The cursor is after the link, instead of the link being selected and replaced.
  await drey.type('!');
  await expect(drey.links).toHaveText(['gaps']);
});

test('the search can create the card to link to, if there is none with that title', async ({ drey }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.press('Meta+k');
  await expect(drey.picker.getByRole('combobox')).toBeFocused();
  const create = drey.picker.locator('.create');
  await drey.type('SPACIN');
  await expect(create).toHaveText('Create “SPACIN”');
  await drey.type('G');
  await expect(create).toHaveCount(0);
  await drey.press('Meta+a');
  await drey.type('Interleaving');
  await expect(create).toHaveText('Create “Interleaving”');
  await drey.press('Enter');
  await expect(drey.links).toHaveText(['Interleaving']);
  await drey.press('Escape');
  await drey.saved();
  expect(await drey.titles('interleaving')).toEqual(['Forgetting curve', 'Interleaving']);
  // It isn't on this board, so it opens at the side.
  await drey.card('Forgetting curve').locator('.card-link').click();
  await expect(drey.side.locator('.card-title')).toHaveText('Interleaving');
  await expect(drey.cards).toHaveCount(5);
});

test('following a link on a board goes to the card there', async ({ drey }) => {
  await drey.append('sample-forgetting', paragraph(link('sample-spacing')));
  await drey.open();
  const from = drey.card('Forgetting curve');
  await from.locator('.card-link').click();
  await expect(drey.selected).toHaveText('Spacing');
  await expect(drey.side).toHaveCount(0);
  await drey.still();
  // And the same while writing.
  await drey.write(from);
  await from.locator('.card-link').click();
  await expect(drey.selected).toHaveText('Spacing');
  await expect(drey.editor).toHaveCount(0);
});

test('a card at the side can link to others, and bring one back from the trash', async ({ drey, page }) => {
  await drey.make('loose', doc('Loose card', paragraph('Not on a board.')));
  await drey.open();
  await drey.card('Forgetting curve').click();
  await drey.button('Open at the side').click();
  await expect(drey.editor).toBeFocused();
  await expectOneLine(drey.side.locator('.format-bar button'));
  await drey.press('Meta+ArrowDown');
  await drey.type(' [[');
  await expectOnScreen(drey.picker);
  await drey.pick('loose');
  await drey.saved();

  await drey.links.click();
  await expect(drey.side.locator('.card-title')).toHaveText('Loose card');
  await expect(drey.linkedFrom).toHaveText(['Forgetting curve']);
  await drey.button('Move card to the trash').click();
  const gone = page.locator('.card-link[data-gone]');
  await expect(gone).toHaveText(['Loose card']);
  await gone.click();
  await expect(drey.toast).toContainText('That card is in the trash.');
  await drey.button('Restore', drey.toast).click();
  await expect(gone).toHaveCount(0);
});

test('a link to a website', async ({ drey, page }) => {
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
