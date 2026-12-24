import { generateHTML, Node as TiptapNode, type Editor } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { NodeSelection, Selection } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { linkedIds, mapLinks } from '../shared/doc.ts';
import type { DocNode } from '../shared/types.ts';
import { CardLink, cursorAfter, nameLink, searchForLink, selectedLink, typeBracket } from './cardLink.ts';
import { Icon, IconButton, type IconName } from './icons.tsx';
import { composing } from './keys.ts';
import { Paste } from './paste.ts';
import { findTitle, followLink, isGone, linkLabel, stopEditing, toggleFold, toggleTask, updateDoc, useStore } from './store.ts';
import { leaveToggle, onToggleLine, Toggle, toggleToggle } from './toggle.ts';

/** Every card is a title followed by any blocks, so the first line is always its name. */
const CardDocument = TiptapNode.create({ name: 'doc', topNode: true, content: 'title block*' });
const Title = TiptapNode.create({
  name: 'title',
  content: '(text | cardLink)*',
  marks: '',
  defining: true,
  parseHTML: () => [{ tag: 'h1[data-title]' }],
  renderHTML: () => ['h1', { 'data-title': '', class: 'card-title' }, 0],
});

const extensions = [
  CardDocument,
  Title,
  StarterKit.configure({
    document: false,
    trailingNode: false,
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, defaultProtocol: 'https' },
  }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Toggle,
  Placeholder.configure({
    showOnlyCurrent: false,
    placeholder: ({ node, editor }) =>
      node.type.name === 'title' ? 'Title' : editor.state.doc.childCount === 2 && node.type.name === 'paragraph' ? 'Write what you’re learning' : '',
  }),
];

const readExtensions = [...extensions, CardLink];

/** What all the links in a card show right now. Most cards have none, which makes this quick. */
function linksIn(cardId: string, doc: DocNode): string {
  if (!linkedIds(doc).length) return '';
  const shown: unknown[] = [];
  mapLinks(cardId, doc, findTitle, (link, text) => {
    shown.push(text, isGone(link.attrs!.cardId as string));
    return link;
  });
  return JSON.stringify(shown);
}

const htmlCache = new WeakMap<DocNode, { links: string; html: string }>();
function toHtml(cardId: string, doc: DocNode, links: string): string {
  let cached = htmlCache.get(doc);
  if (cached?.links !== links) {
    // Only for showing the card, every link gets the text it shows as its name.
    const named = links ? mapLinks(cardId, doc, findTitle, (link, text) => ({ ...link, attrs: { ...link.attrs, name: text } })) : doc;
    cached = { links, html: generateHTML(named, readExtensions) };
    htmlCache.set(doc, cached);
  }
  return cached!.html;
}

const linkAt = (target: EventTarget) => (target as HTMLElement).closest<HTMLElement>('.card-link');
const arrowAt = (target: EventTarget) => (target as HTMLElement).closest<HTMLElement>('.toggle-arrow');
function follow(link: HTMLElement) {
  // Otherwise the next Enter would follow the link again instead of acting on the card it led to.
  link.blur();
  followLink(link.dataset.card!);
}

/** A card's text when it isn't being edited. Plain HTML keeps boards with many cards fast. */
export const CardText = memo(function CardText({ cardId, doc }: { cardId: string; doc: DocNode }) {
  const links = useStore(() => linksIn(cardId, doc));
  return (
    <div
      className="card-text"
      onDragStart={(e) => e.preventDefault()}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target instanceof HTMLInputElement && target.type === 'checkbox') {
          e.stopPropagation();
          toggleTask(cardId, [...e.currentTarget.querySelectorAll('input[type=checkbox]')].indexOf(target));
        }
        const arrow = arrowAt(target);
        if (arrow) {
          e.stopPropagation();
          const card = e.currentTarget;
          const arrows = () => [...card.querySelectorAll<HTMLElement>('.toggle-arrow')];
          const index = arrows().indexOf(arrow);
          // This draws the text again. Someone using the keyboard should still be on the same arrow then.
          flushSync(() => toggleFold(cardId, index));
          if (!e.detail) arrows()[index]?.focus();
        }
        const link = linkAt(target);
        if (!link) return;
        e.stopPropagation();
        // A link to a card can sit inside a link to a website.
        e.preventDefault();
        follow(link);
      }}
      onKeyDown={(e) => {
        if (arrowAt(e.target)) e.stopPropagation();
        const link = linkAt(e.target);
        if (!link || e.key !== 'Enter') return;
        e.stopPropagation();
        e.preventDefault();
        follow(link);
      }}
      // Tiptap builds this from its own schema, so only known tags and safe links can appear.
      dangerouslySetInnerHTML={{ __html: toHtml(cardId, doc, links) }}
    />
  );
});

const held = (e: MouseEvent) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;

export function CardEditor({ cardId, toolbar }: { cardId: string; toolbar: (bar: ReactNode) => ReactNode }) {
  const epoch = useStore((s) => s.epochs[cardId] ?? 0);
  const withLinks = useMemo(() => [...extensions, CardLink.configure({ cardId }), Paste], [cardId]);
  const editor = useEditor({
    extensions: withLinks,
    content: useStore.getState().cards[cardId]?.doc,
    editorProps: {
      attributes: { class: 'card-text editing', 'aria-label': 'Card text' },
      handleKeyDown: (_view, event) => {
        if (event.key !== 'Escape' || composing(event)) return false;
        stopEditing();
        return true;
      },
      handleTextInput: (view, from, to, text) => typeBracket(view, cardId, from, to, text),
      handleDOMEvents: {
        click: (_view, event) => {
          const link = event.target instanceof HTMLElement && linkAt(event.target);
          if (!link || held(event)) return false;
          // The board would go on to select the card that this link is in.
          event.stopPropagation();
          event.preventDefault();
          followLink(link.dataset.card!);
          return true;
        },
      },
      // With ⌘ held down, a click only selects the link. Left alone, it would select everything around it.
      handleClickOn: (view, _pos, node, nodePos, event) => {
        if (node.type.name !== 'cardLink' || event.button) return false;
        if (held(event)) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)));
        else cursorAfter(view, view.state.tr, nodePos);
        return true;
      },
    },
    onUpdate: ({ editor }) => updateDoc(cardId, editor.getJSON() as DocNode),
    // Some browser extensions take the Escape key for themselves and only remove the focus.
    // Focus that moves to the toolbar, or to another window, doesn't end editing.
    onBlur: ({ editor }) => setTimeout(() => {
      if (!editor.isDestroyed && document.hasFocus() && document.activeElement === document.body) stopEditing();
    }),
  }, [cardId, epoch]);
  // Tiptap's own autofocus comes a moment later. Keys pressed before it would act as shortcuts, and it would close a search opened before it.
  useLayoutEffect(() => {
    if (!editor) return;
    const { state, view } = editor;
    // In this order, because it can only scroll to a cursor that is already there.
    view.focus();
    view.dispatch(state.tr.setSelection(Selection.atEnd(state.doc)).scrollIntoView());
  }, [editor]);
  // The search belongs to this text, so it can't stay open without it.
  useEffect(() => () => { if (useStore.getState().linking?.cardId === cardId) useStore.setState({ linking: null }); }, [cardId, editor]);

  return (
    <>
      {editor && toolbar(<FormatBar editor={editor} cardId={cardId} />)}
      <EditorContent editor={editor} className="nodrag nopan nokey editor-host" />
    </>
  );
}

function FormatBar({ editor, cardId }: { editor: Editor; cardId: string }) {
  const [form, setForm] = useState<'address' | 'name' | null>(null);
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      inTitle: editor.isActive('title'),
      bold: editor.isActive('bold'), italic: editor.isActive('italic'), code: editor.isActive('code'), link: editor.isActive('link'),
      cardLink: !!selectedLink(editor.state),
      h1: editor.isActive('heading', { level: 1 }), h2: editor.isActive('heading', { level: 2 }),
      bulletList: editor.isActive('bulletList'), orderedList: editor.isActive('orderedList'), taskList: editor.isActive('taskList'),
      blockquote: editor.isActive('blockquote'), codeBlock: editor.isActive('codeBlock'), toggle: onToggleLine(editor.state),
    }),
  });
  const chain = () => editor.chain().focus();
  /** For what can't be the first line of a toggle. */
  const chainOutside = () => { leaveToggle(editor); return chain(); };
  const button = (label: string, on: boolean, run: () => void, content: IconName | ReactNode, inTitle = false) => (
    <IconButton label={label} aria-pressed={on} disabled={active.inTitle && !inTitle} onClick={run}>
      {typeof content === 'string' && content.length > 2 ? <Icon name={content as IconName} /> : content}
    </IconButton>
  );

  const linkToCard = () => {
    const { linking } = useStore.getState();
    if (linking) linking.close(true);
    else if (selectedLink(editor.state)) setForm('name');
    else searchForLink(editor.view, cardId);
  };
  const latest = useRef(linkToCard);
  latest.current = linkToCard;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k' || composing(e) || document.querySelector('.settings[open]')) return;
      // In All cards, this key otherwise goes to the search behind the open card.
      e.stopPropagation();
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const cancelForm = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || composing(e.nativeEvent)) return;
    e.stopPropagation();
    // Left alone, the browser would also close the window the card is in.
    e.preventDefault();
    setForm(null);
    editor.view.focus();
  };

  if (form === 'name') {
    const link = selectedLink(editor.state)?.node.attrs;
    return (
      <form
        className="format-bar nodrag nokey"
        onSubmit={(e) => {
          e.preventDefault();
          setForm(null);
          nameLink(editor.view, String(new FormData(e.currentTarget).get('name')).trim());
          editor.view.focus();
        }}
        onKeyDown={cancelForm}
      >
        <input name="name" autoFocus aria-label="Name of this link" defaultValue={link?.name ?? ''} onFocus={(e) => e.target.select()}
          placeholder={link && linkLabel({ type: 'cardLink', attrs: { cardId: link.cardId } })} />
        <button type="submit" className="button">Save name</button>
      </form>
    );
  }
  if (form === 'address') {
    return (
      <form
        className="format-bar nodrag nokey"
        onSubmit={(e) => {
          e.preventDefault();
          const typed = String(new FormData(e.currentTarget).get('url')).trim();
          const url = !typed || /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`;
          setForm(null);
          if (!url) chain().extendMarkRange('link').unsetLink().run();
          else if (editor.state.selection.empty && !active.link) {
            chain().insertContent({ type: 'text', text: typed, marks: [{ type: 'link', attrs: { href: url } }] }).run();
          } else chain().extendMarkRange('link').setLink({ href: url }).run();
        }}
        onKeyDown={cancelForm}
      >
        <input name="url" autoFocus aria-label="Link address" placeholder="example.com" defaultValue={editor.getAttributes('link').href ?? ''} />
        <button type="submit" className="button">Save link</button>
      </form>
    );
  }
  return (
    // Keeping the mouse press away from the browser leaves the text selection alone.
    <div className="format-bar nodrag" role="toolbar" aria-label="Formatting" onMouseDown={(e) => e.preventDefault()}>
      {button('Large heading', active.h1, () => chain().toggleHeading({ level: 1 }).run(), <b>H1</b>)}
      {button('Small heading', active.h2, () => chain().toggleHeading({ level: 2 }).run(), <b>H2</b>)}
      <span className="divider" />
      {button('Bold', active.bold, () => chain().toggleBold().run(), <b>B</b>)}
      {button('Italic', active.italic, () => chain().toggleItalic().run(), <i>I</i>)}
      <IconButton icon="cardLink" label={active.cardLink ? 'Change what this link says (⌘K)' : 'Link to a card (⌘K)'} aria-pressed={active.cardLink}
        disabled={active.codeBlock} onClick={linkToCard} />
      {button('Link to a website', active.link, () => setForm('address'), 'link')}
      {button('Inline code', active.code, () => chain().toggleCode().run(), 'code')}
      <span className="divider" />
      {button('Bulleted list', active.bulletList, () => chainOutside().toggleBulletList().run(), 'bullets')}
      {button('Numbered list', active.orderedList, () => chainOutside().toggleOrderedList().run(), 'numbers')}
      {button('To-do list', active.taskList, () => chainOutside().toggleTaskList().run(), 'tasks')}
      {button('Toggle', active.toggle, () => { editor.view.focus(); toggleToggle(editor); }, 'toggle')}
      {button('Quote', active.blockquote, () => chainOutside().toggleBlockquote().run(), 'quote')}
      {button('Code block', active.codeBlock, () => chainOutside().toggleCodeBlock().run(), <span className="mono">{'{}'}</span>)}
    </div>
  );
}
