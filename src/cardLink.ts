import { Node as TiptapNode } from '@tiptap/core';
import type { Node as ProseNode } from '@tiptap/pm/model';
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import type { DocNode } from '../shared/types.ts';
import { isGone, linkLabel, stopEditing, useStore } from './store.ts';

const label = (node: ProseNode, within?: string[]) => linkLabel(node.toJSON() as DocNode, within);

/** Blocks of code can't hold links, so the links in the selected blocks become plain words. */
function linksToText(tr: Transaction) {
  const { $from, $to } = tr.selection;
  const found: { pos: number; node: ProseNode }[] = [];
  tr.doc.nodesBetween($from.start(), $to.end(), (node, pos, parent) => {
    if (node.type.name === 'cardLink' && parent?.type.name !== 'title') found.push({ pos, node });
  });
  for (const { pos, node } of found.reverse()) {
    const text = label(node);
    if (text) tr.replaceWith(pos, pos + 1, tr.doc.type.schema.text(text));
    else tr.delete(pos, pos + 1);
  }
}

/** A link to another card. It keeps the card's ID and, if the user gave it one, a name of its own. */
export const CardLink = TiptapNode.create<{ cardId: string }>({
  name: 'cardLink',
  group: 'inline',
  inline: true,
  atom: true,
  // Its commands have to replace the ones from the starter kit.
  priority: 50,
  addOptions: () => ({ cardId: '' }),
  addAttributes: () => ({
    cardId: { default: '', parseHTML: (el) => el.getAttribute('data-card'), renderHTML: (a) => ({ 'data-card': a.cardId }) },
    name: { default: null, parseHTML: (el) => el.getAttribute('data-name') || null, renderHTML: (a) => (a.name ? { 'data-name': a.name } : {}) },
  }),
  parseHTML: () => [{ tag: 'span[data-card]' }],
  // For cards that are being read, and for copied text.
  renderHTML: ({ node, HTMLAttributes }) => ['span', {
    ...HTMLAttributes, class: 'card-link', role: 'link', tabindex: '0', ...(isGone(node.attrs.cardId) ? { 'data-gone': '' } : {}),
  }, node.attrs.name ?? label(node)],
  renderText: ({ node }) => label(node),

  // For the card that is being written in. The title of the linked card can change at any time.
  addNodeView() {
    const { cardId } = this.options;
    return ({ node: first }) => {
      let node = first;
      const dom = document.createElement('span');
      dom.className = 'card-link';
      const show = () => {
        const text = label(node, dom.closest('.card-title') ? [cardId] : []);
        if (dom.textContent !== text) dom.textContent = text;
        dom.dataset.card = node.attrs.cardId;
        dom.toggleAttribute('data-gone', isGone(node.attrs.cardId));
      };
      show();
      // Once it is in its place, it can tell whether that is the title.
      queueMicrotask(show);
      return {
        dom,
        update: (next) => {
          if (next.type !== node.type) return false;
          node = next;
          show();
          return true;
        },
        destroy: useStore.subscribe(show),
      };
    };
  },

  addCommands: () => ({
    toggleCodeBlock: (attributes) => ({ tr, dispatch, commands }) => {
      if (dispatch) linksToText(tr);
      return commands.toggleNode('codeBlock', 'paragraph', attributes);
    },
  }),
});

/** The link that is selected as a whole, which is what the arrow keys do. */
export const selectedLink = ({ selection }: EditorState) =>
  (selection instanceof NodeSelection && selection.node.type.name === 'cardLink' ? selection : undefined);

/** Puts the cursor after a link. While the link itself is selected, the next key replaces it. */
export const cursorAfter = (view: EditorView, tr: Transaction, link: number) => view.dispatch(tr.setSelection(TextSelection.create(tr.doc, link + 1)));

/** Gives a link a name of its own. Without one, it shows the title of the card. */
export function nameLink(view: EditorView, name: string) {
  const link = selectedLink(view.state);
  if (!link) return;
  const { tr } = view.state;
  tr.setNodeMarkup(link.from, undefined, { ...link.node.attrs, name: name || null });
  cursorAfter(view, tr, link.from);
}

/** Opens the search for a card to link to. The link replaces `typed`, or else the selected words, which then become its name. */
export function searchForLink(view: EditorView, cardId: string, typed?: { from: number; to: number }) {
  const { state } = view;
  let { from, to } = typed ?? state.selection;
  let words = '';
  if (!typed) {
    const { $from, $to } = state.selection;
    const picked = $from.sameParent($to) && $from.parent.inlineContent
      ? state.doc.textBetween(from, to, '', (n) => (n.type.name === 'cardLink' ? label(n) : ' ')) : '';
    words = picked.trim();
    if (words) {
      from += picked.length - picked.trimStart().length;
      to -= picked.length - picked.trimEnd().length;
    } else {
      // Nothing that can become a name: the link goes after whatever is selected.
      from = to = $to.parent.inlineContent ? to : Selection.findFrom($to, -1, true)?.to ?? 1;
    }
  }
  const $from = state.doc.resolve(from);
  if ($from.parent.type.spec.code) return;

  const close = (goBack: boolean) => {
    if (goBack) view.focus();
    useStore.setState({ linking: null });
    // Just like leaving the text itself for an empty part of the page.
    if (!goBack && document.activeElement === document.body) stopEditing();
  };
  const { left, top, bottom } = view.coordsAtPos(from);
  useStore.setState({
    linking: {
      cardId, words, at: { left, top, bottom }, close,
      pick: (linkedId) => {
        const { tr, schema, storedMarks } = view.state;
        const marks = (from < to ? $from.nodeAfter?.marks ?? [] : storedMarks ?? $from.marks())
          .filter((m) => m.type.name !== 'link' && m.type.name !== 'code');
        tr.replaceWith(from, to, schema.nodes.cardLink.create({ cardId: linkedId, name: words || null }, null, $from.parent.type.allowedMarks(marks)));
        cursorAfter(view, tr.scrollIntoView(), from);
        close(true);
      },
    },
  });
}

/** Typing [[ opens the search. The brackets stay in the text if no card is picked. */
export function typeBracket(view: EditorView, cardId: string, from: number, to: number, text: string): boolean {
  if (text !== '[' || from !== to) return false;
  const { state } = view;
  const $at = state.doc.resolve(from);
  const before = $at.parent.textBetween(Math.max(0, $at.parentOffset - 2), $at.parentOffset, '', ' ');
  if (!before.endsWith('[') || before === '[[' || $at.parent.type.spec.code) return false;
  if ((state.storedMarks ?? $at.marks()).some((m) => m.type.name === 'code')) return false;
  view.dispatch(state.tr.insertText('[', from));
  searchForLink(view, cardId, { from: from - 1, to: from + 1 });
  return true;
}
