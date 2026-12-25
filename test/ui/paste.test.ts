import { expect, link, paragraph, test, toggle } from './drey.ts';

// What these apps really put on the clipboard, only shorter.
const GOOGLE_DOCS = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><h1 dir="ltr" style="line-height:1.38;"><span style="font-size:20pt;font-weight:400;">Memory</span></h1><p dir="ltr"><span style="font-weight:700;">Sleep</span><span style="font-weight:400;"> helps </span><span style="font-weight:400;font-style:italic;">a lot</span></p><ul><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span style="font-weight:400;">Naps</span></p></li><ul><li dir="ltr" aria-level="2"><p role="presentation"><span style="font-weight:400;">Short ones</span></p></li></ul></ul><p><a href="https://example.com/"><span style="font-weight:400;text-decoration:underline;">Source</span></a></p></b>`;
const WEBSITE = `<article><script>window.bad = 1</script><style>p{color:red}</style><h4>Small heading</h4><p>Text with <img src="x" onerror="window.bad = 1" alt="a picture"> and a <a href="javascript:window.bad=1">trap</a>.</p><pre>const a = 1;\nnext()</pre></article>`;
const wordLine = (level: number, sign: string, words: string) =>
  `<p class=MsoListParagraphCxSpMiddle style='margin-left:${36 * level}.0pt;mso-add-space:auto;text-indent:-18.0pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span lang=EN-GB style='font-family:Symbol;mso-fareast-font-family:Symbol'><span style='mso-list:Ignore'>${sign}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]><span lang=EN-GB>${words}<o:p></o:p></span></p>\n\n`;
const word = (...content: string[]) => `<html xmlns:o="urn:schemas-microsoft-com:office:office"\nxmlns:w="urn:schemas-microsoft-com:office:word"\nxmlns="http://www.w3.org/TR/REC-html40"><head><meta name=Generator content="Microsoft Word 15"><style><!--\n /* Style Definitions */\np.MsoNormal, li.MsoNormal {mso-style-unhide:no; margin:0cm; font-size:12.0pt;}\np.MsoListParagraphCxSpMiddle {mso-style-priority:34; margin-left:36.0pt; mso-add-space:auto;}\n /* List Definitions */\n@list l0 {mso-list-id:1;}\n--></style></head><body lang=EN-GB><!--StartFragment-->${content.join('')}<!--EndFragment--></body></html>`;

/** What is on the clipboard, and the lines it should become in a card. */
const samples: Record<string, { html: string; lines: string[] }> = {
  'a table from GitHub': {
    html: `<meta charset='utf-8'><table>\n<thead>\n<tr>\n<th>Method</th>\n<th align="right">Recall</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>Spacing <em>out</em></td>\n<td align="right">80%</td>\n</tr>\n<tr>\n<td><a href="https://example.com/">Cramming</a></td>\n<td align="right">30%</td>\n</tr>\n</tbody>\n</table>`,
    lines: ['**Method** | **Recall**', 'Spacing *out* | 80%', '[Cramming](https://example.com/) | 30%'],
  },
  'a table from Excel': {
    html: `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=Generator content="Microsoft Excel 15"><style><!--table {mso-displayed-decimal-separator:"\\.";} td {font-size:12.0pt; font-weight:400; font-style:normal;} .xl65 {mso-style-parent:style0; font-weight:700;} .xl66 {mso-style-parent:style0; font-style:italic;} --></style></head><body><table border=0 cellpadding=0 width=174><!--StartFragment--><tr height=21><td height=21 class=xl65 width=87>Day</td><td class=xl65 width=87>Hours</td></tr><tr height=21><td class=xl66>Mon</td><td align=right>7.5</td></tr><!--EndFragment--></table></body></html>`,
    lines: ['**Day** | **Hours**', '*Mon* | 7.5'],
  },
  'lists from Word': {
    html: word(
      '<p class=MsoNormal>Why<o:p></o:p></p>', wordLine(1, '·', 'Naps'), wordLine(2, 'o', '<b>Short</b> ones'), wordLine(3, '§', 'Under 20 min'), wordLine(1, '·', 'Nights'),
      wordLine(1, '1.', 'First'), wordLine(2, 'a.', 'Part a'), wordLine(2, 'b.', 'Part b'), wordLine(1, '2.', 'Second'),
      '<p class=MsoNormal>In between<o:p></o:p></p>', wordLine(1, '3.', 'Third'), wordLine(1, '1)', 'A new list'),
      `<h2 style='mso-list:l1 level1 lfo2'><![if !supportLists]><span><span style='mso-list:Ignore'>4.<span>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>Heading<o:p></o:p></h2>`),
    lines: ['Why', '- Naps', '  - **Short** ones', '    - Under 20 min', '- Nights', '1. First', '  1. Part a', '  2. Part b', '2. Second',
      'In between', '3. Third', '1. A new list', '## 4. Heading'],
  },
  'a to-do list from GitHub': {
    html: `<meta charset='utf-8'><h2 dir="auto">To do</h2><ul class="contains-task-list">\n<li class="task-list-item enabled"><span class="handle"><svg class="drag-handle" width="16"><path d="M10 13"></path></svg></span><input type="checkbox" id="" class="task-list-item-checkbox" checked=""> Read <strong>chapter 1</strong>\n<ul class="contains-task-list">\n<li class="task-list-item"><input type="checkbox" disabled="" class="task-list-item-checkbox"> Take notes</li>\n</ul>\n</li>\n<li class="task-list-item"><p dir="auto"><input type="checkbox" class="task-list-item-checkbox"> Sleep</p></li>\n<li>Not a task</li>\n</ul>`,
    lines: ['## To do', '[x] Read **chapter 1**', '  [ ] Take notes', '[ ] Sleep', '- Not a task'],
  },
  'what can be folded on a website': {
    html: `<meta charset='utf-8'><p>Before</p><details><summary>Setup <b>first</b></summary>\n<p>Install it.</p><details open><summary><h3>More</h3></summary>Run it.</details></details><p>After</p>`,
    lines: ['Before', '▸ Setup **first**', '  Install it.', '  ▾ ### More', '    Run it.', 'After'],
  },
};

for (const [name, { html, lines }] of Object.entries(samples)) {
  test(`pasting ${name}`, async ({ drey }) => {
    await drey.writeIn(paragraph());
    await drey.paste('', html);
    await drey.expectLines(...lines);
  });
}

test('text from Google Docs keeps what it looks like', async ({ drey }) => {
  await drey.writeIn(paragraph());
  await drey.paste('Memory', GOOGLE_DOCS);
  // What is written after a link isn't part of it.
  await drey.type(' and more');
  // The whole text is inside a <b> that isn't meant to be bold.
  await drey.expectLines('# Memory', '**Sleep** helps *a lot*', '- Naps', '  - Short ones', '[Source](https://example.com/) and more');
  await drey.press('Escape');
  const card = drey.card('Forgetting curve');
  await expect(card.locator('strong')).toHaveText(['Sleep']);
  await expect(card.locator('ul ul li')).toHaveText(['Short ones']);
});

test('nothing from a website can run in a card', async ({ drey, page }) => {
  await drey.writeIn(paragraph());
  await drey.paste('Text', WEBSITE);
  await expect(drey.editor.locator('pre')).toHaveText('const a = 1;\nnext()');
  await drey.press('Escape');
  const card = drey.card('Forgetting curve');
  await expect(card).toContainText('and a trap.');
  await expect(card.locator('a, img, script, style')).toHaveCount(0);
  expect(await page.evaluate(() => 'bad' in window)).toBe(false);
});

test('of several lines pasted into a title, only the first becomes the title', async ({ drey }) => {
  await drey.open();
  await drey.press('n');
  await expect(drey.editor).toBeFocused();
  await drey.paste('First\nSecond\n\n<b>Third</b>');
  await drey.type('!');
  await expect(drey.editor.locator('.card-title')).toHaveText('First');
  await expect(drey.editor.locator('p')).toHaveText(['Second', '<b>Third</b>!']);
  await drey.press('Escape');
  await drey.saved();
  expect(await drey.titles('Third')).toEqual(['First']);
});

test('a pasted address becomes a link, also over selected words', async ({ drey }) => {
  await drey.writeIn(paragraph());
  await drey.paste('https://example.com/a?b=1');
  await drey.press('Enter');
  await drey.type('source');
  await drey.press('Alt+Shift+ArrowLeft');
  await drey.paste('https://example.com/b');
  await drey.expectLines('[https://example.com/a?b=1](https://example.com/a?b=1)', '[source](https://example.com/b)');
});

test('what is copied from a card stays what it was', async ({ drey }) => {
  const item = (type: string, text: string, attrs = {}) => ({ type, attrs, content: [paragraph(text)] });
  await drey.writeIn(
    paragraph('See ', link('sample-spacing'), ' and ', link('sample-spacing', 'my name')),
    { type: 'bulletList', content: [item('listItem', 'Naps')] },
    { type: 'taskList', content: [item('taskItem', 'Read', { checked: true }), item('taskItem', 'Sleep', { checked: false })] },
    toggle(false, paragraph('Question'), paragraph('Answer'), toggle(true, paragraph('Deeper'), paragraph('Deepest'))),
    paragraph('After'));
  const lines = ['See [[sample-spacing]] and [[my name]]', '- Naps', '[x] Read', '[ ] Sleep', '▾ Question', '  Answer', '  ▸ Deeper', '    Deepest', 'After'];
  await drey.expectLines(...lines);
  await drey.press('Meta+a');
  const { plain, html } = await drey.copy();
  expect(plain).toContain('See Spacing and my name');
  await drey.type('Gone');
  await drey.expectLines();
  await drey.press('Meta+a');
  await drey.paste(plain, html);
  await drey.expectLines(...lines);

  // A word from inside a toggle comes without the toggle.
  await drey.editor.getByText('Answer', { exact: true }).click();
  await drey.press('Meta+ArrowRight');
  await drey.press('Alt+Shift+ArrowLeft');
  const copied = await drey.copy();
  await drey.press('Meta+ArrowDown');
  await drey.press('Enter');
  await drey.paste(copied.plain, copied.html);
  await drey.expectLines(...lines, 'Answer');
});
