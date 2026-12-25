import { madeId, startAssistant } from '../assistant.ts';
import { expect, expectOnScreen, test } from './drey.ts';

test('Settings has what an assistant needs, and what it does shows up while you write', async ({ drey, page }) => {
  // That's how the page finds out that a card was deleted.
  drey.expected = [/404.*\/api\/cards\//];
  // The real clipboard belongs to whoever is using this computer.
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async (text) => { document.documentElement.dataset.copied = text; };
  });
  await drey.open();
  await drey.button('Settings').click();
  const settings = page.locator('dialog.settings');
  await drey.button('Copy', settings).first().click();
  await expectOnScreen(drey.button('Copied', settings));
  const copied = () => page.locator('html').getAttribute('data-copied');
  expect(await copied()).toMatch(/^claude mcp add --scope user drey -e \S*DREY_DATA=\S+ -- \S+ \S+ \S+\/server\/mcp\.ts$/);
  await settings.getByText('Other apps').click();
  await drey.button('Copy', settings).last().click();
  await expect.poll(copied).toContain('mcpServers');
  const assistant = await startAssistant(JSON.parse((await copied())!).mcpServers.drey);
  await drey.button('Done').click();

  try {
    await drey.write(drey.card('Forgetting curve'));
    await drey.type(' I go on');
    const id = madeId(await assistant.use('create_card', { title: 'Sleep', text: 'It helps **memory**.\n\n- [ ] Read more' }));
    await assistant.use('add_to_board', { board_id: 'sample-board', card_ids: [id], connections: [{ from: 'sample-forgetting', to: id, label: 'also' }] });
    await expect(drey.card('Sleep')).toContainText('It helps memory.');
    await drey.type(' writing.');
    await expect(drey.card('Forgetting curve').locator('.ProseMirror')).toContainText('I go on writing.');
    await expect(page.locator('.link-label').getByText('also', { exact: true })).toBeVisible();
    const [from, to] = await Promise.all(['Forgetting curve', 'Sleep'].map(async (title) => (await drey.card(title).boundingBox())!));
    expect(to.x).toBeGreaterThan(from.x + from.width);

    await drey.press('Escape');
    await drey.saved();
    await assistant.use('edit_card', { card_id: 'sample-forgetting', title: 'Forgetting', replace: [{ old: 'I go on writing.', new: 'I went on.' }] });
    await expect(drey.card('Forgetting')).toContainText('I went on.');
    await assistant.use('delete_card', { card_id: id });
    await expect(drey.card('Sleep')).toHaveCount(0);
  } finally {
    await assistant.close();
  }
});
