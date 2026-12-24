import type { Locator } from '@playwright/test';
import { expect, test } from './drey.ts';

// What these apps really put on the clipboard, only shorter.
const GOOGLE_DOCS = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><h1 dir="ltr" style="line-height:1.38;"><span style="font-size:20pt;font-weight:400;">Memory</span></h1><p dir="ltr"><span style="font-weight:700;">Sleep</span><span style="font-weight:400;"> helps </span><span style="font-weight:400;font-style:italic;">a lot</span></p><ul><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span style="font-weight:400;">Naps</span></p></li><ul><li dir="ltr" aria-level="2"><p role="presentation"><span style="font-weight:400;">Short ones</span></p></li></ul></ul><p><a href="https://example.com/"><span style="font-weight:400;text-decoration:underline;">Source</span></a></p></b>`;
const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=Generator content="Microsoft Word 15"><style><!-- /* Font Definitions */ @font-face {font-family:Wingdings;} p.MsoNormal {margin:0cm;} --></style></head><body lang=EN-GB><!--StartFragment--><h2>Memory<o:p></o:p></h2><p class=MsoNormal><b><span lang=EN-GB>Sleep</span></b><span lang=EN-GB> helps<o:p></o:p></span></p><!--EndFragment--></body></html>`;
const NOTES = `<html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"><style type="text/css">p.p1 {margin: 0.0px; font: 13.0px 'Helvetica Neue'}</style></head><body><p class="p1"><b>Sleep</b> helps</p><ul class="Apple-dash-list"><li class="li1">Naps</li><li class="li1">Nights</li></ul></body></html>`;
const WEBSITE = `<article><script>window.bad = 1</script><style>p{color:red}</style><h4>Small heading</h4><p>Text with <img src="x" onerror="window.bad = 1" alt="a picture"> and a <a href="javascript:window.bad=1">trap</a>.</p><pre>const a = 1;\nnext()</pre></article>`;
const wordLine = (level: number, sign: string, words: string) =>
  `<p class=MsoListParagraphCxSpMiddle style='margin-left:${36 * level}.0pt;mso-add-space:auto;text-indent:-18.0pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span lang=EN-GB style='font-family:Symbol;mso-fareast-font-family:Symbol'><span style='mso-list:Ignore'>${sign}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]><span lang=EN-GB>${words}<o:p></o:p></span></p>\n\n`;
const word = (...content: string[]) => `<html xmlns:o="urn:schemas-microsoft-com:office:office"\nxmlns:w="urn:schemas-microsoft-com:office:word"\nxmlns="http://www.w3.org/TR/REC-html40"><head><meta name=Generator content="Microsoft Word 15"><style><!--\n /* Style Definitions */\np.MsoNormal, li.MsoNormal {mso-style-unhide:no; margin:0cm; font-size:12.0pt;}\np.MsoListParagraphCxSpMiddle {mso-style-priority:34; margin-left:36.0pt; mso-add-space:auto;}\n /* List Definitions */\n@list l0 {mso-list-id:1;}\n--></style></head><body lang=EN-GB><!--StartFragment-->${content.join('')}<!--EndFragment--></body></html>`;
const GITHUB_TASKS = `<meta charset='utf-8'><h2 dir="auto">To do</h2><ul class="contains-task-list">\n<li class="task-list-item enabled"><span class="handle"><svg class="drag-handle" width="16"><path d="M10 13"></path></svg></span><input type="checkbox" id="" class="task-list-item-checkbox" checked=""> Read <strong>chapter 1</strong>\n<ul class="contains-task-list">\n<li class="task-list-item"><input type="checkbox" disabled="" class="task-list-item-checkbox"> Take notes</li>\n</ul>\n</li>\n<li class="task-list-item"><p dir="auto"><input type="checkbox" class="task-list-item-checkbox"> Sleep</p></li>\n<li>Not a task</li>\n</ul>`;
const GITHUB_TABLE = `<meta charset='utf-8'><table>\n<thead>\n<tr>\n<th>Method</th>\n<th align="right">Recall</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>Spacing <em>out</em></td>\n<td align="right">80%</td>\n</tr>\n<tr>\n<td><a href="https://example.com/">Cramming</a></td>\n<td align="right">30%</td>\n</tr>\n</tbody>\n</table>`;
const GOOGLE_SHEETS = `<style type="text/css"><!--td {border: 1px solid #cccccc;}br {mso-data-placement:same-cell;}--></style><table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" dir="ltr" border="1"><colgroup><col width="100"/><col width="100"/><col width="100"/></colgroup><tbody><tr style="height:21px;"><td></td><td style="font-weight:bold;">Mon</td><td></td></tr><tr style="height:21px;"><td data-sheets-value="{}">A<br/>B</td><td></td><td>12</td></tr><tr><td></td><td></td><td></td></tr></tbody></table>`;
const DOCS_TABLE = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><div dir="ltr" align="left"><table><colgroup><col width="301"/><col width="301"/></colgroup><tbody><tr><td><p dir="ltr"><span style="font-weight:700;">Nap</span></p></td><td><p dir="ltr"><span>20 min</span></p></td></tr></tbody></table></div><br></b>`;
const LAYOUT = `<table><tr><td><h2>News</h2><p>First of two.</p><p>Second of two.</p></td><td><ul><li>Home</li><li>About</li></ul><table><tr><td>Sun</td><td>21°</td></tr></table></td></tr></table>`;

const EXCEL = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta name=Generator content="Microsoft Excel 15"><style><!--table {mso-displayed-decimal-separator:"\\.";} td {font-size:12.0pt; font-weight:400; font-style:normal;} .xl65 {mso-style-parent:style0; font-weight:700;} .xl66 {mso-style-parent:style0; font-style:italic;} --></style></head><body><table border=0 cellpadding=0 width=174><!--StartFragment--><tr height=21><td height=21 class=xl65 width=87>Day</td><td class=xl65 width=87>Hours</td></tr><tr height=21><td class=xl66>Mon</td><td align=right>7.5</td></tr><!--EndFragment--></table></body></html>`;

/** What is in a text, one line for each block. Lists show how deep they go, and what they start with. */
const outline = (editor: Locator) => editor.evaluate((root) => {
  const lines: string[] = [];
  const visit = (element: Element, before: string) => {
    for (const child of element.children) {
      const { tagName, parentElement } = child;
      if (tagName === 'LI') {
        const list = parentElement as HTMLOListElement;
        const place = [...list.children].indexOf(child);
        const sign = child.hasAttribute('data-checked') ? `[${child.getAttribute('data-checked') === 'true' ? 'x' : ' '}]` : list.tagName === 'OL' ? `${list.start + place}.` : '-';
        const at = lines.length;
        visit(child, `${before}  `);
        lines[at] = `${before}${sign} ${lines[at].trim()}`;
      } else if (/^(UL|OL|DIV|BLOCKQUOTE)$/.test(tagName)) visit(child, before);
      else if (/^(P|H\d)$/.test(tagName)) lines.push(before + child.textContent);
    }
  };
  visit(root, '');
  return lines;
});

test.beforeEach(async ({ drey }) => {
  await drey.open();
  await drey.press('n');
  await expect(drey.editor).toBeFocused();
});

test('text from Google Docs keeps what it looks like', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('Memory', GOOGLE_DOCS);
  const { editor } = drey;
  await expect(editor.locator('h1')).toHaveText(['Pasted', 'Memory']);
  // The whole text is inside a <b> that isn't meant to be bold.
  await expect(editor.locator('strong')).toHaveText(['Sleep']);
  await expect(editor.locator('em')).toHaveText(['a lot']);
  await expect(editor.locator('ul ul li')).toHaveText(['Short ones']);
  await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com/');
  await drey.type(' and more');
  await drey.press('Escape');
  const card = drey.card('Pasted');
  // What is written after a link isn't part of it.
  await expect(card.locator('p').last()).toHaveText('Source and more');
  await expect(card.locator('a')).toHaveText('Source');
  await drey.saved();
  await drey.open();
  await expect(card.locator('ul ul li')).toHaveText(['Short ones']);

  await drey.write(card);
  await drey.press('Meta+a');
  await drey.type('All replaced');
  await expect(editor).toHaveText('All replaced');
});

test('text from Word and Notes comes without their clutter', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('Memory', WORD);
  await expect(drey.editor.locator('h2')).toHaveText('Memory');
  await expect(drey.editor.locator('strong')).toHaveText(['Sleep']);
  await expect(drey.editor).toHaveText('PastedMemorySleep helps');
  await drey.press('Enter');
  await drey.paste('Sleep', NOTES);
  await expect(drey.editor.locator('li')).toHaveText(['Naps', 'Nights']);
  await expect(drey.editor).toHaveText('PastedMemorySleep helpsSleep helpsNapsNights');
});

test('nothing from a website can run in a card', async ({ drey, page }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('Text', WEBSITE);
  await expect(drey.editor).toContainText('Text with');
  await expect(drey.editor.locator('pre')).toHaveText('const a = 1;\nnext()');
  await drey.press('Escape');
  const card = drey.card('Pasted');
  await expect(card).toContainText('and a trap.');
  await expect(card.locator('a, img, script, style')).toHaveCount(0);
  expect(await page.evaluate(() => 'bad' in window)).toBe(false);
});

test('of several lines pasted into a title, only the first becomes the title', async ({ drey }) => {
  await drey.paste('First\nSecond\n\n<b>Third</b>');
  await drey.type('!');
  await expect(drey.editor.locator('.card-title')).toHaveText('First');
  await expect(drey.editor.locator('p')).toHaveText(['Second', '<b>Third</b>!']);
  await drey.press('Escape');
  await drey.saved();
  expect(await drey.titles('Third')).toEqual(['First']);
});

test('a pasted address becomes a link, also over selected words', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('https://example.com/a?b=1');
  const links = drey.editor.locator('a');
  await expect(links).toHaveText(['https://example.com/a?b=1']);
  await expect(links).toHaveAttribute('href', 'https://example.com/a?b=1');
  await drey.press('Enter');
  await drey.type('source');
  await drey.press('Alt+Shift+ArrowLeft');
  await drey.paste('https://example.com/b');
  await expect(links).toHaveText(['https://example.com/a?b=1', 'source']);
  await expect(links.nth(1)).toHaveAttribute('href', 'https://example.com/b');
});

test('the rows of a pasted table stay apart, and so do their cells', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('Method\tRecall', GITHUB_TABLE);
  const { editor } = drey;
  await expect(editor.locator('p')).toHaveText(['Method | Recall', 'Spacing out | 80%', 'Cramming | 30%'], { useInnerText: true });
  await expect(editor.locator('strong')).toHaveText(['Method', 'Recall']);
  await expect(editor.locator('em')).toHaveText(['out']);
  await expect(editor.locator('a')).toHaveText(['Cramming']);

  for (const table of [GOOGLE_SHEETS, EXCEL, DOCS_TABLE]) {
    await drey.press('Enter');
    await drey.paste('', table);
  }
  // Google Docs puts an empty line after a table.
  const rows = ['Method | Recall', 'Spacing out | 80%', 'Cramming | 30%', '| Mon', 'A B | | 12', 'Day | Hours', 'Mon | 7.5', 'Nap | 20 min', ''];
  expect(await outline(editor)).toEqual(['Pasted', ...rows]);
  await expect(editor.locator('strong')).toHaveText(['Method', 'Recall', 'Mon', 'Day', 'Hours', 'Nap']);
  await expect(editor.locator('em')).toHaveText(['out', 'Mon']);
  await drey.press('Escape');
  await drey.saved();
  await drey.open();
  expect(await outline(drey.card('Pasted').locator('.card-text'))).toEqual(['Pasted', ...rows]);
});

test('one cell of a table is pasted like any other words', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.type('about ');
  await drey.paste('80%', '<meta charset="utf-8"><table><tbody><tr><td>80%</td></tr></tbody></table>');
  await drey.type(' more');
  await expect(drey.editor.locator('p')).toHaveText(['about 80% more']);
});

test('a table that only arranges a page keeps the text in it as it is', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('News', LAYOUT);
  expect(await outline(drey.editor)).toEqual(['Pasted', 'News', 'First of two.', 'Second of two.', '- Home', '- About', 'Sun | 21°']);
});

test('lists from Word become real lists', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('Naps', word(
    '<p class=MsoNormal>Why<o:p></o:p></p>', wordLine(1, '·', 'Naps'), wordLine(2, 'o', '<b>Short</b> ones'), wordLine(3, '§', 'Under 20 min'), wordLine(1, '·', 'Nights'),
    wordLine(1, '1.', 'First'), wordLine(2, 'a.', 'Part a'), wordLine(2, 'b.', 'Part b'), wordLine(1, '2.', 'Second'),
    '<p class=MsoNormal>In between<o:p></o:p></p>', wordLine(1, '3.', 'Third'), wordLine(1, '1)', 'A new list'),
    `<h2 style='mso-list:l1 level1 lfo2'><![if !supportLists]><span><span style='mso-list:Ignore'>4.<span>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>Heading<o:p></o:p></h2>`));
  const { editor } = drey;
  const expected = ['Pasted', 'Why', '- Naps', '  - Short ones', '    - Under 20 min', '- Nights', '1. First', '  1. Part a', '  2. Part b', '2. Second',
    'In between', '3. Third', '1. A new list', '4. Heading'];
  expect(await outline(editor)).toEqual(expected);
  await expect(editor.locator('strong')).toHaveText(['Short']);
  await drey.press('Escape');
  await drey.saved();
  await drey.open();
  expect(await outline(drey.card('Pasted').locator('.card-text'))).toEqual(expected);
});

test('to-do lists from GitHub keep their ticks', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('Read chapter 1', GITHUB_TASKS);
  const { editor } = drey;
  expect(await outline(editor)).toEqual(['Pasted', 'To do', '[x] Read chapter 1', '  [ ] Take notes', '[ ] Sleep', '- Not a task']);
  await expect(editor.locator('strong')).toHaveText(['chapter 1']);
  await drey.press('Escape');
  const boxes = drey.card('Pasted').getByRole('checkbox');
  await expect(boxes).toHaveCount(3);
  await expect(boxes.nth(0)).toBeChecked();
  await boxes.nth(1).click();
  await expect(boxes.nth(1)).toBeChecked();
  await expect(boxes.nth(2)).not.toBeChecked();
});

test('what can be folded on a website becomes a toggle', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('Setup', `<meta charset='utf-8'><p>Before</p><details><summary>Setup <b>first</b></summary>\n<p>Install it.</p><details open><summary><h3>More</h3></summary>Run it.</details></details><details><summary><div><h3>Two</h3> parts</div></summary><p>Hidden</p></details><p>After</p>`);
  const { editor } = drey;
  await expect(editor.locator('.toggle')).toHaveCount(3);
  await expect(editor.locator('.toggle').first().locator('> .toggle-content > :first-child')).toHaveText('Setup first');
  await expect(editor.locator('.toggle').first().locator('strong')).toHaveText('first');
  await expect(editor.locator('.toggle .toggle h3')).toHaveText('More');
  await expect(editor.getByText('Install it.')).toBeHidden();
  await editor.getByRole('button', { name: 'Unfold' }).first().click();
  await expect(editor.getByText('Install it.')).toBeVisible();
  await expect(editor.getByText('Run it.')).toBeVisible();
  expect(await outline(editor)).toEqual(['Pasted', 'Before', 'Setup first', 'Install it.', 'More', 'Run it.', 'Two parts', 'Hidden', 'After']);
});

test('lists and to-dos copied from a card stay what they were', async ({ drey }) => {
  await drey.type('Pasted');
  await drey.press('Enter');
  await drey.paste('Read', GITHUB_TASKS);
  const before = await outline(drey.editor);
  await drey.press('Meta+a');
  const copied = await drey.page.evaluate(() => {
    const clipboardData = new DataTransfer();
    document.activeElement!.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
    return clipboardData.getData('text/html');
  });
  expect(copied).toContain('data-pm-slice');
  await drey.paste('Read', copied);
  expect(await outline(drey.editor)).toEqual(before);
});
