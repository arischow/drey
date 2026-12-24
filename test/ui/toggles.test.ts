import type { DocNode } from '../../shared/types.ts';
import { doc, expect, expectOneLine, paragraph, test, text, type Drey } from './drey.ts';

const p = (value: string) => paragraph(...(value ? [text(value)] : []));
const heading = (level: number, value: string): DocNode => ({ type: 'heading', attrs: { level }, content: [text(value)] });
const toggle = (folded: boolean, ...content: DocNode[]): DocNode => ({ type: 'toggle', attrs: { folded }, content });
const list = (...items: DocNode[][]): DocNode => ({ type: 'bulletList', content: items.map((content) => ({ type: 'listItem', content })) });

/** What is in a card, one line for each line: ▸ is a folded toggle, ▾ an open one, and what's in it is further to the right. */
function outline(nodes: DocNode[], indent = ''): string[] {
  const marks: Record<string, string> = { bulletList: '-', orderedList: '1.', taskList: '[]', blockquote: '>', codeBlock: '{}', horizontalRule: '---' };
  return nodes.flatMap((node) => {
    const within = (mark: string, content: DocNode[] = []) => outline(content, `${indent}  `).map((line, i) => (i ? line : `${indent}${mark} ${line.trimStart()}`));
    if (node.type === 'toggle') return within(node.attrs!.folded ? '▸' : '▾', node.content);
    if (node.type.endsWith('List')) return node.content!.flatMap((item) => within(marks[node.type]!, item.content));
    if (node.type === 'blockquote') return within('>', node.content);
    const words = (node.content ?? []).map((n) => n.text ?? '').join('');
    const mark = node.type === 'heading' ? '#'.repeat(node.attrs!.level as number) : marks[node.type];
    return [indent + [mark, words].filter(Boolean).join(' ')];
  });
}
const id = 'sample-forgetting';
const expectLines = (drey: Drey, ...lines: string[]) =>
  expect.poll(async () => outline((await drey.api(`cards/${id}`)).doc.content.slice(1))).toEqual(lines);
const card = (drey: Drey) => drey.card('Forgetting curve');
const arrow = (drey: Drey, name: 'Fold' | 'Unfold') => card(drey).getByRole('button', { name, exact: true });

/** Opens the board with this in the card, and starts writing at the end of it. */
async function writeIn(drey: Drey, ...content: DocNode[]) {
  await show(drey, ...content);
  await drey.write(card(drey));
}
async function show(drey: Drey, ...content: DocNode[]) {
  await drey.change(id, () => doc([text('Forgetting curve')], ...content));
  await drey.open();
}
/** Puts the cursor at the start or the end of a line. */
async function goTo(drey: Drey, line: string, end: 'start' | 'end' = 'end') {
  await drey.editor.locator('p, h1, h2, h3').getByText(line, { exact: true }).or(drey.editor.locator('p, h1, h2, h3').filter({ hasText: new RegExp(`^${line}$`) })).first().click();
  await drey.press(end === 'end' ? 'Meta+ArrowRight' : 'Meta+ArrowLeft');
}

test('>> makes a toggle, and Enter goes on inside it', async ({ drey }) => {
  await writeIn(drey, p('Before'));
  await drey.press('Enter');
  await drey.type('>> Question');
  await drey.press('Enter');
  await drey.type('Answer');
  await drey.press('Enter');
  await drey.type('More');
  await expectLines(drey, 'Before', '▾ Question', '  Answer', '  More');
  // An empty line at the end leaves the toggle, as it does in a list.
  await drey.press('Enter');
  await drey.press('Enter');
  await drey.type('After');
  await expectLines(drey, 'Before', '▾ Question', '  Answer', '  More', 'After');
});

test('>> can be taken back', async ({ drey }) => {
  await writeIn(drey, p('Before'));
  await drey.press('Enter');
  await drey.type('>> ');
  await expect(drey.editor.locator('.toggle')).toHaveCount(1);
  await drey.press('Backspace');
  await expect(drey.editor.locator('.toggle')).toHaveCount(0);
  await drey.type('x');
  await expectLines(drey, 'Before', '>> x');
});

test('a heading can be the line of a toggle', async ({ drey }) => {
  await writeIn(drey, heading(1, 'Dances'), p('They dance.'));
  await goTo(drey, 'Dances', 'start');
  await drey.type('>> ');
  await expectLines(drey, '▾ # Dances', 'They dance.');
  await drey.press('Meta+ArrowDown');
  await drey.press('Enter');
  await drey.type('>> ## Sounds');
  await expectLines(drey, '▾ # Dances', 'They dance.', '▾ ## Sounds');
});

test('the button makes a toggle out of what is selected, and undoes it', async ({ drey }) => {
  await writeIn(drey, heading(2, 'Dances'), p('Round'), p('Waggle'));
  const button = drey.button('Toggle');
  await expectOneLine(drey.page.locator('.format-bar button'));
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await drey.press('Shift+ArrowUp');
  await drey.press('Shift+ArrowUp');
  await drey.press('Shift+Meta+ArrowLeft');
  await button.click();
  await expectLines(drey, '▾ ## Dances', '  Round', '  Waggle');
  await expect(drey.editor).toBeFocused();
  await goTo(drey, 'Dances');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await button.click();
  await expectLines(drey, '## Dances', 'Round', 'Waggle');
});

test('the button makes a toggle out of each selected item of a list', async ({ drey }) => {
  await writeIn(drey, list([p('one')], [p('two'), list([p('deeper')])], [p('three')], [p('four')]));
  await goTo(drey, 'two');
  await drey.press('Shift+ArrowDown');
  await drey.press('Shift+ArrowDown');
  await drey.press('Shift+Meta+ArrowRight');
  await drey.button('Toggle').click();
  await expectLines(drey, '- one', '▾ two', '  - deeper', '▾ three', '- four');
  await drey.press('ArrowRight');
  await drey.type('!');
  await expectLines(drey, '- one', '▾ two', '  - deeper', '▾ three!', '- four');
});

test('a list, a quote and code go into a toggle under an empty line', async ({ drey }) => {
  await writeIn(drey, { type: 'codeBlock', attrs: { language: null }, content: [text('a = 1')] });
  await drey.button('Toggle').click();
  await drey.type('How');
  await expectLines(drey, '▾ How', '  {} a = 1');
});

for (const [name, lines] of Object.entries({
  'Bulleted list': ['- Line', 'Inside'], 'Numbered list': ['1. Line', 'Inside'], 'To-do list': ['[] Line', 'Inside'],
  Quote: ['> Line', 'Inside'], 'Code block': ['{} Line', 'Inside'],
})) {
  test(`the line of a toggle can become something else: ${name}`, async ({ drey }) => {
    await writeIn(drey, toggle(false, p('Line'), p('Inside')));
    await goTo(drey, 'Line');
    await drey.button(name).click();
    await expectLines(drey, ...lines);
  });
}

test('⌘Enter folds and unfolds, and the cursor stays where it can be seen', async ({ drey }) => {
  await writeIn(drey, toggle(false, p('Question'), p('Answer')), p('After'));
  await goTo(drey, 'Answer');
  await drey.press('Meta+Enter');
  await expect(drey.editor.getByText('Answer')).toBeHidden();
  await expect(drey.editor.getByText('Question')).toBeVisible();
  await drey.type('?');
  await expectLines(drey, '▸ Question?', '  Answer', 'After');
  // Up and down go past what is folded away.
  await drey.press('ArrowRight');
  await drey.type('X');
  await expectLines(drey, '▸ Question?', '  Answer', 'XAfter');
  await drey.press('Backspace');
  await drey.press('ArrowLeft');
  await drey.type('!');
  await expectLines(drey, '▸ Question?!', '  Answer', 'After');
  await drey.press('ArrowDown');
  await drey.press('Meta+ArrowRight');
  await drey.type('.');
  await expectLines(drey, '▸ Question?!', '  Answer', 'After.');
  await drey.press('ArrowUp');
  await drey.press('Meta+Enter');
  await expect(drey.editor.getByText('Answer')).toBeVisible();
  await expectLines(drey, '▾ Question?!', '  Answer', 'After.');
});

test('the arrow keys go past anything that is folded away', async ({ drey }) => {
  const line: DocNode = { type: 'horizontalRule' };
  await writeIn(drey, toggle(true, p('Question'), line, p('Answer'), line), p('After'));
  for (const [there, back] of [['ArrowDown', 'ArrowUp'], ['ArrowRight', 'ArrowLeft']] as const) {
    await goTo(drey, 'Question');
    await drey.press(there);
    // Twice, because it is already there the second time.
    for (let i = 0; i < 2; i++) await drey.press('Meta+ArrowLeft');
    await drey.type('x');
    await expectLines(drey, '▸ Question', '  ---', '  Answer', '  ---', 'xAfter');
    await drey.press('Backspace');
    await drey.press(back);
    for (let i = 0; i < 2; i++) await drey.press('Meta+ArrowRight');
    await drey.type('x');
    await expectLines(drey, '▸ Questionx', '  ---', '  Answer', '  ---', 'After');
    await drey.press('Backspace');
  }
});

test('a folded toggle at the end of a card', async ({ drey }) => {
  await writeIn(drey, p('Before'), toggle(true, p('Question'), p('Answer')));
  await drey.type('?');
  await expectLines(drey, 'Before', '▸ Question?', '  Answer');
  await drey.press('Enter');
  await drey.type('Next');
  await expectLines(drey, 'Before', '▸ Question?', '  Answer', '▾ Next');
});

test('Enter on the line of a folded toggle leaves what is folded away alone', async ({ drey }) => {
  await writeIn(drey, toggle(true, heading(2, 'One two'), p('Inside')));
  await goTo(drey, 'One two', 'start');
  await drey.press('Enter');
  await expectLines(drey, '', '▸ ## One two', '  Inside');
  for (let i = 0; i < 4; i++) await drey.press('ArrowRight');
  await drey.press('Enter');
  await expectLines(drey, '', '▸ ## One ', '  Inside', '▾ ## two');
});

test('an empty line in the middle does not split a toggle', async ({ drey }) => {
  await writeIn(drey, toggle(false, p('Question'), p('one'), p('two')));
  await goTo(drey, 'one');
  await drey.press('Enter');
  await drey.press('Enter');
  await drey.type('x');
  await expectLines(drey, '▾ Question', '  one', '  ', '  x', '  two');
});

test('Backspace and Delete around a toggle lose nothing', async ({ drey }) => {
  await writeIn(drey, p('Before'), toggle(true, p('Question'), p('Answer')), p(''), p('After'));
  // Removes the empty line, without opening what is above it.
  await goTo(drey, 'After', 'start');
  await drey.press('ArrowLeft');
  await drey.press('Backspace');
  await drey.type('?');
  await expectLines(drey, 'Before', '▸ Question?', '  Answer', 'After');
  // Shows what is folded away before anything moves up.
  await drey.press('Delete');
  await expectLines(drey, 'Before', '▾ Question?', '  Answer', 'After');
  await drey.press('Delete');
  await expectLines(drey, 'Before', '▾ Question?Answer', 'After');
  await drey.press('Meta+z');
  await goTo(drey, 'Question\\?', 'start');
  await drey.press('Backspace');
  await expectLines(drey, 'Before', 'Question?', 'Answer', 'After');
  await drey.press('Meta+z');
  await goTo(drey, 'Before');
  await drey.press('Delete');
  await expectLines(drey, 'Before', 'Question?', 'Answer', 'After');
});

test('undoing something that is folded away shows it', async ({ drey }) => {
  await writeIn(drey, toggle(false, p('Question'), p('Answer')), p('After'));
  await goTo(drey, 'Answer');
  await drey.type(' 42');
  await drey.press('Meta+Enter');
  await expectLines(drey, '▸ Question', '  Answer 42', 'After');
  await drey.press('Meta+z');
  await expectLines(drey, '▾ Question', '  Answer', 'After');
  await expect(drey.editor.getByText('Answer')).toBeVisible();
});

/** Copies what is selected, without the real clipboard, and pastes it at the end of the card. */
async function copyToEnd(drey: Drey) {
  const [plain, html] = await drey.page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    const clipboardData = new DataTransfer();
    document.activeElement!.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
    return [clipboardData.getData('text/plain'), clipboardData.getData('text/html')];
  });
  await drey.press('Meta+ArrowDown');
  await drey.press('Enter');
  await drey.paste(plain!, html);
}

test('words copied from a toggle come without it', async ({ drey }) => {
  await writeIn(drey, toggle(false, p('Question'), p('Answer'), toggle(false, p('Deeper'), p('Deepest'))), p('After'));
  const before = ['▾ Question', '  Answer', '  ▾ Deeper', '    Deepest', 'After'];
  for (const line of ['Question', 'Answer', 'Deeper', 'Deepest']) {
    await goTo(drey, line);
    await drey.press('Alt+Shift+ArrowLeft');
    await copyToEnd(drey);
    before.push(line);
    await expectLines(drey, ...before);
  }
});

test('what is copied from inside a toggle to after it comes without it', async ({ drey }) => {
  await writeIn(drey, toggle(false, p('Question'), p('Answer'), p('More')), p('After'));
  await drey.press('Shift+ArrowUp');
  await drey.press('Shift+ArrowUp');
  await drey.press('Shift+Meta+ArrowLeft');
  await copyToEnd(drey);
  await expectLines(drey, '▾ Question', '  Answer', '  More', 'After', 'Answer', 'More', 'After');
});

test('a whole toggle can be copied', async ({ drey }) => {
  await writeIn(drey, toggle(true, heading(2, 'Question'), p('Answer')), p('After'));
  await drey.press('Shift+ArrowUp');
  await drey.press('Shift+Meta+ArrowLeft');
  await copyToEnd(drey);
  await expectLines(drey, '▸ ## Question', '  Answer', 'After', '▸ ## Question', '  Answer', 'After');
});

test('a click on the arrow folds while reading, and the card follows', async ({ drey, page }) => {
  await show(drey, toggle(false, p('Question'), p('Answer'), toggle(true, p('Deeper'), p('Deepest'))), p('After'));
  const { updatedAt } = await drey.api(`cards/${id}`);
  await expect(card(drey).getByText('Deepest')).toBeHidden();
  const height = async () => (await card(drey).boundingBox())!.height;
  const open = await height();
  // The arrow is in front of its line, not above it.
  const middle = async (what: ReturnType<typeof arrow>) => { const box = (await what.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  const [point, line] = [await middle(arrow(drey, 'Fold')), await middle(card(drey).getByText('Question'))];
  expect(point.x).toBeLessThan(line.x);
  expect(Math.abs(point.y - line.y)).toBeLessThan(2);

  await arrow(drey, 'Fold').click();
  await expect(card(drey).getByText('Answer')).toBeHidden();
  await expect(card(drey).getByText('Deeper')).toBeHidden();
  await expect(card(drey).getByText('After')).toBeVisible();
  await expect.poll(height).toBeLessThan(open - 30);
  await expect(drey.editor).toHaveCount(0);
  await expectLines(drey, '▸ Question', '  Answer', '  ▸ Deeper', '    Deepest', 'After');
  expect((await drey.api(`cards/${id}`)).updatedAt).toBe(updatedAt);

  // It is still like that later, and a double-click on the arrow is two clicks, not the start of writing.
  await drey.saved();
  await page.reload();
  await drey.still();
  await expect(card(drey).getByText('Answer')).toBeHidden();
  await arrow(drey, 'Unfold').dblclick();
  await expect(drey.editor).toHaveCount(0);
  await expect(card(drey).getByText('Answer')).toBeHidden();
  await arrow(drey, 'Unfold').click();
  await expect(card(drey).getByText('Answer')).toBeVisible();
  await expect.poll(height).toBe(open);
});

test('the arrow works from the keyboard while reading', async ({ drey }) => {
  await show(drey, toggle(false, p('Question'), p('Answer')));
  await arrow(drey, 'Fold').focus();
  await drey.press('Enter');
  await expect(card(drey).getByText('Answer')).toBeHidden();
  await expect(arrow(drey, 'Unfold')).toBeFocused();
  await drey.press('Space');
  await expect(card(drey).getByText('Answer')).toBeVisible();
  await expect(drey.editor).toHaveCount(0);
});

test('the arrow works while writing, and the cursor stays', async ({ drey }) => {
  await writeIn(drey, toggle(false, p('Question'), p('Answer')), p('After'));
  await arrow(drey, 'Fold').click();
  await expect(drey.editor.getByText('Answer')).toBeHidden();
  await expect(drey.editor).toBeFocused();
  await drey.type('!');
  await expectLines(drey, '▸ Question', '  Answer', 'After!');
  await arrow(drey, 'Unfold').click();
  await goTo(drey, 'Answer');
  await arrow(drey, 'Fold').click();
  await drey.type('?');
  await expectLines(drey, '▸ Question?', '  Answer', 'After!');
});

test('toggles work at the side and in the window', async ({ drey }) => {
  await show(drey, toggle(true, p('Question'), p('Answer')), p('After'));
  await card(drey).click();
  await drey.button('Open at the side').click();
  await expect(drey.side).toBeVisible();
  await expect(drey.side.getByText('Answer')).toBeHidden();
  await drey.button('Unfold', drey.side).click();
  await expect(drey.side.getByText('Answer')).toBeVisible();
  await expect(card(drey).getByText('Answer')).toBeVisible();
  await drey.button('Close', drey.side).click();
  await drey.openGallery();
  await drey.tile('Forgetting curve').click();
  await drey.button('Fold', drey.window).click();
  await expect(drey.window.getByText('Answer')).toBeHidden();
  await expectLines(drey, '▸ Question', '  Answer', 'After');
});

test('what is folded away can still be found', async ({ drey }) => {
  await show(drey, toggle(true, p('Question'), p('A hippocampus')));
  expect(await drey.titles('hippocampus')).toEqual(['Forgetting curve']);
});
