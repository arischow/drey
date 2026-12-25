import { doc, expect, expectOneLine, expectOnScreen, link, paragraph, test, type Drey } from './drey.ts';

const inTrash = async (drey: Drey) => ((await drey.api('trash')) as { id: string }[]).map((item) => item.id).sort();

test('a deleted card and board wait in the trash and come back to where they were', async ({ drey, page }) => {
  const placeOfCard = async () => {
    // The height follows from the text, and is only known once the card has been shown.
    const { h, ...place } = await drey.placement('sample-spacing');
    return place;
  };
  const before = await placeOfCard();
  await drey.open();
  const row = drey.button(/^Trash/, page.locator('.sidebar'));
  await expectOnScreen(row);
  await drey.card('Spacing').click();
  await drey.button('Open at the side').click();
  await drey.button('Move card to the trash').click();
  await expect(drey.card('Spacing')).toHaveCount(0);
  await drey.button('How learning sticks').first().hover();
  await drey.button('Move How learning sticks to the trash').click();
  await expect(row).toHaveText('Trash 2');

  await drey.openTrash();
  await expect(drey.trashed('How learning sticks')).toContainText('With 4 cards on it');
  await drey.button('Restore', drey.trashed('Spacing')).click();
  await drey.button('Restore', drey.trashed('How learning sticks')).click();
  await expect(page.locator('.trash li')).toHaveCount(0);
  await expect(row).toHaveText('Trash');

  await drey.button('How learning sticks').first().click();
  await expect(drey.card('Spacing')).toBeVisible();
  await drey.saved();
  expect(await placeOfCard()).toEqual(before);
});

test('deleting a card for good asks first, and links to it keep their words', async ({ drey, page }) => {
  await drey.append('sample-forgetting', paragraph('Against it: ', link('sample-spacing'), '.'));
  await drey.open();
  // The page knows this card already, and has to notice that the link in it changed.
  await drey.openGallery();
  await drey.tile('Spacing').click();
  await drey.button('Move card to the trash').click();
  await drey.openTrash();
  await drey.button('Delete for good', drey.trashed('Spacing')).click();
  await expectOnScreen(drey.question);
  await expect(drey.question).toContainText('Delete “Spacing” for good?');
  await expect(drey.button('Cancel', drey.question)).toBeFocused();
  await drey.press('Escape');
  await expect(drey.question).toHaveCount(0);
  expect(await inTrash(drey)).toEqual(['sample-spacing']);

  await drey.button('Delete for good', drey.trashed('Spacing')).click();
  await drey.button('Delete for good', drey.question).click();
  await expect(drey.toast).toContainText('Deleted “Spacing” for good.');
  await expect(page.locator('.trash li')).toHaveCount(0);
  expect(await inTrash(drey)).toEqual([]);

  await drey.openGallery();
  await drey.tile('Forgetting curve').click();
  await expect(drey.editor).toContainText('Against it: Spacing.');
  await drey.press('Meta+ArrowDown');
  await drey.type(' Really.');
  await drey.window.locator('.card-link[data-gone]').click();
  await expect(drey.window.locator('.toast')).toContainText('That card no longer exists.');
  await drey.saved();
  // Writing in it right after doesn't make a second copy of the card.
  expect(await drey.titles('')).toEqual(['Forgetting curve', 'Retrieval practice', 'Start here', 'What do I still not get?']);
  expect((await drey.lines()).at(-1)).toContain('Really.');
});

test('emptying the trash deletes what is in it, and keeps the cards of a board', async ({ drey, page }) => {
  await drey.api('boards', 'POST', { id: 'reading', name: 'Reading list' });
  await drey.make('loose', doc('Loose card'));
  await drey.api('cards/loose', 'DELETE');
  await drey.api('boards/sample-board', 'DELETE');
  // Opening its address again goes back to the trash.
  await page.goto(`${drey.url}/#trash`);
  await expect(page).toHaveTitle('Trash – drey');
  await drey.button('Empty trash').click();
  await expect(drey.question).toContainText('Delete 1 card and 1 board for good?');
  await expect(drey.question).toContainText('Other cards on the board stay in All cards.');
  await expectOneLine(drey.question.getByRole('button'));
  // Deleted somewhere else while the question is open, so nobody has agreed to this one.
  await drey.api('cards/sample-start', 'DELETE');
  await drey.button('Delete for good', drey.question).click();
  await expect(drey.toast).toContainText('Deleted 1 card and 1 board for good.');
  await expect(page.locator('.trash strong')).toHaveText(['Start here']);
  expect(await inTrash(drey)).toEqual(['sample-start']);
  await drey.openGallery();
  await expect(page.locator('.tile')).toHaveCount(4);
});
