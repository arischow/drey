import { expect, expectOneLine, heading, paragraph, test, toggle, type Drey } from './drey.ts';

const card = (drey: Drey) => drey.card('Forgetting curve');
/** Puts the cursor at the start or the end of a line. */
async function goTo(drey: Drey, line: string, end: 'start' | 'end' = 'end') {
  await drey.editor.getByText(line, { exact: true }).click();
  await drey.press(end === 'end' ? 'Meta+ArrowRight' : 'Meta+ArrowLeft');
}

test('>> makes a toggle, and Enter goes on inside it', async ({ drey }) => {
  await drey.writeIn(heading(1, 'Dances'));
  await drey.press('Meta+ArrowLeft');
  await drey.type('>> ');
  await drey.press('Meta+ArrowRight');
  await drey.press('Enter');
  await drey.type('Round');
  await drey.press('Enter');
  await drey.type('Waggle');
  // An empty line at the end leaves the toggle, as it does in a list.
  await drey.press('Enter');
  await drey.press('Enter');
  await drey.type('>> Sounds');
  await drey.expectLines('▾ # Dances', '  Round', '  Waggle', '▾ Sounds');
});

test('the button makes a toggle out of what is selected, and undoes it', async ({ drey }) => {
  await drey.writeIn(heading(2, 'Dances'), paragraph('Round'), paragraph('Waggle'));
  const button = drey.button('Toggle');
  await expectOneLine(drey.page.locator('.format-bar button'));
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await drey.press('Shift+ArrowUp');
  await drey.press('Shift+ArrowUp');
  await drey.press('Shift+Meta+ArrowLeft');
  await button.click();
  await drey.expectLines('▾ ## Dances', '  Round', '  Waggle');
  await expect(drey.editor).toBeFocused();
  await goTo(drey, 'Dances');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await button.click();
  await drey.expectLines('## Dances', 'Round', 'Waggle');
});

test('when the line of a toggle becomes a list, what was inside stays', async ({ drey }) => {
  await drey.writeIn(toggle(false, paragraph('Line'), paragraph('Inside')));
  await goTo(drey, 'Line');
  await drey.button('Bulleted list').click();
  await drey.expectLines('- Line', 'Inside');
});

test('⌘Enter folds and unfolds, and the cursor stays where it can be seen', async ({ drey }) => {
  await drey.writeIn(toggle(false, paragraph('Question'), paragraph('Answer')), paragraph('After'));
  await goTo(drey, 'Answer');
  await drey.press('Meta+Enter');
  await expect(drey.editor.getByText('Answer')).toBeHidden();
  await drey.type('?');
  await drey.expectLines('▸ Question?', '  Answer', 'After');
  // Up and down go past what is folded away.
  await drey.press('ArrowDown');
  await drey.press('Meta+ArrowRight');
  await drey.type('.');
  await drey.expectLines('▸ Question?', '  Answer', 'After.');
  await drey.press('ArrowUp');
  await drey.press('Meta+Enter');
  await expect(drey.editor.getByText('Answer')).toBeVisible();
  await drey.expectLines('▾ Question?', '  Answer', 'After.');
});

test('Enter on the line of a folded toggle leaves what is folded away alone', async ({ drey }) => {
  await drey.writeIn(toggle(true, heading(2, 'One two'), paragraph('Inside')));
  await goTo(drey, 'One two', 'start');
  await drey.press('Enter');
  await drey.expectLines('', '▸ ## One two', '  Inside');
  for (let i = 0; i < 4; i++) await drey.press('ArrowRight');
  await drey.press('Enter');
  await drey.expectLines('', '▸ ## One ', '  Inside', '▾ ## two');
});

test('Backspace and Delete around a toggle lose nothing', async ({ drey }) => {
  await drey.writeIn(paragraph('Before'), toggle(true, paragraph('Question'), paragraph('Answer')), paragraph(), paragraph('After'));
  // Removes the empty line, without opening what is above it.
  await goTo(drey, 'After', 'start');
  await drey.press('ArrowLeft');
  await drey.press('Backspace');
  await drey.type('?');
  await drey.expectLines('Before', '▸ Question?', '  Answer', 'After');
  // Shows what is folded away before anything moves up.
  await drey.press('Delete');
  await drey.expectLines('Before', '▾ Question?', '  Answer', 'After');
  await drey.press('Delete');
  await drey.expectLines('Before', '▾ Question?Answer', 'After');
  await drey.press('Meta+z');
  await goTo(drey, 'Question?', 'start');
  await drey.press('Backspace');
  await drey.expectLines('Before', 'Question?', 'Answer', 'After');
  await drey.press('Meta+z');
  await goTo(drey, 'Before');
  await drey.press('Delete');
  await drey.expectLines('Before', 'Question?', 'Answer', 'After');
});

test('a click on the arrow folds while reading, and the card follows', async ({ drey, page }) => {
  await drey.show(toggle(false, paragraph('Question'), paragraph('Answer')), paragraph('After'));
  const answer = card(drey).getByText('Answer');
  const height = async () => (await card(drey).boundingBox())!.height;
  const open = await height();
  await drey.button('Fold', card(drey)).click();
  await expect(answer).toBeHidden();
  await expect(card(drey).getByText('After')).toBeVisible();
  await expect.poll(height).toBeLessThan(open);
  await expect(drey.editor).toHaveCount(0);

  // It is still like that later.
  await drey.saved();
  await page.reload();
  await drey.still();
  await expect(answer).toBeHidden();
  await drey.button('Unfold', card(drey)).click();
  await expect(answer).toBeVisible();
  await expect.poll(height).toBe(open);
});
