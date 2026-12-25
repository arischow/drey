import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Card } from '../../shared/types.ts';
import { inTrash, type contents } from '../old-data/contents.ts';
import { expect, test, type Drey } from './drey.ts';

type Contents = ReturnType<typeof contents>;

const folder = join(import.meta.dirname, '../old-data');

/** Everything the server has right now, in the same order as in the file. */
async function read(drey: Drey, order: Contents): Promise<Contents> {
  const all = async (list: string, known: string[]) => {
    const ids = ((await drey.api(list)) as { id: string }[]).map((x) => x.id);
    return Promise.all([...known.filter((id) => ids.includes(id)), ...ids.filter((id) => !known.includes(id))].map((id) => drey.api(`${list}/${id}`)));
  };
  return {
    cards: await all('cards', order.cards.map((c) => c.id)) as Card[],
    boards: (await all('boards', order.boards.map((b) => b.board.id))).map(({ cards, ...board }) => board),
    trash: (await drey.api('trash')).map(inTrash),
  };
}

/** Without what the page works out again whenever it shows a board: how high the text of each card is, and when that was. */
const kept = ({ cards, boards, trash }: Contents) => ({
  cards, trash,
  boards: boards.map(({ board: { id, name, createdAt }, placements, ...rest }) =>
    ({ id, name, createdAt, ...rest, placements: placements.map((p) => (p.fit ? { ...p, h: 0 } : p)) })),
});

for (const name of readdirSync(folder).filter((file) => file.endsWith('.db')).map((file) => file.replace(/\.db$/, ''))) {
  test.describe(name, () => {
    test.use({ database: join(folder, `${name}.db`) });
    const before: Contents = JSON.parse(readFileSync(join(folder, `${name}.json`), 'utf8'));

    test('opening every board and card changes nothing', async ({ drey, page }) => {
      test.slow();
      await page.goto(drey.url);
      for (const { board, placements, groups, connections } of before.boards) {
        await drey.button(board.name).first().click();
        await expect(page).toHaveTitle(`${board.name} – drey`);
        await expect(drey.cards).toHaveCount(placements.filter((p) => before.cards.some((c) => c.id === p.cardId)).length);
        await expect(page.locator('.section')).toHaveCount(groups.length);
        await expect(page.locator('.react-flow__edge')).toHaveCount(connections.length);
        await drey.still();
        for (const card of await drey.cards.all()) {
          // At the start of the title, because there can be a link in the middle.
          await card.locator('.card-title').dblclick({ position: { x: 3, y: 10 } });
          await expect(drey.editor).toBeFocused();
          await drey.press('Escape');
          await expect(drey.editor).toHaveCount(0);
        }
      }
      await drey.openGallery();
      await expect(page.locator('.tile')).toHaveCount(before.cards.length);
      for (const tile of await page.locator('.tile').all()) {
        await tile.click();
        await expect(drey.editor).toBeFocused();
        await drey.button('Close', drey.window).click();
        await expect(drey.window).toHaveCount(0);
      }
      await drey.saved();
      expect(kept(await read(drey, before))).toEqual(kept(before));
    });

    test('a card from its trash comes back to its place', async ({ drey, page }) => {
      await page.goto(drey.url);
      await expect(page.locator('.section')).toHaveCount(2);
      await drey.openTrash();
      await drey.button('Restore', drey.trashed('In the trash')).click();
      await expect(drey.trashed('In the trash')).toHaveCount(0);
      await drey.button('First board').first().click();
      await expect(drey.card('In the trash')).toContainText('Can still be restored.');
      await drey.saved();
      const { placements } = (await read(drey, before)).boards.find((b) => b.board.id === 'first')!;
      expect(placements.find((p) => p.cardId === 'binned')).toMatchObject({ x: 900, y: 500, w: 280 });
    });

    test('writing in a card keeps the rest of it', async ({ drey, page }) => {
      await page.goto(drey.url);
      await drey.write(drey.card('One of everything'));
      await drey.type('!');
      await drey.press('Escape');
      await drey.saved();
      const [was, is] = [before, await read(drey, before)].map(({ cards }) => cards.find((c) => c.id === 'everything')!.doc);
      const end = is.content!.at(-1)!;
      expect(end).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'The end!' }] });
      expect([...is.content!.slice(0, -1), was.content!.at(-1)]).toEqual(was.content);
    });
  });
}
