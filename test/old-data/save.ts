// Saves made-up cards the way drey stores them today. Every later version is then checked against them:
//
//   node test/old-data/save.ts 2027-01-31-with-pictures
//
// DREY_CODE=/a/folder/with/an/older/version saves them the way that version did.
import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DocNode } from '../../shared/types.ts';
import { contents } from './contents.ts';

const [name] = process.argv.slice(2);
const target = join(import.meta.dirname, `${name}.db`);
if (!name) throw new Error('Give it a name, such as 2027-01-31-with-pictures.');
if (existsSync(target)) throw new Error(`${target} is already there. What an older version saved can’t be saved again by this one.`);

const code = resolve(process.env.DREY_CODE ?? join(import.meta.dirname, '../..'));
const { Store } = await import(join(code, 'server/store.ts')) as typeof import('../../server/store.ts');
const knowsLinks = 'linksTo' in Store.prototype;
const knowsToggles = existsSync(join(code, 'src/toggle.ts'));

const text = (value: string, ...marks: (string | { type: string; attrs: object })[]): DocNode =>
  ({ type: 'text', text: value, ...(marks.length && { marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)) }) }) as DocNode;
const website = (href: string) => ({ type: 'link', attrs: { href, target: '_blank', rel: 'noopener noreferrer nofollow', class: null, title: null } });
const node = (type: string, attrs: object | undefined, ...content: DocNode[]): DocNode =>
  ({ type, ...(attrs && { attrs }), ...(content.length && { content }) }) as DocNode;
const p = (...content: DocNode[]) => node('paragraph', undefined, ...content);
const doc = (title: DocNode[], ...content: DocNode[]) => node('doc', undefined, node('title', undefined, ...title), ...content);
const cardLink = (cardId: string, linkName: string | null = null) => node('cardLink', { cardId, name: linkName });

const cards: Record<string, DocNode> = {
  // One of everything the buttons above a card can make.
  everything: doc([text('One of everything')],
    node('heading', { level: 1 }, text('Large')),
    node('heading', { level: 2 }, text('Small')),
    node('heading', { level: 3 }, text('Pasted from somewhere')),
    p(text('Plain, '), text('bold', 'bold'), text(', '), text('italic', 'italic'), text(', '), text('both', 'bold', 'italic'), text(', '),
      text('gone', 'strike'), text(', '), text('under', 'underline'), text(', '), text('code()', 'code'), text(', '), text('a website', website('https://example.com/a?b=c&d=e#f')), text('.')),
    p(text('First line'), node('hardBreak', undefined), text('second line')),
    p(),
    node('bulletList', undefined,
      node('listItem', undefined, p(text('Outside')), node('bulletList', undefined, node('listItem', undefined, p(text('Inside')))))),
    node('orderedList', { start: 3, type: null }, node('listItem', undefined, p(text('Third'))), node('listItem', undefined, p(text('Fourth')))),
    node('taskList', undefined,
      node('taskItem', { checked: true }, p(text('Done'))),
      node('taskItem', { checked: false }, p(text('Not done')), node('taskList', undefined, node('taskItem', { checked: true }, p(text('Part of it')))))),
    node('blockquote', undefined, p(text('Someone said this.'))),
    node('codeBlock', { language: null }, text('if (a[[0]] < 1) {\n  b = "<b>";\n}')),
    ...(knowsToggles ? [
      node('toggle', { folded: false }, node('heading', { level: 1 }, text('Large and open')), p(text('Can be folded away.')),
        node('toggle', { folded: true }, p(text('Folded')), p(text('Nobody sees this right away.')), node('bulletList', undefined, node('listItem', undefined, p(text('Not this either')))))),
      node('toggle', { folded: true }, node('heading', { level: 2 }, text('Small and folded')), p(text('Hidden'))),
      node('toggle', { folded: false }, p(text('Nothing in it yet'))),
    ] : []),
    node('horizontalRule', undefined),
    p(text('The end'))),
  'other-letters': doc([text('学习笔记 – Größe, naïve, עברית 🐿️')], p(text('间隔重复比一次学完更有效。')), p(text('Two  spaces, a\ttab, and [[brackets]] that aren’t a link.'))),
  'title-only': doc([text('Only a title')]),
  untitled: doc([], p(text('A card without a title'))),
  long: doc([text('A long one')], ...Array.from({ length: 40 }, (_, i) => p(text(`Paragraph ${i + 1} of a card that was made less high than its text.`)))),
  loose: doc([text('On no board')], p(text('Only in All cards.'))),
  binned: doc([text('In the trash')], p(text('Can still be restored.'))),
};
if (knowsLinks) {
  cards.links = doc([text('Links to '), cardLink('title-only')],
    p(text('See '), cardLink('other-letters'), text(' and '), cardLink('everything', 'a name of its own'), text(', or '), cardLink('binned'), text(' in the trash.')),
    p({ ...cardLink('long'), marks: [{ type: 'bold' }] }));
}

const folder = await mkdtemp(join(tmpdir(), 'drey-old-'));
const store = new Store(folder);
for (const [id, content] of Object.entries(cards)) store.createCard({ id, doc: content });
const at = (id: string, x: number, y: number, more = {}) => ({ id: `${id}-here`, cardId: id, x, y, w: 280, h: 100, fit: true, color: 0, ...more });
store.createBoard({ id: 'first', name: 'First board' });
store.saveLayout('first', {
  rev: 1,
  placements: [
    at('everything', 0, 0, { w: 420, h: 900, color: 3 }), at('other-letters', 520, 0, { color: 6 }), at('title-only', 520, 300), at('untitled', 520, 420),
    at('long', 900.5, -20.25, { w: 333, h: 240, fit: false, color: 1 }), at('binned', 900, 500), ...(knowsLinks ? [at('links', 900, 300)] : []),
  ],
  groups: [{ id: 'a-group', title: 'Smaller ones', x: 490, y: -60, w: 340, h: 620, color: 4 }, { id: 'no-name', title: '', x: 1400, y: 0, w: 200, h: 150, color: 0 }],
  connections: [
    { id: 'c1', source: 'everything-here', sourceSide: 'right', target: 'other-letters-here', targetSide: 'left', label: 'leads to' },
    { id: 'c2', source: 'long-here', sourceSide: 'bottom', target: 'a-group', targetSide: 'top', label: '' },
  ],
});
store.createBoard({ id: 'second', name: '第二 board' });
store.saveLayout('second', { rev: 1, placements: [{ ...at('everything', 40, 40, { w: 420, h: 900, color: 5 }), id: 'also-here' }], groups: [], connections: [] });
store.createBoard({ id: 'empty', name: 'Empty' });
store.createBoard({ id: 'deleted', name: 'Deleted board' });
store.deleteBoard('deleted');
store.deleteCard('binned');

store.backupNow();
const [copy] = store.backups().files;
await copyFile(join(folder, 'backups', copy.name), target);
await writeFile(target.replace(/db$/, 'json'), `${JSON.stringify(contents(store), null, 1)}\n`);
store.close();
await rm(folder, { recursive: true });
console.log(`Saved ${target}, and what’s in it next to it.`);
