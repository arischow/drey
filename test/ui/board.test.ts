import { expect, expectOneLine, expectOnScreen, test } from './drey.ts';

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
  await page.locator('.react-flow__pane').dblclick({ position: { x: 160, y: 700 } });
  await expect(drey.editor).toBeFocused();
  await drey.type('Interleaving');
  await drey.press('Enter');
  await drey.type('Mix the topics.');
  await drey.press('Escape');
  await expect(drey.editor).toHaveCount(0);
  await expect(drey.card('Interleaving')).toContainText('Mix the topics.');
  await drey.saved();
  await drey.open();
  await expect(drey.cards).toHaveCount(6);
  await expect(drey.card('Interleaving')).toContainText('Mix the topics.');
});

test('a new card that stays empty disappears again', async ({ drey }) => {
  // The page deletes it from the server too, which may not have it yet.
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
  await expect(drey.card('Kept')).toBeVisible();
});

test('Enter writes in the selected card, and Escape stops', async ({ drey }) => {
  await drey.open();
  await drey.card('Spacing').click();
  await expect(drey.selected).toHaveText('Spacing');
  await drey.press('Enter');
  await expect(drey.editor).toBeFocused();
  await drey.type(' More.');
  await drey.press('Escape');
  await expect(drey.card('Spacing')).toContainText('Leave longer gaps each time More.');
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

test('dragging moves a card, and undo puts it back', async ({ drey, page }) => {
  await drey.open();
  const place = async () => {
    const { x, y } = (await drey.api('boards/sample-board')).placements.find((p: { cardId: string }) => p.cardId === 'sample-question');
    return { x, y };
  };
  const before = await place();
  const box = (await drey.card('What do I').boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 120, { steps: 6 });
  await page.mouse.up();
  await drey.saved();
  const after = await place();
  expect(after.x).toBeGreaterThan(before.x + 50);
  expect(after.y).toBeGreaterThan(before.y + 40);
  await drey.press('Meta+z');
  await drey.saved();
  expect(await place()).toEqual(before);
});

test('dragging from a dot connects two cards, or makes a new one', async ({ drey, page }) => {
  await drey.open();
  const lines = page.locator('.react-flow__edge');
  await expect(lines).toHaveCount(3);
  const drag = async (to: { x: number; y: number }) => {
    const from = drey.card('Start here');
    await from.hover();
    const dot = (await from.getByLabel('Connect from bottom').boundingBox())!;
    await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  };
  const other = (await drey.card('What do I').boundingBox())!;
  await drag({ x: other.x + other.width / 2, y: other.y + other.height / 2 });
  await expect(lines).toHaveCount(4);
  const start = (await drey.card('Start here').boundingBox())!;
  await drag({ x: start.x + 60, y: start.y + start.height + 160 });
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

test('a dividing line can be seen on a card of any colour, light and dark', async ({ drey, page }) => {
  await drey.open();
  await drey.write(drey.card('Forgetting curve'));
  await drey.press('Enter');
  await drey.type('---below');
  await drey.press('Escape');
  const line = drey.card('Forgetting curve').locator('hr');
  await expect(line).toHaveCount(1);
  await drey.card('Forgetting curve').locator('.card-title').click();
  const colors = page.locator('.node-bar .color-dot');
  await expect(colors).toHaveCount(7);

  const contrasts: Record<string, number> = {};
  for (const color of await colors.all()) {
    await color.click();
    await expect(drey.card('Forgetting curve').locator('.card')).toHaveAttribute('data-color', (await color.getAttribute('data-color'))!);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      contrasts[`${await color.getAttribute('title')}, ${colorScheme}`] = await line.evaluate((hr) => {
        const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        // How bright a colour looks when it's painted over what is already there.
        const paint = (color: string) => {
          canvas.fillStyle = color;
          canvas.fillRect(0, 0, 1, 1);
          const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((c) => (c <= 10 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
        };
        const [card, line] = [paint(getComputedStyle(hr.closest('.card')!).backgroundColor), paint(getComputedStyle(hr).borderTopColor)];
        return Math.max(card, line) / Math.min(card, line);
      });
    }
  }
  expect(Object.entries(contrasts).filter(([, contrast]) => contrast < 1.4)).toEqual([]);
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

test('a small window still shows the tools', async ({ drey, page }) => {
  await page.setViewportSize({ width: 700, height: 520 });
  await drey.open();
  await expectOnScreen(page.locator('.bottom-bar'));
  await expectOnScreen(page.locator('.sidebar'));
  await expectOneLine(page.locator('.bottom-bar button:visible'));
});
