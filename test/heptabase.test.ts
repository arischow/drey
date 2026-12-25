import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convert, save, type Backup } from '../server/heptabase.ts';
import { bodyText } from '../shared/doc.ts';
import { docToMarkdown } from '../shared/markdown.ts';
import { doc, newStore, t } from './store.ts';

/** A made-up Heptabase backup: a book's card in a group, with a line to another card, which leads to a third one that isn't on the board. */
function heptabase(): Backup {
  const h = (type: string, content: any[] = [], attrs = {}) => ({ type, attrs, content });
  const w = (text: string, type?: string, attrs = {}) => ({ type: 'text', text, ...(type && { marks: [{ type, attrs }] }) });
  const line = (...content: any[]) => h('paragraph', content);
  const head = (level: number, ...content: any[]) => h('heading', content, { level });
  const bullet = (...content: any[]) => h('bullet_list_item', content);
  const toggle = (...content: any[]) => h('toggle_list_item', content, { folded: true });
  const card = (id: string, title: string, ...content: any[]) =>
    ({ id, title, content: JSON.stringify(h('doc', content)), createdTime: '2022-03-04T05:06:07.000Z', lastEditedTime: '2023-03-04T05:06:07.000Z' });
  const on = { whiteboardId: 'b', x: 0, y: 0, width: 300, height: 200, color: 'white', isAutoHeight: true };
  const times = { createdTime: '2022-03-04T05:06:07.000Z', lastEditedTime: '2022-03-04T05:06:07.000Z' };
  const highlight = h('embed', [], { objectType: 'highlightElement', objectId: 'h' });
  return {
    whiteBoardList: [{ id: 'b', name: 'Bees', isTrashed: false }, { id: 'old', name: 'Bees', isTrashed: true }],
    cardList: [
      card('book', 'All About Bees', head(1, w('All About Bees')), toggle(head(2, w('Dances')), line(w('They '), w('dance', 'strong')), highlight),
        bullet(line(w('one')), bullet(line(w('deeper')))), bullet(line(w('two'))), toggle(line(w('folded')), line(w('inside'))), line()),
      card('dance', 'The dance', head(1, w('The '), w('dance', 'em')), line(h('card', [], { cardId: 'flower' })), highlight,
        line(w('my card', 'link', { href: 'https://app.heptabase.com/12-ab/card/book' }), w('red', 'color', { color: 'red' }), w('not', 'color', { color: null }))),
      card('flower', 'Flowers', bullet(line(w('Flowers'))), bullet(line(w('are colourful')))),
      card('other', 'Not needed', head(1, w('Not needed'))),
    ],
    cardInstances: [{ ...on, id: 'p1', cardId: 'book', color: 'blue' }, { ...on, id: 'p2', cardId: 'dance', x: 1000, isAutoHeight: false }],
    textElements: [{ ...on, ...times, id: 'words', y: 900, content: JSON.stringify(h('doc', [line(w('Just words'))])) }],
    highlightElementInstances: [],
    highlightElements: [{ id: 'h', sourceId: 's', highlight: h('doc', [line(w('Bees waggle.'))]), note: h('doc', [line(w('Funny!'))]) }],
    sources: [{ id: 's', title: 'All About Bees', subtitle: 'B. Keeper' }],
    sections: [{ ...on, id: 'g', title: 'Books', x: -50, y: -50, width: 400, height: 300, color: 'orange' }],
    connections: [{ id: 'l', whiteboardId: 'b', beginId: 'p2', endId: 'p1', beginPos: 'auto', endPos: 'auto', beginStyle: 'default', endStyle: 'none', description: JSON.stringify(h('doc', [line(w('has'))])) }],
    whiteboardInstances: [], tagList: [{ id: 't', name: 'books' }], cardTagList: [{ cardId: 'book', tagId: 't' }], properties: [], objectPropertyRelations: [],
  };
}

test('a board from Heptabase arrives with its cards and the ones they lead to', () => {
  const { store } = newStore();
  const imported = convert(heptabase(), 'Bees');
  assert.equal(save(store, imported), 0);
  const text = (id: string) => docToMarkdown(store.card(id).doc).trimEnd();
  assert.equal(text('book'), '# All About Bees\n\n## Dances\n\nThey **dance**\n\n> Bees waggle.\n\nFunny!\n\n- one\n  - deeper\n- two\n\n<!-- -->\n\n- folded\n\n  inside');
  const toggles = store.card('book').doc.content!.filter((n) => n.type === 'toggle');
  assert.deepEqual(toggles.map((n) => [n.attrs, n.content!.map((c) => c.type)]),
    [[{ folded: true }, ['heading', 'paragraph', 'blockquote', 'paragraph']], [{ folded: true }, ['paragraph', 'paragraph']]]);
  const { content } = store.card('dance').doc;
  const plainWord = (text: string) => ({ type: 'text', text });
  assert.deepEqual(content![0].content, [plainWord('The '), plainWord('dance')]);
  assert.deepEqual(content![1].content, [{ type: 'cardLink', attrs: { cardId: 'flower', name: null } }]);
  assert.equal(bodyText({ type: 'doc', content: [content![0], content![2]] }, () => undefined).trim(), 'Bees waggle.\n— B. Keeper, All About Bees');
  assert.deepEqual(content![4].content, [{ type: 'cardLink', attrs: { cardId: 'book', name: 'my card' } }, t('red', 'bold'), plainWord('not')]);
  assert.equal(text('flower'), '# Flowers\n\n- are colourful');
  assert.equal(store.card('words').title, '');
  assert.throws(() => store.card('other'));
  assert.equal(new Date(store.card('book').updatedAt).toISOString(), '2023-03-04T05:06:07.000Z');

  const { placements, groups, connections } = store.boardContents('b');
  assert.deepEqual(placements.map(({ id, cardId, x, w, fit, color }) => [id, cardId, x, w, fit, color]).sort(),
    [['p1', 'book', 0, 300, true, 5], ['p2', 'dance', 1000, 300, false, 0], ['words', 'words', 0, 300, true, 0]]);
  assert.deepEqual(groups.map((g) => [g.title, g.x, g.w, g.color]), [['Books', -50, 400, 2]]);
  // Its arrow was at the start.
  assert.deepEqual(connections.map((c) => [c.source, c.target, c.sourceSide, c.targetSide, c.label]), [['p1', 'p2', 'right', 'left', 'has']]);
  assert.deepEqual(imported.leftOut, ['All About Bees: the tag “books”']);
});

test('bringing in from Heptabase never replaces anything, and stops at what it does not know', () => {
  const { store } = newStore();
  store.createCard({ id: 'flower', doc: doc('My own flowers') });
  const imported = convert(heptabase(), 'Bees');
  assert.equal(save(store, imported), 1);
  assert.equal(store.card('flower').title, 'My own flowers');
  assert.throws(() => save(store, imported), /already in drey/);
  store.deleteBoard('b');
  assert.throws(() => save(store, imported), /already in drey/);

  assert.throws(() => convert(heptabase(), 'Wasps'), /There are 0 boards/);
  const strange = heptabase();
  strange.cardList[2].content = strange.cardList[2].content.replaceAll('bullet_list_item', 'hologram');
  assert.throws(() => convert(strange, 'Bees'), /“Flowers” has something .*hologram/);
  assert.throws(() => convert({ ...heptabase(), mindMapInstances: [{ id: 'm', whiteboardId: 'b' }] }, 'Bees'), /“Bees” .*mindMapInstances/);
});
