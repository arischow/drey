import { generateHTML, Node as TiptapNode, type Editor } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { memo, useLayoutEffect, useState, type ReactNode } from 'react';
import type { DocNode } from '../shared/types.ts';
import { Icon, IconButton, type IconName } from './icons.tsx';
import { stopEditing, toggleTask, updateDoc, useStore } from './store.ts';

/** Every card is a title followed by any blocks, so the first line is always its name. */
const CardDocument = TiptapNode.create({ name: 'doc', topNode: true, content: 'title block*' });
const Title = TiptapNode.create({
  name: 'title',
  content: 'text*',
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
  Placeholder.configure({
    showOnlyCurrent: false,
    placeholder: ({ node, editor }) =>
      node.type.name === 'title' ? 'Title' : editor.state.doc.childCount === 2 && node.type.name === 'paragraph' ? 'Write what you’re learning' : '',
  }),
];

const htmlCache = new WeakMap<DocNode, string>();
function toHtml(doc: DocNode): string {
  let html = htmlCache.get(doc);
  if (html === undefined) {
    html = generateHTML(doc, extensions);
    htmlCache.set(doc, html);
  }
  return html;
}

/** A card's text when it isn't being edited. Plain HTML keeps boards with many cards fast. */
export const CardText = memo(function CardText({ cardId, doc }: { cardId: string; doc: DocNode }) {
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
      }}
      // Tiptap builds this from its own schema, so only known tags and safe links can appear.
      dangerouslySetInnerHTML={{ __html: toHtml(doc) }}
    />
  );
});

export function CardEditor({ cardId, toolbar }: { cardId: string; toolbar: (bar: ReactNode) => ReactNode }) {
  const epoch = useStore((s) => s.epochs[cardId] ?? 0);
  const editor = useEditor({
    extensions,
    content: useStore.getState().cards[cardId]?.doc,
    autofocus: 'end',
    editorProps: {
      attributes: { class: 'card-text editing', 'aria-label': 'Card text' },
      handleKeyDown: (_view, event) => {
        if (event.key !== 'Escape' || event.isComposing) return false;
        stopEditing();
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
  // Tiptap's own autofocus comes a moment later, and keys pressed before it would act as shortcuts.
  useLayoutEffect(() => editor?.view.focus(), [editor]);

  return (
    <>
      {editor && toolbar(<FormatBar editor={editor} />)}
      <EditorContent editor={editor} className="nodrag nopan nokey editor-host" />
    </>
  );
}

function FormatBar({ editor }: { editor: Editor }) {
  const [linking, setLinking] = useState(false);
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      inTitle: editor.isActive('title'),
      bold: editor.isActive('bold'), italic: editor.isActive('italic'), code: editor.isActive('code'), link: editor.isActive('link'),
      h1: editor.isActive('heading', { level: 1 }), h2: editor.isActive('heading', { level: 2 }),
      bulletList: editor.isActive('bulletList'), orderedList: editor.isActive('orderedList'), taskList: editor.isActive('taskList'),
      blockquote: editor.isActive('blockquote'), codeBlock: editor.isActive('codeBlock'),
    }),
  });
  const chain = () => editor.chain().focus();
  const button = (label: string, on: boolean, run: () => void, content: IconName | ReactNode, inTitle = false) => (
    <IconButton label={label} aria-pressed={on} disabled={active.inTitle && !inTitle} onClick={run}>
      {typeof content === 'string' && content.length > 2 ? <Icon name={content as IconName} /> : content}
    </IconButton>
  );

  if (linking) {
    return (
      <form
        className="format-bar nodrag nokey"
        onSubmit={(e) => {
          e.preventDefault();
          const typed = String(new FormData(e.currentTarget).get('url')).trim();
          const url = !typed || /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`;
          setLinking(false);
          if (!url) chain().extendMarkRange('link').unsetLink().run();
          else if (editor.state.selection.empty && !active.link) {
            chain().insertContent({ type: 'text', text: typed, marks: [{ type: 'link', attrs: { href: url } }] }).run();
          } else chain().extendMarkRange('link').setLink({ href: url }).run();
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          // Left alone, the browser would also close the window the card is in.
          e.preventDefault();
          setLinking(false);
          editor.commands.focus();
        }}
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
      {button('Link', active.link, () => setLinking(true), 'link')}
      {button('Inline code', active.code, () => chain().toggleCode().run(), 'code')}
      <span className="divider" />
      {button('Bulleted list', active.bulletList, () => chain().toggleBulletList().run(), 'bullets')}
      {button('Numbered list', active.orderedList, () => chain().toggleOrderedList().run(), 'numbers')}
      {button('To-do list', active.taskList, () => chain().toggleTaskList().run(), 'tasks')}
      {button('Quote', active.blockquote, () => chain().toggleBlockquote().run(), 'quote')}
      {button('Code block', active.codeBlock, () => chain().toggleCodeBlock().run(), <span className="mono">{'{}'}</span>)}
    </div>
  );
}
