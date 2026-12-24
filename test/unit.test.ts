import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { appOf, trialApp } from '../mac/app.ts';
import { convert, save, type Backup } from '../server/heptabase.ts';
import { seed } from '../server/seed.ts';
import { Store } from '../server/store.ts';
import { bodyText, isBlank, linkText, titleLine, titleOf, type FindTitle } from '../shared/doc.ts';
import { buildExport } from '../shared/export.ts';
import { freeSpot, spotInView } from '../shared/layout.ts';
import { docToMarkdown } from '../shared/markdown.ts';
import type { DocNode } from '../shared/types.ts';
import { contents, plain } from './old-data/contents.ts';

const folders: string[] = [];
const open: Store[] = [];
after(() => {
  open.forEach((s) => s.close());
  folders.forEach((f) => rmSync(f, { recursive: true, force: true }));
});
function newStore() {
  const folder = mkdtempSync(join(tmpdir(), 'drey-test-'));
  folders.push(folder);
  const store = new Store(folder);
  open.push(store);
  return { store, folder };
}

const t = (text: string, ...marks: string[]): DocNode => ({ type: 'text', text, marks: marks.map((type) => ({ type })) });
const p = (...content: (DocNode | string)[]): DocNode => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? t(c) : c)) });
const doc = (title: string, ...content: DocNode[]): DocNode => ({ type: 'doc', content: [{ type: 'title', content: title ? [t(title)] : [] }, ...content] });
const titled = (...content: (DocNode | string)[]): DocNode => ({ type: 'doc', content: [{ ...p(...content), type: 'title' }] });
const link = (cardId: string, name: string | null = null, ...marks: string[]): DocNode =>
  ({ type: 'cardLink', attrs: { cardId, name }, marks: marks.map((type) => ({ type })) });
const finder = (docs: Record<string, DocNode>): FindTitle => (cardId) => docs[cardId] && titleLine(docs[cardId]);
const md = (...content: DocNode[]) => docToMarkdown(doc('T', ...content)).replace(/^# T\n\n/, '').trimEnd();
const place = (id: string, cardId: string, extra = {}) => ({ id, cardId, x: 0, y: 0, w: 280, h: 100, fit: true, color: 0, ...extra });
const connect = (id: string, source: string, target: string) => ({ id, source, target, sourceSide: 'right', targetSide: 'left', label: 'why' });

test('markdown: marks nest and never wrap spaces', () => {
  assert.equal(md(p(t('a ', 'bold'), t('b', 'bold', 'italic'), ' c')), '**a *b*** c');
  assert.equal(md(p('x', t(' bold ', 'bold'), 'y')), 'x **bold** y');
  assert.equal(md(p(t('a`b', 'code'))), '``a`b``');
  assert.equal(md(p({ type: 'text', text: 'site', marks: [{ type: 'link', attrs: { href: 'https://e.com/a_(b)' } }] })), '[site](<https://e.com/a_(b)>)');
});

test('markdown: ordinary text is not read back as formatting', () => {
  assert.equal(md(p('2 * 3 * 4 and snake_case [x] <b>')), '2 \\* 3 \\* 4 and snake\\_case \\[x\\] \\<b>');
  assert.equal(md(p('# not a heading')), '\\# not a heading');
  assert.equal(md(p('1. not a list')), '1\\. not a list');
  assert.equal(md(p('- not a list')), '\\- not a list');
  assert.equal(md(p('---')), '\\---');
});

test('markdown: lists, tasks, quotes and code', () => {
  const li = (...c: DocNode[]): DocNode => ({ type: 'listItem', content: c });
  const ul = (...c: DocNode[]): DocNode => ({ type: 'bulletList', content: c });
  assert.equal(md(ul(li(p('one'), ul(li(p('two')))), li(p('three')))), '- one\n  - two\n- three');
  assert.equal(md({ type: 'orderedList', attrs: { start: 9 }, content: [li(p('a')), li(p('b'), p('c'))] }), '9. a\n10. b\n\n    c');
  assert.equal(md({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('done')] }] }), '- [x] done');
  assert.equal(md({ type: 'blockquote', content: [p('a'), p('b')] }), '> a\n>\n> b');
  assert.equal(md({ type: 'codeBlock', attrs: { language: 'md' }, content: [t('```\nx\n```')] }), '````md\n```\nx\n```\n````');
  assert.equal(md(ul(li(p('a'))), ul(li(p('b')))), '- a\n\n<!-- -->\n\n- b');
  assert.equal(md(p('a', { type: 'hardBreak' }, 'b')), 'a\\\nb');
});

test('markdown: toggles become what other apps can fold', () => {
  const toggle = (...content: DocNode[]): DocNode => ({ type: 'toggle', attrs: { folded: true }, content });
  const h = (level: number, text: string): DocNode => ({ type: 'heading', attrs: { level }, content: [t(text)] });
  assert.equal(md(toggle(h(2, 'Dances'), p('They dance'), toggle(h(3, 'Round'), p('Near')))), '## Dances\n\nThey dance\n\n### Round\n\nNear');
  assert.equal(md(p('a'), toggle(p('one'), p('inside'), toggle(p('deeper'))), toggle(p('two')), p('b')), 'a\n\n- one\n\n  inside\n  - deeper\n- two\n\nb');
  assert.equal(md({ type: 'bulletList', content: [{ type: 'listItem', content: [p('item'), toggle(h(1, 'Large'), p('x'))] }] }), '- item\n\n  # Large\n\n  x');
  assert.equal(bodyText(doc('T', toggle(p('one'), p('inside'))), () => undefined), 'one\ninside');
});

test('folding something keeps the date of the card', () => {
  const { store } = newStore();
  const folding = (folded: boolean, inside: string) => doc('T', { type: 'toggle', attrs: { folded }, content: [p('line'), p(inside)] });
  store.createCard({ id: 'c1', doc: folding(false, 'a') }, { createdAt: 1, updatedAt: 1 });
  const folded = store.updateCard('c1', { rev: 1, doc: folding(true, 'a') });
  assert.deepEqual([folded.updatedAt, folded.rev, folded.doc], [1, 2, folding(true, 'a')]);
  assert.ok(store.updateCard('c1', { rev: 2, doc: folding(true, 'b') }).updatedAt > 1);
});

test('body text and blank cards', () => {
  assert.equal(bodyText(doc('T', p('a', t('b', 'bold')), p('c')), () => undefined), 'ab\nc');
  assert.ok(isBlank(doc('', p())));
  assert.ok(!isBlank(doc('x')));
  // A blank new card is deleted for good, so a link has to count as something written.
  assert.ok(!isBlank(doc('', p(link('c1')))));
  assert.ok(!isBlank(titled(link('c1'))));
});

test('a link shows its own name, or else the title of the card', () => {
  const find = finder({ a: titled('Spacing') });
  assert.equal(linkText(link('a'), find), 'Spacing');
  assert.equal(linkText(link('a', 'my words'), find), 'my words');
  assert.equal(linkText(link('missing'), find), 'Untitled');
  assert.equal(linkText(link('missing', 'my words'), find), 'my words');
  assert.equal(bodyText(doc('T', p('See ', link('a'), ' and ', link('a', 'this'))), find), 'See Spacing and this');
});

test('titles that link to each other show each title once', () => {
  const show = (docs: Record<string, DocNode>) => Object.entries(docs).map(([id, d]) => titleOf(id, d, finder(docs)));
  assert.deepEqual(show({ a: titled('Spacing or ', link('b')), b: titled('Cramming or ', link('a')) }), ['Spacing or Cramming or', 'Cramming or Spacing or']);
  assert.deepEqual(show({ a: titled(link('b')), b: titled(link('a')) }), ['Untitled', 'Untitled']);
  assert.deepEqual(show({ a: titled('Me and ', link('a')) }), ['Me and']);
  // A name of its own always wins, even on a link that leads back.
  assert.deepEqual(show({ a: titled('Spacing or ', link('b')), b: titled('Cramming or ', link('a', 'that')) }), ['Spacing or Cramming or that', 'Cramming or that']);
  // Many cards that all link to all others still finish.
  const ids = Array.from({ length: 30 }, (_, i) => `c${i}`);
  assert.equal(show(Object.fromEntries(ids.map((id) => [id, titled(...ids.map((other) => link(other)))]))).length, 30);
});

test('renaming a card carries through to the cards that link to it', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('Spacing') });
  store.createCard({ id: 'c2', doc: titled('More on ', link('c1')) });
  store.createCard({ id: 'c3', doc: doc('Third', p('See ', link('c2'))) });
  store.createCard({ id: 'c4', doc: doc('Fourth', p('See ', link('c1', 'my words'))) });
  const before = store.card('c3');
  const ids = (q: string) => store.searchCards(q).map((c) => c.id).sort();
  assert.deepEqual(ids('spacing'), ['c1', 'c2', 'c3']);
  store.updateCard('c1', { rev: 1, doc: doc('Interleaving') });
  assert.equal(store.card('c2').title, 'More on Interleaving');
  assert.deepEqual(ids('interleaving'), ['c1', 'c2', 'c3']);
  assert.deepEqual(ids('spacing'), []);
  assert.deepEqual(ids('my words'), ['c4']);
  // The writing in the linking card didn't change, so an open editor can still save it.
  assert.equal(store.card('c3').rev, before.rev);
  assert.equal(store.card('c3').updatedAt, before.updatedAt);
});

test('renaming ends when titles link in a circle', () => {
  const { store } = newStore();
  store.createCard({ id: 'a', doc: titled('One ', link('b')) });
  store.createCard({ id: 'b', doc: titled('Two ', link('a')) });
  assert.deepEqual(['a', 'b'].map((c) => store.card(c).title), ['One Two', 'Two One']);
  store.updateCard('a', { rev: 1, doc: titled('Three ', link('b')) });
  assert.deepEqual(['a', 'b'].map((c) => store.card(c).title), ['Three Two', 'Two Three']);
});

test('linked from: only cards that are not in the trash, and never the card itself', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('Target', p(link('c1'))) });
  store.createCard({ id: 'c2', doc: doc('Linking', p('twice ', link('c1'), link('c1'))) });
  store.createCard({ id: 'c3', doc: doc('Gone', p(link('c1'))) });
  store.createCard({ id: 'c4', doc: doc('Only writes about "cardId":"c1"') });
  store.deleteCard('c3');
  assert.deepEqual(store.linksTo('c1'), [{ id: 'c2', title: 'Linking' }]);
});

test('a card with only a link goes to the trash, and links to it keep its title', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('Target') });
  store.createCard({ id: 'c2', doc: doc('', p(link('c1'))) });
  store.deleteCard('c2');
  store.deleteCard('c1');
  assert.deepEqual(store.trash().map((i) => i.id).sort(), ['c1', 'c2']);
  assert.deepEqual(store.linkedCards(), [{ id: 'c1', title: doc('Target').content![0], inTrash: true }]);
  store.restore('card', 'c1');
  assert.equal(store.linkedCards()[0].inTrash, false);
});

test('deleting for good: only from the trash, with its places, and links to it keep their words', () => {
  const { store } = newStore();
  store.createCard({ id: 'gone', doc: doc('Spacing') });
  store.createCard({ id: 'c1', doc: titled('On ', link('gone')) });
  store.createCard({ id: 'c2', doc: doc('Two', p('See ', link('gone'), ' and ', link('gone', 'this'), ' and ', link('c1'))) });
  store.createCard({ id: 'c3', doc: doc('Three', p(link('c1'))) });
  store.createBoard({ id: 'b1', name: 'B' });
  store.saveLayout('b1', { rev: 1, placements: [place('p1', 'gone'), place('p2', 'c2'), place('p3', 'c3')], groups: [], connections: [connect('k', 'p1', 'p2'), connect('l', 'p2', 'p3')] });
  const card = { kind: 'card', id: 'gone' };
  assert.throws(() => store.deleteForGood({ items: [card] }), { status: 404 });
  store.deleteCard('gone');
  assert.throws(() => store.deleteForGood({ items: [{ kind: 'board', id: 'gone' }] }), { status: 404 });
  assert.throws(() => store.deleteForGood({}), { status: 400 });
  const before = store.card('c2');

  assert.deepEqual(store.deleteForGood({ items: [card, { kind: 'card', id: 'c3' }] }).changed.sort(), ['c1', 'c2']);
  assert.deepEqual(store.trash(), []);
  assert.throws(() => store.restore('card', 'gone'), { status: 404 });
  const after = store.card('c2');
  assert.deepEqual(after.doc, doc('Two', p('See ', link('gone', 'Spacing'), ' and ', link('gone', 'this'), ' and ', link('c1'))));
  assert.deepEqual([after.rev, after.updatedAt], [before.rev + 1, before.updatedAt]);
  assert.equal(store.card('c1').title, 'On Spacing');
  assert.deepEqual(store.searchCards('Spacing').map((c) => c.id).sort(), ['c1', 'c2', 'c3']);
  assert.equal(store.card('c3').rev, 1);
  const { placements, connections } = store.boardContents('b1');
  assert.deepEqual([placements.map((x) => x.id), connections.map((x) => x.id)], [['p2', 'p3'], ['l']]);
});

test('deleting a board for good keeps its cards', () => {
  const { store } = newStore();
  seed(store);
  const before = store.searchCards('').length;
  store.deleteCard('sample-start');
  store.deleteBoard('sample-board');
  assert.deepEqual(store.trash().map((i) => [i.id, i.cards]).sort(), [['sample-board', 4], ['sample-start', 0]]);
  assert.deepEqual(store.deleteForGood({ items: [{ kind: 'board', id: 'sample-board' }] }), { changed: [] });
  assert.deepEqual(store.trash().map((i) => i.id), ['sample-start']);
  assert.equal(store.searchCards('').length, before - 1);
  store.restore('card', 'sample-start');
  assert.deepEqual(store.boardsWith('sample-start'), []);
});

test('one card can sit on several boards, and edits show everywhere', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('Shared') });
  for (const b of ['b1', 'b2']) {
    store.createBoard({ id: b, name: b });
    store.saveLayout(b, { rev: 1, placements: [place(`${b}-p`, 'c1')], groups: [], connections: [] });
  }
  store.updateCard('c1', { rev: 1, doc: doc('Renamed') });
  assert.equal(store.boardContents('b2').cards[0].title, 'Renamed');
  assert.deepEqual(store.boardsWith('c1').map((b) => b.id), ['b1', 'b2']);
});

test('a card has its own colour on each board and none of its own', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('Shared') });
  for (const [b, color] of [['b1', 5], ['b2', 0]] as const) {
    store.createBoard({ id: b, name: b });
    store.saveLayout(b, { rev: 1, placements: [place(`${b}-p`, 'c1', { color })], groups: [], connections: [] });
  }
  assert.deepEqual(['b1', 'b2'].map((b) => store.boardContents(b).placements[0].color), [5, 0]);
  assert.ok(!('color' in store.card('c1')) && !('color' in store.searchCards('')[0]));
  assert.throws(() => store.saveLayout('b1', { rev: 2, placements: [place('x', 'c1', { color: 9 })], groups: [], connections: [] }), { status: 400 });
});

test('data from the first version keeps its colours, and is backed up before it changes', () => {
  const { store, folder } = newStore();
  store.createCard({ id: 'c1', doc: doc('Old') });
  for (const b of ['b1', 'b2']) {
    store.createBoard({ id: b, name: b });
    store.saveLayout(b, { rev: 1, placements: [place(`${b}-p`, 'c1')], groups: [], connections: [] });
  }
  const old = new DatabaseSync(join(folder, 'drey.db'));
  old.exec("ALTER TABLE placements DROP COLUMN color; ALTER TABLE cards ADD COLUMN color INTEGER NOT NULL DEFAULT 0; UPDATE cards SET color = 4; PRAGMA user_version = 1");
  old.close();
  const upgraded = new Store(folder);
  open.push(upgraded);
  assert.deepEqual(['b1', 'b2'].map((b) => upgraded.boardContents(b).placements[0].color), [4, 4]);
  assert.equal(upgraded.card('c1').title, 'Old');
  const [backup] = upgraded.backups().files;
  const copy = new DatabaseSync(join(folder, 'backups', backup.name), { readOnly: true });
  assert.equal(copy.prepare('SELECT color FROM cards').get()!.color, 4);
  copy.close();
});

const oldData = readdirSync(join(import.meta.dirname, 'old-data')).filter((name) => name.endsWith('.db')).sort();
for (const name of oldData) {
  test(`everything in ${name} is still there`, () => {
    const folder = mkdtempSync(join(tmpdir(), 'drey-test-'));
    folders.push(folder);
    copyFileSync(join(import.meta.dirname, 'old-data', name), join(folder, 'drey.db'));
    const expected = JSON.parse(readFileSync(join(import.meta.dirname, 'old-data', name.replace(/db$/, 'json')), 'utf8'));
    for (let again = 0; again < 2; again++) {
      const store = new Store(folder);
      assert.deepEqual(plain(contents(store)), expected);
      store.close();
    }
  });
}

test('there is data from every way of storing it', () => {
  const { folder } = newStore();
  const version = (path: string) => {
    const db = new DatabaseSync(path, { readOnly: true });
    try { return db.prepare('PRAGMA user_version').get()!.user_version; } finally { db.close(); }
  };
  assert.equal(version(join(import.meta.dirname, 'old-data', oldData.at(-1)!)), version(join(folder, 'drey.db')),
    'Data is stored in a new way. Keep some of it for later versions: node test/old-data/save.ts <date>-<what changed>');
});

test('the gallery gets full text only for the cards it shows', () => {
  const { store } = newStore();
  for (const c of ['c1', 'c2', 'c3']) store.createCard({ id: c, doc: doc(c) });
  assert.deepEqual(store.searchCards('', 2).map((c) => !!c.doc), [true, true, false]);
  assert.ok(store.searchCards('').every((c) => !c.doc));
});

test('a card needs a board until it is on one that isn’t in the trash', () => {
  const { store } = newStore();
  for (const c of ['c1', 'c2']) store.createCard({ id: c, doc: doc(c) });
  store.createBoard({ id: 'b1', name: 'B' });
  store.saveLayout('b1', { rev: 1, placements: [place('p1', 'c1')], groups: [], connections: [] });
  const loose = () => store.searchCards('').filter((c) => c.loose).map((c) => c.id).sort();
  assert.deepEqual(loose(), ['c2']);
  store.deleteBoard('b1');
  assert.deepEqual(loose(), ['c1', 'c2']);
});

test('cleaning up only deletes cards with nothing in them that aren’t on a board', () => {
  const { store } = newStore();
  const cards = { empty: doc(''), 'on-a-board': doc(''), 'only-a-title': doc('Title'), 'only-a-line': doc('', { type: 'horizontalRule' }) };
  for (const [id, content] of Object.entries(cards)) store.createCard({ id, doc: content });
  store.createBoard({ id: 'b1', name: 'B' });
  store.saveLayout('b1', { rev: 1, placements: [place('p1', 'on-a-board')], groups: [], connections: [] });
  assert.deepEqual(store.deleteEmptyCards(), ['empty']);
  assert.deepEqual(store.searchCards('').map((c) => c.id).sort(), ['on-a-board', 'only-a-line', 'only-a-title']);
});

test('a free spot never covers a card or a group', () => {
  const layout: { placements: any[]; groups: any[] } = { placements: [], groups: [{ x: -50, y: -20, w: 400, h: 300 }] };
  assert.deepEqual(freeSpot({ placements: [], groups: [] }), { x: 0, y: 0 });
  for (let i = 0; i < 12; i++) {
    const { x, y } = freeSpot(layout);
    for (const o of [...layout.placements, ...layout.groups]) assert.ok(x + 280 <= o.x || o.x + o.w <= x || y + 160 <= o.y || o.y + o.h <= y);
    layout.placements.push({ x, y, w: 280, h: 160 });
  }
});

test('stale saves are refused instead of overwriting newer work', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('One') });
  store.updateCard('c1', { rev: 1, doc: doc('Two') });
  assert.throws(() => store.updateCard('c1', { rev: 1, doc: doc('Old') }), { status: 409 });
  assert.equal(store.card('c1').title, 'Two');
  store.createBoard({ id: 'b1', name: 'B' });
  const empty = { placements: [], groups: [], connections: [] };
  store.saveLayout('b1', { rev: 1, ...empty });
  assert.throws(() => store.saveLayout('b1', { rev: 1, ...empty }), { status: 409 });
});

test('a failed layout save changes nothing', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('One') });
  store.createBoard({ id: 'b1', name: 'B' });
  const saved = store.saveLayout('b1', { rev: 1, placements: [place('p1', 'c1')], groups: [], connections: [] });
  const twice = [place('p2', 'c1'), place('p3', 'c1')];
  assert.throws(() => store.saveLayout('b1', { rev: saved.rev, placements: twice, groups: [], connections: [] }));
  assert.throws(() => store.saveLayout('b1', { rev: saved.rev, placements: [place('p1', 'c1', { x: NaN })], groups: [], connections: [] }), { status: 400 });
  assert.deepEqual(store.boardContents('b1').placements.map((x) => x.id), ['p1']);
});

test('restoring a card brings back its place and connections, even if the board was saved in between', () => {
  const { store } = newStore();
  for (const c of ['c1', 'c2']) store.createCard({ id: c, doc: doc(`Card ${c}`) });
  store.createBoard({ id: 'b1', name: 'B' });
  store.saveLayout('b1', { rev: 1, placements: [place('p1', 'c1', { x: 42 }), place('p2', 'c2')], groups: [], connections: [connect('k', 'p1', 'p2')] });
  store.deleteCard('c1');
  const { board, placements, groups, connections } = store.boardContents('b1');
  assert.equal(placements.length, 1);
  assert.equal(connections.length, 0);
  assert.equal(store.searchCards('Card').length, 1);
  store.saveLayout('b1', { rev: board.rev, placements, groups, connections });
  assert.deepEqual(store.trash().map((i) => i.id), ['c1']);
  store.restore('card', 'c1');
  const back = store.boardContents('b1');
  assert.equal(back.placements.find((x) => x.id === 'p1')?.x, 42);
  assert.equal(back.connections.length, 1);
  assert.equal(store.searchCards('Card').length, 2);
});

test('deleting a board keeps its cards', () => {
  const { store } = newStore();
  seed(store);
  const before = store.searchCards('').length;
  store.deleteBoard('sample-board');
  assert.equal(store.boards().length, 0);
  assert.equal(store.searchCards('').length, before);
  store.restore('board', 'sample-board');
  assert.equal(store.boardContents('sample-board').placements.length, 5);
});

test('search: partial words, short words, Chinese, symbols, title first', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('Biology', p('The mitochondria makes energy, 100% "yes"')) });
  store.createCard({ id: 'c2', doc: doc('Energy', p('记忆 and learning')) });
  const ids = (q: string) => store.searchCards(q).map((c) => c.id);
  assert.deepEqual(ids('chondr'), ['c1']);
  assert.deepEqual(ids('energy'), ['c2', 'c1']);
  assert.deepEqual(ids('记忆'), ['c2']);
  assert.deepEqual(ids('100%'), ['c1']);
  assert.deepEqual(ids('%'), ['c1']);
  assert.deepEqual(ids('"yes"'), ['c1']);
  assert.deepEqual(ids('energy nothing'), []);
  assert.match(store.searchCards('makes')[0].snippet, /makes/);
  store.createCard({ id: 'long', doc: doc('Long', p('wording '.repeat(40))) });
  assert.match(store.searchCards('wording')[0].snippet, /^(wording )+wording…$/);
});

test('export: unique safe names and a canvas that points at real files', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('What/why?') });
  store.createCard({ id: 'c2', doc: doc('what why') });
  store.createCard({ id: 'c3', doc: doc('') });
  store.createCard({ id: 'c4', doc: doc('长'.repeat(200)) });
  store.createBoard({ id: 'b1', name: 'My board' });
  store.saveLayout('b1', {
    rev: 1, placements: [place('p1', 'c1', { color: 5 }), place('p2', 'c2')], connections: [connect('k', 'p1', 'g')],
    groups: [{ id: 'g', title: 'Group', x: 0, y: 0, w: 500, h: 500, color: 1 }],
  });
  const files = buildExport(store.exportData(), store.findTitle);
  assert.ok(files['Cards/What why.md'] && files['Cards/what why 2.md'] && files['Cards/Untitled.md']);
  assert.ok(Object.keys(files).every((f) => Buffer.byteLength(f.split('/').at(-1)!) <= 255));
  const canvas = JSON.parse(files['Boards/My board.canvas']);
  for (const node of canvas.nodes.filter((n: any) => n.type === 'file')) assert.ok(files[node.file]);
  assert.deepEqual(canvas.nodes[0], { id: 'g', type: 'group', x: 0, y: 0, width: 500, height: 500, color: '1', label: 'Group' });
  assert.deepEqual(canvas.nodes.slice(1).map((n: any) => n.color), ['5', undefined]);
  assert.deepEqual(canvas.edges[0], { id: 'k', fromNode: 'p1', fromSide: 'right', toNode: 'g', toSide: 'left', label: 'why' });
  assert.equal(JSON.parse(files['drey.json']).cards.length, 4);
});

test('export: links lead to the other file, and stay as plain text when there is none', () => {
  const { store } = newStore();
  store.createCard({ id: 'c1', doc: doc('100% sure (maybe)') });
  store.createCard({ id: 'c2', doc: doc('Deleted') });
  store.createCard({ id: 'c3', doc: { type: 'doc', content: [titled('On ', link('c1')).content![0],
    p('See ', link('c1'), ', ', link('c1', 'my [words]', 'bold'), ' and ', link('c2'))] } });
  store.deleteCard('c2');
  const files = buildExport(store.exportData(), store.findTitle);
  const target = '100%25%20sure%20(maybe).md';
  assert.ok(files[`Cards/${decodeURIComponent(target)}`]);
  assert.equal(files['Cards/On 100% sure (maybe).md'],
    `# On [100% sure (maybe)](<${target}>)\n\nSee [100% sure (maybe)](<${target}>), [**my \\[words\\]**](<${target}>) and Deleted\n`);
});

test('a new card goes to the middle of the view, or to the closest free spot around it', () => {
  const view = { x: 1000, y: -500, w: 1200, h: 800 };
  assert.deepEqual(spotInView([], view), { x: 1460, y: -160 });
  const taken = [{ x: 1460, y: -200, w: 280, h: 200 }];
  for (let i = 0; i < 6; i++) {
    const at = spotInView(taken, view)!;
    assert.ok(at.x >= view.x && at.x + 280 <= view.x + view.w && at.y >= view.y && at.y + 120 <= view.y + view.h, 'in view');
    assert.ok(taken.every((t) => at.x + 280 <= t.x || t.x + t.w <= at.x || at.y + 120 <= t.y || t.y + t.h <= at.y), 'covers nothing');
    taken.push({ ...at, w: 280, h: 120 });
  }
  assert.equal(spotInView([{ x: 0, y: -2000, w: 5000, h: 5000 }], view), undefined);
  assert.equal(spotInView([], { ...view, w: 200, h: 90 }), undefined);
});

test('backups: one a day, only after changes, old ones pruned, and they open', () => {
  const { store, folder } = newStore();
  const backups = join(folder, 'backups');
  assert.equal(store.backupIfDue(), false);
  store.createCard({ id: 'c1', doc: doc('Precious') });
  assert.equal(store.backupIfDue(), true);
  assert.equal(store.backupIfDue(), false);
  for (let d = 10; d < 30; d++) writeFileSync(join(backups, `drey-2020-01-${d}.db`), '');
  rmSync(join(backups, readdirSync(backups).find((f) => !f.includes('2020'))!));
  store.backupNow();
  store.updateCard('c1', { rev: 1, doc: doc('Precious 2') });
  // Make sure the change is newer than every existing file, whatever the clock's resolution.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  store.updateCard('c1', { rev: 2, doc: doc('Precious 3') });
  assert.equal(store.backupIfDue(), true);
  const names = readdirSync(backups);
  assert.equal(names.filter((n) => /\d\d\d\d-\d\d-\d\d\.db$/.test(n)).length, 14);
  assert.equal(names.filter((n) => /-\d{6}\.db$/.test(n)).length, 1);
  const newest = names.filter((n) => /\d\d\d\d-\d\d-\d\d\.db$/.test(n)).sort().at(-1)!;
  const copy = new DatabaseSync(join(backups, newest), { readOnly: true });
  assert.equal(copy.prepare('SELECT title FROM cards').get()!.title, 'Precious 3');
  copy.close();
});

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

test('only main is the app with the real cards, and every branch and working tree has one of its own', () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'drey-test-')));
  folders.push(folder);
  const main = join(folder, 'drey');
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x', '-c', 'commit.gpgsign=false', ...args], { cwd: main, stdio: 'pipe' });
  execFileSync('git', ['init', '--initial-branch=main', main], { stdio: 'pipe' });
  git('commit', '--allow-empty', '--message=Start');
  git('worktree', 'add', '-b', 'worktree-folding', join(folder, 'folding'));
  git('worktree', 'add', '--detach', join(folder, 'no-branch'));

  const real = appOf(main);
  assert.equal(real.name, 'Drey');
  assert.equal(real.trial, undefined);
  const trials = [trialApp(main), appOf(join(folder, 'folding')), appOf(join(folder, 'no-branch'))];
  git('switch', '-c', 'some/other-idea');
  trials.push(appOf(main));
  assert.deepEqual(trials.map((app) => app.name), ['Drey main', 'Drey folding', 'Drey no-branch', 'Drey some-other-idea']);
  for (const [what, all] of Object.entries({
    path: [real, ...trials].map((app) => app.path), id: [real, ...trials].map((app) => app.id), data: [real, ...trials].map((app) => app.data),
    log: trials.map((app) => app.trial?.log),
  })) assert.equal(new Set(all).size, all.length, `each has its own ${what}`);
  // 4417 and 4418 are drey's, and the tests use some above 4480.
  for (const { trial } of trials) assert.ok(trial && trial.port >= 4500 && trial.port < 4900);
});
