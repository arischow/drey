import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { madeId, startAssistant } from '../assistant.ts';
import { doc, expect, expectOnScreen, heading, paragraph, test, type Drey } from './drey.ts';

// Takes a picture of every main part of drey, light and dark, for someone to look at. No test can tell whether something looks good.
// `pnpm look` puts them into test-results/pictures, and `pnpm look -g settings` only takes the ones whose name has “settings” in it.
test.skip(({ browserName }) => browserName !== 'webkit', 'The Mac app shows its page with WebKit.');

// The newest of the made-up cards has everything in it that a card or a board can have.
const folder = join(import.meta.dirname, '../old-data');
test.use({ database: join(folder, readdirSync(folder).filter((file) => file.endsWith('.db')).sort().at(-1)!) });

const LONG_TITLE = 'What spacing, testing and sleep have to do with each other, with forgetting, and with everything else there is to know';

/** Goes to the card with links in it, and shows it as large as it really is. */
async function closer(drey: Drey) {
  await drey.press('Meta+k');
  await drey.type('Links to');
  await drey.press('Enter');
  await expect(drey.picker).toHaveCount(0);
  await drey.still();
  await drey.page.getByTitle('Back to 100%').click();
  await drey.still();
}
async function write(drey: Drey) {
  await closer(drey);
  // At the start of the title, because there is a link in the middle.
  await drey.card('Links to').locator('.card-title').dblclick({ position: { x: 3, y: 10 } });
  await expect(drey.editor).toBeFocused();
  await drey.press('Meta+ArrowDown');
}

const pictures: Record<string, (drey: Drey) => Promise<unknown>> = {
  board: () => Promise.resolve(),
  'board with nothing on it': async (drey) => {
    await drey.button('Empty').first().click();
    await expect(drey.page.locator('.board-hint')).toBeVisible();
  },
  'several things selected': async (drey) => {
    await drey.card('Only a title').click();
    await drey.card('Links to').click({ modifiers: ['Shift'], position: { x: 4, y: 4 } });
    await expect(drey.page.locator('.node-bar')).toBeVisible();
  },
  'writing in a card': async (drey) => {
    await write(drey);
    await expectOnScreen(drey.page.locator('.format-bar'));
  },
  'link to a website': async (drey) => {
    await write(drey);
    await drey.button('Link to a website').click();
    await expect(drey.page.getByLabel('Link address')).toBeFocused();
  },
  'link to a card': async (drey) => {
    await write(drey);
    await drey.type(' [[');
    await expect(drey.picker.locator('li').first()).toBeVisible();
  },
  'finding a card': async (drey) => {
    await drey.press('Meta+k');
    await expect(drey.picker.locator('li').first()).toBeVisible();
  },
  'card at the side': async (drey) => {
    await closer(drey);
    await drey.button('Open at the side').click();
    await expect(drey.side).toBeVisible();
  },
  'all cards': async (drey) => {
    await drey.make('long-title', doc(LONG_TITLE, heading(1, 'A heading')));
    await drey.openGallery();
    // At first, there are only the words of it below the title.
    await expect(drey.tile(LONG_TITLE).locator('h1', { hasText: 'A heading' })).toBeVisible();
  },
  'all cards without a board': async (drey) => {
    await drey.make('empty', doc(''));
    await drey.openGallery();
    await drey.button(/^Not on a board/).click();
    await expect(drey.page.locator('.tile')).toHaveCount(2);
  },
  'all cards in a small window': async (drey) => {
    await drey.make('empty', doc(''));
    await drey.openGallery();
    await drey.page.setViewportSize({ width: 640, height: 420 });
  },
  'card in its window': async (drey) => {
    await drey.openGallery();
    await drey.tile('One of everything').click();
    await expect(drey.editor).toBeFocused();
    await expect(drey.linkedFrom).toHaveCount(1);
  },
  'board for a card in its window': async (drey) => {
    await drey.openGallery();
    await drey.tile('One of everything').click();
    await drey.button('Add to a board…').click();
    await expect(drey.picker.locator('li')).toHaveCount(3);
  },
  'board for a card at the side': async (drey) => {
    await closer(drey);
    await drey.button('Open at the side').click();
    // The card stays open there, on a board that doesn't have it.
    await drey.button('第二 board').first().click();
    await drey.button('Another board…').click();
    await drey.type('board');
    await expect(drey.picker.locator('li')).toHaveCount(3);
  },
  'toggles while reading': async (drey) => {
    await drey.page.setViewportSize({ width: 1280, height: 1500 });
    await drey.press('Meta+k');
    await drey.type('One of everything');
    await drey.press('Enter');
    await expect(drey.picker).toHaveCount(0);
    await drey.still();
    await drey.page.getByTitle('Back to 100%').click();
    await expect(drey.card('One of everything').locator('.toggle')).toHaveCount(4);
  },
  'toggles while writing': async (drey) => {
    await drey.openGallery();
    await drey.tile('One of everything').click();
    await drey.editor.getByText('Small and folded').click();
    await expect(drey.button('Toggle')).toHaveAttribute('aria-pressed', 'true');
    await drey.editor.getByText('The end').scrollIntoViewIfNeeded();
  },
  trash: async (drey) => {
    await drey.api('cards/long', 'DELETE');
    await drey.api('cards/untitled', 'DELETE');
    await drey.api('boards/second', 'DELETE');
    await drey.make('long-title', doc(LONG_TITLE, paragraph('Short.')));
    await drey.api('cards/long-title', 'DELETE');
    await drey.page.reload();
    await drey.openTrash();
    await expect(drey.page.locator('.trash li')).toHaveCount(6);
  },
  'trash in a small window': async (drey) => {
    await drey.page.setViewportSize({ width: 700, height: 520 });
    await drey.openTrash();
  },
  'trash with nothing in it': async (drey) => {
    await drey.openTrash();
    await drey.button('Empty trash').click();
    await drey.button('Delete for good', drey.question).click();
    await expect(drey.page.locator('.empty')).toBeVisible();
  },
  'deleting for good': async (drey) => {
    await drey.openTrash();
    await drey.button('Empty trash').click();
    await expectOnScreen(drey.question);
  },
  settings: async (drey) => {
    await drey.button('Settings').click();
    await expect(drey.page.locator('dialog.settings li').first()).toBeVisible();
  },
  'settings for assistants': async (drey) => {
    await drey.button('Settings').click();
    await drey.page.getByText('Other apps').click();
    await drey.page.getByLabel('MCP settings for other apps').scrollIntoViewIfNeeded();
  },
  'cards from an assistant': async (drey) => {
    const assistant = await startAssistant(await drey.api('assistant'));
    const make = async (title: string, text: string) => madeId(await assistant.use('create_card', { title, text }));
    const why = await make('Why sleep matters for learning', 'What we learn gets **stronger** while we sleep.\n\n- Deep sleep keeps facts\n- Dreams keep skills\n\n> Sleep on it.');
    const naps = await make('Naps', '20 minutes are enough.');
    const nights = await make('A whole night', '一整晚的睡眠对记忆很重要，因为大脑会在这段时间里整理白天学到的东西，并且把它们和以前知道的联系起来。\n\n1. Go to bed at the same time\n2. No screens\n\n```js\nsleep(8 * 60 * 60 * 1000);\n```');
    const question = await make('How much is too much?', '- [ ] Look for a study that says more than “it depends on the person”\n- [x] Ask at the library\n\n<details open>\n<summary>What I think</summary>\n\nMore than ten hours.\n\n</details>');
    const board = madeId(await assistant.use('create_board', { name: 'Sleep' }));
    await assistant.use('add_to_board', {
      board_id: board, card_ids: [why, naps, nights, question],
      connections: [{ from: why, to: naps, label: 'so even' }, { from: why, to: nights, label: 'most of all' }, { from: nights, to: question }],
    });
    await assistant.close();
    await drey.button(/^Sleep$/, drey.page.locator('.sidebar')).click();
    await expect(drey.cards).toHaveCount(4);
  },
};

for (const [name, show] of Object.entries(pictures)) {
  test(`a picture of ${name}`, async ({ drey, page }) => {
    await page.goto(drey.url);
    await expect(drey.cards).toHaveCount(6);
    await drey.still();
    await show(drey);
    await drey.still();
    await drey.picture(name);
  });
}
