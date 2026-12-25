import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { expect, link, paragraph, test } from './drey.ts';

test('words written while the server is gone are saved when it comes back', async ({ drey, page }) => {
  drey.expected = [/Save failed/, /Failed to load resource/, /Load failed/, /Could not connect/];
  await drey.open();
  await drey.write(drey.card('Spacing'));
  await drey.stop();
  await drey.type(' Not lost.');
  await expect(page.getByRole('alert')).toContainText('Your changes aren’t saving.');
  await drey.start();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await drey.saved();
  expect(JSON.stringify(await drey.api('cards/sample-spacing'))).toContain('Not lost.');
});

test('a second window follows the first', async ({ drey, page, context }) => {
  await drey.append('sample-forgetting', paragraph(link('sample-spacing')));
  await drey.open();
  const other = await context.newPage();
  await other.goto(drey.url);
  await expect(other.locator('.card-link')).toHaveText('Spacing');
  await drey.write(drey.card('Spacing'));
  await drey.editor.locator('.card-title').click();
  await drey.press('Meta+ArrowRight');
  await drey.type(' effect');
  await drey.press('Escape');
  await expect(page.locator('.card-link')).toHaveText('Spacing effect');
  await expect(other.locator('.card-link')).toHaveText('Spacing effect');

  // The card is open in the second window when it's deleted in the first.
  await other.locator('.card-link').click();
  await other.getByRole('button', { name: 'Open at the side' }).click();
  await expect(other.locator('.panel-side')).toBeVisible();
  const count = other.locator('.sidebar .count');
  await drey.card('Spacing').click();
  await drey.button('Open at the side').click();
  await drey.button('Move card to the trash').click();
  await expect(count).toHaveText('1');
  await expect(other.locator('.panel-side')).toHaveCount(0);
  await expect(other.locator('.toast')).toContainText('This card was deleted in another window.');
  await drey.openTrash();
  await drey.button('Delete for good', drey.trashed('Spacing effect')).click();
  await drey.button('Delete for good', drey.question).click();
  await expect(count).toHaveCount(0);
  await expect(other.locator('.card-link[data-gone]')).toHaveText('Spacing effect');
});

test('words written in a card that was changed or deleted somewhere else are kept', async ({ drey, page }) => {
  drey.expected = [/(404|409).*\/api\/cards\//];
  // Someone goes on writing while drey saves their version.
  await page.route('**/api/cards', async (route) => {
    await page.keyboard.insertText(' lost.');
    await route.continue();
  }, { times: 2 });
  await drey.open();
  await drey.write(drey.card('Spacing'));
  await drey.append('sample-spacing', paragraph('From somewhere else.'));
  await page.keyboard.insertText(' Not');
  await expect(drey.toast).toContainText('This card was also edited in another window. Your version is saved as a separate card.');
  await expect(drey.card('Spacing')).toContainText('From somewhere else.');

  await drey.write(drey.card('Forgetting curve'));
  await drey.api('cards/sample-forgetting', 'DELETE');
  await page.keyboard.insertText(' Not');
  await expect(drey.toast).toContainText('This card was deleted in another window. Your version is saved as a separate card.');
  await expect(drey.card('Forgetting curve')).toHaveCount(0);
  expect(await drey.titles('Not lost')).toEqual(['Forgetting curve (your copy)', 'Spacing (your copy)']);
});

test('Settings exports everything and backs up', async ({ drey, page }) => {
  await drey.append('sample-forgetting', paragraph(link('sample-spacing'), ' ', link('sample-question', 'open')));
  await page.goto(drey.url);
  await drey.button('Settings').click();
  const settings = page.locator('dialog.settings');
  const [download] = await Promise.all([page.waitForEvent('download'), drey.button('Export everything').click()]);
  expect(download.suggestedFilename()).toMatch(/^drey-export-\d{4}-\d\d-\d\d\.zip$/);
  const files = unzipSync(await readFile(await download.path()));
  const card = Object.keys(files).find((name) => name.endsWith('Forgetting curve.md'))!;
  expect(strFromU8(files[card])).toContain('[Spacing](Spacing.md) [open](What%20do%20I%20still%20not%20get.md)');

  await drey.button('Back up now').click();
  await expect(settings.getByRole('status')).toHaveText('Backed up.');
  await drey.button('Done').click();
  await expect(settings).toHaveCount(0);
});
