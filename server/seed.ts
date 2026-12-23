import type { DocNode } from '../shared/types.ts';
import type { Store } from './store.ts';

const text = (s: string): DocNode[] =>
  s.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) =>
    part.startsWith('**') ? { type: 'text', text: part.slice(2, -2), marks: [{ type: 'bold' }] } : { type: 'text', text: part });
const p = (s: string): DocNode => ({ type: 'paragraph', content: text(s) });
const ul = (...items: string[]): DocNode => ({
  type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [p(i)] })),
});
const tasks = (...items: string[]): DocNode => ({
  type: 'taskList', content: items.map((i) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(i)] })),
});
const doc = (title: string, ...content: DocNode[]): DocNode => ({
  type: 'doc', content: [{ type: 'title', content: text(title) }, ...content],
});

/** A small example board, created only when Squirrel starts with no data. */
export function seed(store: Store) {
  const card = (id: string, d: DocNode) => store.createCard({ id, doc: d });
  card('sample-start', doc('Start here', tasks(
    'Double-click an empty spot to write a card',
    'Double-click a card to edit it',
    'Drag from a dot on a card’s edge to connect it',
    'Drop that line on an empty spot to make a new, connected card',
    'Drag any card in from the list on the left',
  )));
  card('sample-forgetting', doc('Forgetting curve',
    p('We lose much of what we learn soon after learning it, and then the loss slows down.'),
    p('Hermann Ebbinghaus measured this on himself and published the results in 1885.')));
  card('sample-spacing', doc('Spacing',
    p('Several short sessions spread over days beat **one long session** of the same total length.'),
    ul('Review when it starts to feel hard', 'Leave longer gaps each time')));
  card('sample-retrieval', doc('Retrieval practice',
    p('Pulling an idea out of memory strengthens it more than reading it again.'),
    ul('Close the book and explain it', 'Turn headings into questions')));
  card('sample-question', doc('What do I still not get?',
    p('Keep open questions as cards. They show you where to look next.')));

  store.createBoard({ id: 'sample-board', name: 'How learning sticks' });
  const at = (id: string, color: number, x: number, y: number, w = 280, h = 170) =>
    ({ id: `at-${id}`, cardId: `sample-${id}`, x, y, w, h, fit: true, color });
  const link = (id: string, source: string, sourceSide: string, target: string, targetSide: string, label: string) =>
    ({ id, source: `at-${source}`, target: `at-${target}`, sourceSide, targetSide, label });
  store.saveLayout('sample-board', {
    rev: 1,
    placements: [
      at('start', 3, 0, 0, 300, 250), at('forgetting', 0, 400, 60, 280, 200), at('spacing', 5, 840, 0, 290, 200),
      at('retrieval', 5, 840, 270, 290, 200), at('question', 2, 400, 390),
    ],
    groups: [{ id: 'sample-group', title: 'What works against it', x: 810, y: -50, w: 350, h: 550, color: 5 }],
    connections: [
      link('sample-c1', 'forgetting', 'right', 'spacing', 'left', 'slowed by'),
      link('sample-c2', 'forgetting', 'right', 'retrieval', 'left', 'slowed by'),
      link('sample-c3', 'question', 'right', 'retrieval', 'left', 'answer from memory'),
    ],
  });
}
