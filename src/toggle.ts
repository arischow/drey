import { Node as TiptapNode, wrappingInputRule, type Editor } from '@tiptap/core';
import { Fragment, NodeRange, Slice, type Node as ProseNode, type ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, Plugin, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';

interface Found { pos: number; node: ProseNode }

const isToggle = (node?: ProseNode | null) => node?.type.name === 'toggle';
const labels = (folded: boolean) => ({ 'aria-expanded': String(!folded), 'aria-label': folded ? 'Unfold' : 'Fold' });

/** The toggle whose first line this is in. That line is always there, and what comes after it can be folded away. */
function atLine($at: ResolvedPos): Found | undefined {
  const depth = $at.depth - 1;
  return depth > 0 && isToggle($at.node(depth)) && !$at.index(depth) ? { pos: $at.before(depth), node: $at.node(depth) } : undefined;
}
export const onToggleLine = ({ selection }: EditorState) => !!atLine(selection.$from);
/** All toggles that have this place folded away, from the outside in. */
function hiding($at: ResolvedPos): Found[] {
  const found: Found[] = [];
  for (let depth = 1; depth <= $at.depth; depth++) {
    const node = $at.node(depth);
    if (isToggle(node) && node.attrs.folded && $at.index(depth)) found.push({ pos: $at.before(depth), node });
  }
  return found;
}
/** Where the first line of a toggle ends. */
const lineEnd = ({ pos, node }: Found) => pos + node.firstChild!.nodeSize;

/** Folding only changes what can be seen, so ⌘Z goes past it to the last change of the text. */
const setFolded = (tr: Transaction, pos: number, folded: boolean) => tr.setNodeAttribute(pos, 'folded', folded).setMeta('addToHistory', false);
function flip({ state, view }: Editor, { pos, node }: Found) {
  const tr = setFolded(state.tr, pos, !node.attrs.folded);
  if (hiding(tr.selection.$from).length && hiding(tr.selection.$to).length) tr.setSelection(TextSelection.create(tr.doc, lineEnd({ pos, node })));
  view.dispatch(tr);
}

/** Leaves everything that was in the toggle where it is. */
function unwrap(tr: Transaction, { pos, node }: Found) {
  const [$start, $end] = [tr.doc.resolve(pos + 1), tr.doc.resolve(pos + node.nodeSize - 1)];
  return tr.lift(new NodeRange($start, $end, $start.depth), $start.depth - 1).scrollIntoView();
}

/** Only text or a heading can be the first line of a toggle. Before it becomes something else, the toggle has to go. */
export function leaveToggle({ state, view }: Editor) {
  const toggle = atLine(state.selection.$from);
  if (toggle) view.dispatch(unwrap(state.tr, toggle));
}

/** Makes a toggle out of the selected blocks, with the first one as its line, or out of each selected item of a list. On that line, it does the opposite. */
export function toggleToggle(editor: Editor) {
  const { state, view } = editor;
  const { tr, schema: { nodes }, selection: { $from, $to, $anchor, $head } } = state;
  if (atLine($from)) return leaveToggle(editor);
  const range = $from.blockRange($to);
  if (!range) return;
  const { parent, depth, startIndex } = range;
  const list = /List$/.test(parent.type.name) ? depth : /Item$/.test(parent.type.name) && !startIndex ? depth - 1 : 0;
  if (list) {
    const items = $from.node(list).children;
    const [first, last] = [$from.index(list), $to.index(list) + 1];
    const rest = (some: readonly ProseNode[]) => (some.length ? [$from.node(list).copy(Fragment.from(some))] : []);
    const toggles = items.slice(first, last).map((item) => nodes.toggle.create(null, item.content));
    tr.replaceWith($from.before(list), $from.after(list), [...rest(items.slice(0, first)), ...toggles, ...rest(items.slice(last))]);
    // An item and a toggle are the same size, so only the edges of the list have moved the text.
    const moved = first ? 1 : -1;
    tr.setSelection(TextSelection.create(tr.doc, $anchor.pos + moved, $head.pos + moved));
  } else {
    // The title of the card stays what it is.
    const start = depth || startIndex ? range.start : parent.firstChild!.nodeSize;
    if (start >= range.end) return;
    const content = state.doc.slice(start, range.end).content;
    const ready = ['paragraph', 'heading'].includes(content.firstChild!.type.name);
    // A list, a quote or code can’t be the line itself, so it gets an empty one to write in.
    tr.replaceWith(start, range.end, nodes.toggle.create(null, ready ? content : Fragment.from(nodes.paragraph.create()).append(content)));
    tr.setSelection(ready
      ? TextSelection.create(tr.doc, Math.max($anchor.pos, start + 1) + 1, Math.max($head.pos, start + 1) + 1)
      : TextSelection.create(tr.doc, start + 2));
  }
  view.dispatch(tr.scrollIntoView());
}

function enter(editor: Editor): boolean {
  const { state, view, commands } = editor;
  const { selection: { $from, $to }, tr, schema: { nodes } } = state;
  if (!$from.sameParent($to)) return false;
  const line = $from.parent;
  const toggle = atLine($from);
  if (!toggle) {
    // An empty line in the middle would otherwise split the toggle in two. At the end, it leaves the toggle.
    const inside = $from.depth > 1 && isToggle($from.node(-1)) && !line.content.size && $from.index(-1) < $from.node(-1).childCount - 1;
    return inside && commands.splitBlock();
  }
  const { pos, node } = toggle;
  if (!line.content.size && node.childCount === 1) view.dispatch(unwrap(tr, toggle));
  // Makes room above, instead of taking what's inside away from its line.
  else if (line.content.size && !$to.parentOffset) view.dispatch(tr.insert(pos, nodes.paragraph.create()).scrollIntoView());
  else if (!node.attrs.folded) return commands.splitBlock();
  else {
    const rest = line.content.cut($to.parentOffset);
    const next = pos + node.nodeSize;
    tr.insert(next, nodes.toggle.create(null, rest.size ? line.copy(rest) : nodes.paragraph.create()));
    tr.setSelection(TextSelection.create(tr.doc, next + 2)).delete($from.pos, $from.end());
    view.dispatch(tr.scrollIntoView());
  }
  return true;
}

function backspace({ state, view, commands }: Editor): boolean {
  const { selection: { $from, empty }, tr } = state;
  if (!empty || $from.parentOffset || $from.depth < 1) return false;
  const toggle = atLine($from);
  if (toggle) {
    if (!commands.undoInputRule()) view.dispatch(unwrap(tr, toggle));
    return true;
  }
  const above = $from.index(-1) ? $from.node(-1).child($from.index(-1) - 1) : undefined;
  if (!isToggle(above) || !above!.attrs.folded || $from.parent.content.size) return false;
  // Otherwise the empty line would go into the toggle, and open it.
  const pos = $from.before() - above!.nodeSize;
  tr.delete($from.before(), $from.after()).setSelection(TextSelection.create(tr.doc, lineEnd({ pos, node: above! })));
  view.dispatch(tr.scrollIntoView());
  return true;
}

function forwardDelete(editor: Editor): boolean {
  const { state, view } = editor;
  const { selection: { $from, empty }, tr } = state;
  if (!empty || !$from.parent.isTextblock || $from.parentOffset < $from.parent.content.size) return false;
  const toggle = atLine($from);
  if (toggle?.node.attrs.folded && toggle.node.childCount > 1) {
    // Shows what the next press would pull up into this line.
    flip(editor, toggle);
    return true;
  }
  const pos = $from.after();
  const below = state.doc.nodeAt(pos);
  if (!isToggle(below)) return false;
  const spare = $from.parent.type.name !== 'title' && !toggle && !$from.parent.content.size && $from.index(-1);
  if (spare) view.dispatch(tr.delete($from.before(), pos).setSelection(TextSelection.create(tr.doc, $from.pos + 1)));
  else view.dispatch(unwrap(tr, { pos, node: below! }));
  return true;
}

function fold(editor: Editor): boolean {
  const { $from } = editor.state.selection;
  if ($from.parent.type.spec.code) return false;
  for (let depth = $from.depth - 1; depth > 0; depth--) {
    if (!isToggle($from.node(depth))) continue;
    flip(editor, { pos: $from.before(depth), node: $from.node(depth) });
    return true;
  }
  return false;
}

/** ⌘← and ⌘→ stay on their line. At the end of it, ProseMirror would go on to a dividing line next to it, even to one that is folded away. */
function staysOnLine({ state: { selection: { $from, empty }, doc } }: Editor, dir: 1 | -1): boolean {
  if (!empty || !$from.parent.isTextblock || $from.parentOffset !== (dir > 0 ? $from.parent.content.size : 0)) return false;
  const next = Selection.findFrom(doc.resolve(dir > 0 ? $from.after() : $from.before()), dir);
  return next instanceof NodeSelection && hiding(next.$from).length > 0;
}

/** The cursor is never in text that nobody can see. */
function keepInView(changed: boolean, old: EditorState, { selection, doc, tr }: EditorState): Transaction | undefined {
  const { $from, $to } = selection;
  const from = hiding($from);
  if (!from.length || hiding($to)[0]?.pos !== from[0].pos) return;
  // Undoing something in there shows what has changed.
  if (changed) return from.reduce((next, { pos }) => setFolded(next, pos, false), tr);
  const [outer] = from;
  const after = old.selection.head < $from.pos && Selection.findFrom(doc.resolve(outer.pos + outer.node.nodeSize), 1);
  return tr.setSelection(after || TextSelection.create(doc, lineEnd(outer)));
}

/** What is copied from inside a toggle, or only from its line, comes without the toggle. */
function copied(slice: Slice, { selection: { $from, $to } }: EditorState): Slice {
  if (slice.openStart !== $from.depth) return slice;
  let { openStart, openEnd } = slice;
  const open = (content: Fragment, depth: number, only: boolean): Fragment => {
    const node = content.firstChild;
    if (!node || depth >= $from.depth) return content;
    const alone = only && content.childCount === 1;
    const inside = open(node.content, depth + 1, alone);
    if (!isToggle(node) || (!$from.index(depth) && !$from.sameParent($to))) return content.replaceChild(0, node.copy(inside));
    openStart--;
    if (alone) openEnd--;
    return inside.append(content.cut(node.nodeSize));
  };
  const content = open(slice.content, 1, true);
  return new Slice(content, openStart, openEnd);
}

const every = (keys: string[], run: () => boolean) => Object.fromEntries(keys.map((key) => [key, run]));

/** A line of text, or a heading, and anything that can be folded away under it. */
export const Toggle = TiptapNode.create({
  name: 'toggle',
  group: 'block',
  content: '(paragraph | heading) block*',
  defining: true,
  addAttributes: () => ({
    folded: {
      default: false,
      parseHTML: (el) => (el instanceof HTMLDetailsElement ? !el.open : el.hasAttribute('data-folded')),
      renderHTML: (a) => (a.folded ? { 'data-folded': '' } : {}),
    },
  }),
  parseHTML: () => [
    { tag: 'div[data-type="toggle"]', contentElement: (el) => (el as HTMLElement).querySelector<HTMLElement>('.toggle-content') ?? (el as HTMLElement) },
    { tag: 'details' },
  ],
  // For cards that are being read, and for copied text.
  renderHTML: ({ node, HTMLAttributes }) => ['div', { ...HTMLAttributes, class: 'toggle', 'data-type': 'toggle' },
    ['button', { type: 'button', class: 'toggle-arrow', ...labels(node.attrs.folded) }],
    ['div', { class: 'toggle-content' }, 0]],

  // For the card that is being written in.
  addNodeView: () => ({ node: first, editor, getPos }) => {
    let node = first;
    const [dom, arrow, contentDOM] = [document.createElement('div'), document.createElement('button'), document.createElement('div')];
    dom.className = 'toggle';
    contentDOM.className = 'toggle-content';
    Object.assign(arrow, { type: 'button', className: 'toggle-arrow', contentEditable: 'false', tabIndex: -1 });
    dom.append(arrow, contentDOM);
    const show = () => {
      dom.toggleAttribute('data-folded', node.attrs.folded);
      const shown = labels(node.attrs.folded);
      for (const [name, value] of Object.entries(shown)) arrow.setAttribute(name, value);
      arrow.title = `${shown['aria-label']} (⌘Enter)`;
    };
    show();
    // The cursor stays where it is.
    arrow.addEventListener('mousedown', (e) => e.preventDefault());
    arrow.addEventListener('click', () => {
      const pos = getPos();
      if (pos !== undefined) flip(editor, { pos, node });
    });
    return {
      dom, contentDOM,
      update: (next) => {
        if (next.type !== node.type) return false;
        node = next;
        show();
        return true;
      },
      stopEvent: (e) => arrow.contains(e.target as Node),
    };
  },

  addInputRules() {
    // Unlike the items of a list, toggles next to each other stay apart.
    return [wrappingInputRule({ find: /^>>\s$/, type: this.type, joinPredicate: () => false })];
  },
  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      Enter: () => enter(editor),
      'Mod-Enter': () => fold(editor),
      'Mod-ArrowLeft': () => staysOnLine(editor, -1),
      'Mod-ArrowRight': () => staysOnLine(editor, 1),
      ...every(['Backspace', 'Mod-Backspace', 'Shift-Backspace', 'Alt-Backspace', 'Ctrl-h'], () => backspace(editor)),
      ...every(['Delete', 'Mod-Delete', 'Alt-Delete', 'Ctrl-d', 'Alt-d'], () => forwardDelete(editor)),
      // The keys for lists, quotes and code.
      ...every(['Mod-Shift-7', 'Mod-Shift-8', 'Mod-Shift-9', 'Mod-Shift-b', 'Mod-Alt-c'], () => { leaveToggle(editor); return false; }),
    };
  },
  addProseMirrorPlugins: () => [new Plugin({
    props: { transformCopied: (slice, view) => copied(slice, view.state) },
    appendTransaction: (transactions, old, state) => keepInView(transactions.some((tr) => tr.docChanged), old, state),
  })],
});
