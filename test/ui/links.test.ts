import { doc, expect, expectOneLine, expectOnScreen, link, paragraph, test, text } from './drey.ts';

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
  await expect(drey.picker).toHaveCount(0);
  await expect(drey.editor).toBeFocused();
  await expect(drey.editor).toContainText('See [[');
  await drey.press('Backspace');
  await drey.press('Backspace');
  await drey.type('[[');
  await drey.pick('spacing');
  await expect(drey.links).toHaveText(['Spacing']);
  await drey.type(' and more.');
  await expect(drey.editor.locator('p').last()).toHaveText(/in 1885\. See .?Spacing.? and more\.$/);
  await drey.press('Escape');
  await drey.saved();
  expect((await drey.api('cards/sample-forgetting')).doc.content.at(-1).content.slice(-2)).toEqual([link('sample-spacing'), text(' and more.')]);
});

test('a link can have its own name', async ({ drey, page }) => {
  await drey.change('sample-forgetting', (d) => ({ ...d, content: [...d.content!, paragraph(link('sample-spacing'))] }));
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.press('ArrowLeft');
  await expect(drey.editor.locator('.card-link.ProseMirror-selectednode')).toHaveCount(1);
  await drey.press('Meta+k');
  const name = page.getByLabel('Name of this link');
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('placeholder', 'Spacing');
  await drey.type('gaps between sessions');
  await drey.press('Enter');
  await expect(drey.links).toHaveText(['gaps between sessions']);
  // The cursor is after the link, instead of the link being selected and replaced.
  await drey.type('X');
  await expect(drey.links).toHaveText(['gaps between sessions']);
  await drey.press('Backspace');
  await drey.press('ArrowLeft');
  await drey.press('Meta+k');
  await expect(name).toHaveValue('gaps between sessions');
  await drey.press('Backspace');
  await drey.press('Enter');
  await expect(drey.links).toHaveText(['Spacing']);
});

test('selected words become the name of the link', async ({ drey, page }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  for (let i = 0; i < 5; i++) await drey.press('Shift+ArrowLeft');
  await expect.poll(() => page.evaluate(() => String(getSelection()))).toBe('1885.');
  await drey.press('Meta+k');
  const search = drey.picker.getByRole('combobox');
  await expect(search).toHaveValue('1885.');
  await drey.press('Meta+k');
  await expect(drey.picker).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => String(getSelection()))).toBe('1885.');
  await drey.press('Meta+k');
  await drey.pick('retrieval');
  await expect(drey.links).toHaveText(['1885.']);
});

test('the search can create the card to link to', async ({ drey }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.press('Meta+k');
  await expect(drey.picker.getByRole('combobox')).toBeFocused();
  await drey.type('Interleaving');
  await expect(drey.picker.locator('.create')).toHaveText('Create “Interleaving”');
  await drey.press('Enter');
  await expect(drey.links).toHaveText(['Interleaving']);
  await drey.press('Escape');
  await drey.saved();
  expect(await drey.titles('interleaving')).toEqual(['Forgetting curve', 'Interleaving']);
  expect((await drey.api('boards/sample-board')).placements).toHaveLength(5);
  // It isn't on this board, so it opens at the side.
  await drey.card('Forgetting curve').locator('.card-link').click();
  await expect(drey.side.locator('.card-title')).toHaveText('Interleaving');
  await expect(drey.linkedFrom).toHaveText(['Forgetting curve']);
  await drey.linkedFrom.getByRole('button').click();
  await expect(drey.selected).toHaveText('Forgetting curve');
  await expect(drey.side.locator('.card-title')).toHaveText('Interleaving');
});

test('following a link on a board goes to the card there', async ({ drey }) => {
  await drey.change('sample-forgetting', (d) => ({ ...d, content: [...d.content!, paragraph(link('sample-spacing'))] }));
  await drey.open();
  const from = drey.card('Forgetting curve');
  await from.locator('.card-link').click();
  await expect(drey.selected).toHaveText('Spacing');
  await expect(drey.side).toHaveCount(0);
  await expect(drey.editor).toHaveCount(0);
  await drey.press('Enter');
  await expect(drey.editor.locator('.card-title')).toHaveText('Spacing');
  await drey.press('Escape');
  await drey.still();
  // And the same while writing.
  await drey.write(from);
  await from.locator('.card-link').click();
  await expect(drey.selected).toHaveText('Spacing');
  await expect(drey.editor).toHaveCount(0);
  await drey.still();
  await drey.write(from);
  await from.locator('.card-link').click({ modifiers: ['Meta'] });
  await expect(from.locator('.card-link.ProseMirror-selectednode')).toHaveCount(1);
  await expect(drey.editor).toHaveCount(1);
});

test('linking from a card at the side, and renaming what it links to', async ({ drey, page }) => {
  await drey.make('loose', doc([text('Loose card')], paragraph(text('Not on a board. '), link('sample-spacing'))));
  await drey.open();
  await drey.card('Forgetting curve').click();
  await drey.button('Open at the side').click();
  const editor = drey.side.locator('.ProseMirror');
  await expect(editor).toBeFocused();
  await expectOneLine(drey.side.locator('.format-bar button'));
  await drey.press('Meta+ArrowDown');
  await drey.type(' [[');
  await expectOnScreen(drey.picker);
  await drey.pick('spacing');
  await drey.type(' then [[');
  await drey.pick('loose');
  await drey.type(' end');
  await expect(drey.links).toHaveText(['Spacing', 'Loose card']);
  await drey.saved();

  await editor.locator('.card-link').first().click();
  await expect(drey.selected).toHaveText('Spacing');
  await expect(editor.locator('.card-title')).toHaveText('Forgetting curve');
  await drey.still();

  await drey.card('Spacing').locator('.card-title').dblclick();
  const title = drey.cards.locator('.ProseMirror .card-title');
  await expect(title).toBeVisible();
  await title.click();
  await drey.press('Meta+ArrowRight');
  await drey.type(' effect');
  await expect(drey.side.locator('.card-link')).toHaveText(['Spacing effect', 'Loose card']);
  await drey.press('Escape');
  await drey.saved();
  expect(await drey.titles('spacing effect')).toEqual(['Forgetting curve', 'Loose card', 'Spacing effect']);

  await drey.side.locator('.card-link', { hasText: 'Loose card' }).click();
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

test('clicking the empty board closes the search and stops writing', async ({ drey, page }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.press('Meta+k');
  await expect(drey.picker).toBeVisible();
  await page.locator('.react-flow__pane').click({ position: { x: 40, y: 700 } });
  await expect(drey.picker).toHaveCount(0);
  await expect(drey.editor).toHaveCount(0);
});

test('titles made of links to each other still say something', async ({ drey }) => {
  await drey.make('a', doc([text('Massing or '), link('b')]));
  await drey.make('b', doc([text('Cramming or ')]));
  await drey.change('b', (d) => ({ ...d, content: [{ type: 'title', content: [text('Cramming or '), link('a')] }] }));
  await drey.make('c', doc([link('a')], paragraph(text('See '), link('a', 'my name'))));
  await drey.make('x', doc([link('y')]));
  await drey.make('y', doc([link('x')]));
  await drey.open();
  await drey.openGallery();
  await expect(drey.tile('Massing or Cramming or')).toHaveCount(2);
  await expect(drey.tile('Cramming or Massing or')).toHaveCount(1);
  await expect(drey.tile('Untitled')).toHaveCount(2);
});

test('a title can have a link in it', async ({ drey }) => {
  await drey.open();
  await drey.write(drey.card('Spacing'));
  await drey.editor.locator('.card-title').click();
  await drey.press('Meta+ArrowRight');
  await drey.type(' vs [[');
  await drey.pick('forgetting');
  await drey.type('!');
  await drey.press('Escape');
  await drey.saved();
  await expect(drey.card('Spacing').locator('.card-title')).toHaveText(/^Spacing vs .?Forgetting curve.?!$/);
  expect(await drey.titles('vs')).toEqual(['Spacing vs Forgetting curve!']);
});

test('there are no links in code', async ({ drey }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.press('Enter');
  await drey.button('Code block').click();
  await drey.type('a[[1]]');
  await expect(drey.editor.locator('pre')).toHaveText('a[[1]]');
  await expect(drey.button('Link to a card')).toBeDisabled();
  await drey.press('Meta+k');
  await expect(drey.picker).toHaveCount(0);
});

test('links survive copying, and undoing a block of code', async ({ drey, page }) => {
  await drey.change('sample-question', (d) => ({ ...d, content: [d.content![0], paragraph(text('See '), link('sample-spacing'), text(' and '), link('sample-spacing', 'my name'))] }));
  await drey.open();
  await drey.write(drey.card('What do I'));
  await drey.editor.locator('p').click({ clickCount: 3, position: { x: 8, y: 10 } });
  // Without the real clipboard, which belongs to whoever is using this computer.
  const words = await page.evaluate(() => {
    const send = (type: string, clipboardData: DataTransfer) =>
      document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent(type, { clipboardData, bubbles: true, cancelable: true }));
    const data = new DataTransfer();
    send('copy', data);
    Object.assign(window, { paste: () => send('paste', data) });
    return data.getData('text/plain');
  });
  expect(words).toBe('See Spacing and my name');
  await drey.press('ArrowRight');
  await drey.press('Enter');
  await page.evaluate(() => (window as unknown as { paste: () => void }).paste());
  await expect(drey.links).toHaveText(['Spacing', 'my name', 'Spacing', 'my name']);
  // Undo takes back everything that was done within half a second.
  await page.waitForTimeout(600);
  await drey.button('Code block').click();
  await expect(drey.editor.locator('pre')).toHaveText('See Spacing and my name');
  await drey.press('Meta+z');
  await expect(drey.links).toHaveCount(4);
});
