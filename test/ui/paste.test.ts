import { expect, test } from './drey.ts';

// What these apps really put on the clipboard, only shorter.
const GOOGLE_DOCS = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><h1 dir="ltr" style="line-height:1.38;"><span style="font-size:20pt;font-weight:400;">Memory</span></h1><p dir="ltr"><span style="font-weight:700;">Sleep</span><span style="font-weight:400;"> helps </span><span style="font-weight:400;font-style:italic;">a lot</span></p><ul><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span style="font-weight:400;">Naps</span></p></li><ul><li dir="ltr" aria-level="2"><p role="presentation"><span style="font-weight:400;">Short ones</span></p></li></ul></ul><p><a href="https://example.com/"><span style="font-weight:400;text-decoration:underline;">Source</span></a></p></b>`;
const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=Generator content="Microsoft Word 15"><style><!-- /* Font Definitions */ @font-face {font-family:Wingdings;} p.MsoNormal {margin:0cm;} --></style></head><body lang=EN-GB><!--StartFragment--><h2>Memory<o:p></o:p></h2><p class=MsoNormal><b><span lang=EN-GB>Sleep</span></b><span lang=EN-GB> helps<o:p></o:p></span></p><!--EndFragment--></body></html>`;
const NOTES = `<html><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8"><style type="text/css">p.p1 {margin: 0.0px; font: 13.0px 'Helvetica Neue'}</style></head><body><p class="p1"><b>Sleep</b> helps</p><ul class="Apple-dash-list"><li class="li1">Naps</li><li class="li1">Nights</li></ul></body></html>`;
const WEBSITE = `<article><script>window.bad = 1</script><style>p{color:red}</style><h4>Small heading</h4><p>Text with <img src="x" onerror="window.bad = 1" alt="a picture"> and a <a href="javascript:window.bad=1">trap</a>.</p><pre>const a = 1;\nnext()</pre></article>`;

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
