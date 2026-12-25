import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { blocksToText, keepSame, textToBlocks, textToTitle, titleToText } from '../server/cardText.ts';
import { titleLine, type FindTitle } from '../shared/doc.ts';
import type { Card } from '../shared/types.ts';
import { madeId, startAssistant } from './assistant.ts';
import { doc, newFolder, newStore, p, t } from './store.ts';

const project = join(import.meta.dirname, '..');
const find: FindTitle = (cardId) => titleLine(doc(`Card ${cardId}`));

test('a card says the same after it went through Markdown', () => {
  const { cards }: { cards: Card[] } = JSON.parse(readFileSync(join(import.meta.dirname, 'old-data/2026-12-24-toggles.json'), 'utf8'));
  for (const { id, doc: { content } } of cards) {
    const [title, ...blocks] = content!;
    const text = blocksToText(blocks, find);
    assert.equal(blocksToText(textToBlocks(text, find), find), text, id);
    assert.equal(titleToText({ type: 'doc', content: [textToTitle(titleToText({ type: 'doc', content: [title] }, find), find)] }, find), titleToText({ type: 'doc', content: [title] }, find));
  }
});

test('what assistants write becomes what drey has', () => {
  const reads = (text: string) => blocksToText(textToBlocks(text, find), find);
  assert.equal(reads('他说**“重点”**很重要'), '他说**“重点”**很重要');
  assert.equal(reads('#### Deep\n* a\n* b\n\n![A cat](https://e.com/cat.png)'), '### Deep\n\n- a\n- b\n\n[A cat](https://e.com/cat.png)');
  assert.equal(reads('| a |\n|---|\n| 1 |'), '```\n| a |\n|---|\n| 1 |\n```');
  // The first link follows the title of the card, because it has no name of its own.
  assert.deepEqual(textToBlocks('[Card a](card:a) [it](card:a)', find)[0].content!.flatMap((n) => n.attrs ?? []), [{ cardId: 'a', name: null }, { cardId: 'a', name: 'it' }]);
});

test('an edit leaves the rest of the card alone, also its empty lines', () => {
  const before = [p('One'), p(), p('Two'), p(), p(), p('Three')];
  const next = keepSame(before, textToBlocks(blocksToText(before, find).replace('Two', '2'), find), find);
  assert.deepEqual(next.map((b) => b.content?.[0]?.text ?? ''), ['One', '', '2', '', '', 'Three']);
  assert.equal(next[0], before[0]);
});

test('an assistant finds, writes, changes and connects cards', async () => {
  const folder = newFolder();
  const assistant = await startAssistant({ command: process.execPath, args: ['--disable-warning=ExperimentalWarning', join(project, 'server/mcp.ts')], env: { DREY_DATA: folder } });
  after(assistant.close);
  await assert.rejects(assistant.use('list_boards'), /Open drey once first/);

  const { store } = newStore(folder);
  store.createCard({ id: 'sleep', doc: doc('Sleep', p('It helps ', t('memory', 'bold'), '.')) });
  assert.match(await assistant.use('search_cards', { query: 'memory' }), /\[Sleep\]\(card:sleep\)/);
  const naps = madeId(await assistant.use('create_card', { title: 'Naps', text: 'Short [Sleep](card:sleep).' }));
  await assert.rejects(assistant.use('create_card', { title: 'Lost', text: '[Nowhere](card:nowhere)' }), /Nothing was saved.*nowhere/);

  await assistant.use('edit_card', { card_id: naps, title: 'A nap', replace: [{ old: 'Short', new: 'A bit of' }], append: '- [ ] Try one' });
  await assert.rejects(assistant.use('edit_card', { card_id: naps, replace: [{ old: 'Short', new: '' }] }), /Nothing was changed/);
  assert.match(await assistant.use('read_cards', { card_ids: [naps] }), /Title: A nap[^]*A bit of \[Sleep\]\(card:sleep\)\.\n\n- \[ \] Try one$/);

  const board = madeId(await assistant.use('create_board', { name: 'Rest' }));
  await assistant.use('add_to_board', { board_id: board, card_ids: ['sleep', naps], connections: [{ from: 'sleep', to: naps, label: 'also' }] });
  const { placements: [one, two], connections } = store.boardContents(board);
  assert.ok(two.x > one.x + one.w && two.y === one.y, 'next to each other');
  assert.deepEqual(connections.map((c) => [c.source, c.sourceSide, c.target, c.targetSide, c.label]), [[one.id, 'right', two.id, 'left', 'also']]);
  assert.match(await assistant.use('read_board', { board_id: board }), /\[Sleep\]\(card:sleep\) → \[A nap\]\(card:[\w-]+\): also/);

  await assistant.use('delete_card', { card_id: naps });
  assert.deepEqual(store.trash().map((c) => c.title), ['A nap']);
});
