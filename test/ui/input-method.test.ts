import type { CDPSession } from '@playwright/test';
import { expect, test, type Drey } from './drey.ts';

// Chinese, Japanese and Korean are written with an input method: it shows what it makes of the letters so far, and Enter or Escape
// ends that. Those keys aren't meant for drey, but it still hears of them. Only Chrome can pretend to have an input method here.
// Safari tells the page about these keys in another order, so mac/Tests does the same with what the Mac app shows its page with.
test.skip(({ browserName }) => browserName !== 'chromium');

const places: Record<string, (drey: Drey) => Promise<unknown>> = {
  'the name of a board': (drey) => drey.button('How learning sticks').first().dblclick(),
  'the name of a group': (drey) => drey.page.locator('.section-label').dblclick(),
  'the label of a connection': (drey) => drey.page.locator('.link-label button').first().dblclick(),
  'the search on a board': (drey) => drey.press('Meta+k'),
  'a card on a board': (drey) => drey.write(drey.card('Spacing')),
  'the address of a link': async (drey) => {
    await drey.write(drey.card('Spacing'));
    await drey.button('Link to a website').click();
  },
  'a card in All cards': async (drey) => {
    await drey.openGallery();
    await drey.tile('Spacing').click();
  },
};

const key = async (browser: CDPSession, name: string) => {
  for (const type of ['rawKeyDown', 'keyUp'] as const) {
    // Every key that the input method uses has this number.
    await browser.send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: 229 });
  }
};

for (const [name, open] of Object.entries(places)) {
  test(`Enter and Escape of an input method don’t end ${name}`, async ({ drey, page, context }) => {
    await drey.open();
    await open(drey);
    const field = page.locator('input:focus, .ProseMirror:focus');
    await expect(field).toHaveCount(1);
    const written = () => field.evaluate((e) => (e as HTMLInputElement).value ?? e.textContent, undefined, { timeout: 1000 }).catch(() => 'It is gone.');
    const browser = await context.newCDPSession(page);
    const compose = (text: string) => browser.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });

    await compose('n');
    await compose('你');
    await expect.poll(written).toMatch(/你$/);
    await key(browser, 'Enter');
    await browser.send('Input.insertText', { text: '你' });
    await page.waitForTimeout(100);
    expect(await written(), 'after Enter').toMatch(/(^|[^你])你$/);

    await compose('好');
    await expect.poll(written).toMatch(/你好$/);
    await key(browser, 'Escape');
    await compose('');
    await page.waitForTimeout(100);
    expect(await written(), 'after Escape').toMatch(/(^|[^你])你$/);
  });
}
