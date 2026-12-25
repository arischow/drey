// A card the way an assistant reads and writes it: a title, and Markdown for the text below it. A link to another card is
// [Title](card:ID), and a toggle is <details>, or <details open> when it's unfolded, with its line in <summary>.
import { Marked, Tokenizer, type Token, type Tokens } from 'marked';
import { linkText, mapLinks, titleLine, type FindTitle } from '../shared/doc.ts';
import { docToMarkdown } from '../shared/markdown.ts';
import type { DocNode } from '../shared/types.ts';

type Marks = NonNullable<DocNode['marks']>;

const node = (type: string, content: DocNode[], attrs?: DocNode['attrs']): DocNode => ({ type, ...(attrs && { attrs }), ...(content.length && { content }) });
/** What a link shows when it has no name of its own. */
const shown = (cardId: string, find: FindTitle) => linkText({ type: 'cardLink', attrs: { cardId } }, find);
const cardLink = (cardId: string, name: string, find: FindTitle) => node('cardLink', [], { cardId, name: name && name !== shown(cardId, find) ? name : null });

/* ---------- Reading ---------- */

export const linkTo = (cardId: string, title: string) => `[${(title || 'Untitled').replace(/[[\]\\]/g, '\\$&')}](card:${cardId})`;

export function titleToText(doc: DocNode, find: FindTitle): string {
  return (titleLine(doc)?.content ?? [])
    .map((n) => (n.type === 'cardLink' ? linkTo(String(n.attrs?.cardId), linkText(n, find)) : n.text ?? '')).join('').trim();
}

export function blocksToText(blocks: DocNode[], find: FindTitle): string {
  const linked = mapLinks('', node('doc', blocks), find, ({ attrs, marks = [] }, text) =>
    ({ type: 'text', text: text || 'Untitled', marks: [...marks.filter((m) => m.type !== 'link'), { type: 'link', attrs: { href: `card:${attrs?.cardId}` } }] }));
  const toDetails = (n: DocNode): DocNode => ({ ...n, ...(n.type === 'toggle' && { type: 'details' }), ...(n.content && { content: n.content.map(toDetails) }) });
  return docToMarkdown(toDetails(linked)).trimEnd();
}

/* ---------- Writing ---------- */

/** Titles are plain text, so only links to cards mean something in them. */
export function textToTitle(text: string, find: FindTitle): DocNode {
  const content: DocNode[] = [];
  const add = (words: string) => { if (words) content.push({ type: 'text', text: words }); };
  const line = text.replace(/\s+/g, ' ').trim();
  let end = 0;
  for (const link of line.matchAll(/\[((?:\\.|[^\\\]])*)\]\(card:([\w-]+)\)/g)) {
    add(line.slice(end, link.index));
    content.push(cardLink(link[2], link[1].replace(/\\(.)/g, '$1'), find));
    end = link.index + link[0].length;
  }
  add(line.slice(end));
  return node('title', content);
}

interface Details extends Tokens.Generic { type: 'details'; open: boolean; level: number; line: Token[]; tokens: Token[] }

/** Finds where the <details> at the start of this ends. Tags in code, or with a backslash in front, are only text. */
function closing(src: string): number {
  let depth = 0;
  for (const { 0: found, index } of src.matchAll(/^ *(`{3,}(?![^\n]*`)|~{3,})[^\n]*\n[^]*?(?:^ *\1|(?![^]))|(?<!`)(`+)(?!`)[^]*?(?<!`)\2(?!`)|\\.|<details\b[^>]*>|<\/details>/gim)) {
    if (/^<d/i.test(found)) depth++;
    else if (/^<\//.test(found) && !--depth) return index;
  }
  return -1;
}

/** Markdown wants a space or a sign next to **“marks”**, but Chinese has none there. Where that's the only thing missing, this still reads them. */
function marked(lexer: Tokenizer['lexer'], src: string, masked: string, sign: RegExp, types: Record<string, 'strong' | 'em' | 'del'>) {
  const [raw, mark] = masked.slice(-src.length).match(sign) ?? [];
  if (!raw) return;
  const width = Math.min(mark.length, 2);
  const text = src.slice(width, raw.length - width);
  return { type: types[mark], raw: src.slice(0, raw.length), text, tokens: lexer.inlineTokens(text) };
}

const { emStrong, del, url } = Tokenizer.prototype;
const markdown = new Marked({
  tokenizer: {
    emStrong(src, masked, before) {
      return emStrong.call(this, src, masked, before)
        ?? marked(this.lexer, src, masked, /^(\*{1,3})(?![\s*])[^]*?(?<![\s*])\1(?!\*)/, { '***': 'strong', '**': 'strong', '*': 'em' }) as Tokens.Strong | undefined;
    },
    del(src, masked, before) {
      // One ~ is only a sign, such as for “about”.
      if (!src.startsWith('~~')) return;
      return del.call(this, src, masked, before) ?? marked(this.lexer, src, masked, /^(~~)(?![\s~])[^]*?(?<![\s~])\1(?!~)/, { '~~': 'del' }) as Tokens.Del | undefined;
    },
    url(src) {
      // A backslash at the end belongs to the sign after the address.
      const link = url.call(this, src);
      const raw = link?.raw.replace(/\\+$/, '');
      return raw === link?.raw ? link : url.call(this, raw!);
    },
  },
  extensions: [{
    name: 'details', level: 'block', childTokens: ['line', 'tokens'],
    start: (src) => src.match(/\n {0,3}<details\b/i)?.index,
    tokenizer(src): Details | undefined {
      const start = src.match(/^ {0,3}<details\b([^>]*)>\s*(?:<summary>([^]*?)<\/summary>)?/i);
      const end = start ? closing(src) : -1;
      if (!start || end < 0) return;
      const [, level, heading] = start[2]?.match(/^\s*<h([1-6])>([^]*)<\/h\1>\s*$/i) ?? [];
      return {
        type: 'details', raw: src.slice(0, end + '</details>'.length), open: /\bopen\b/i.test(start[1]), level: Number(level ?? 0),
        line: this.lexer.inlineTokens((heading ?? start[2] ?? '').trim()), tokens: this.lexer.blockTokens(src.slice(start[0].length, end).replace(/^\n+/, ''), []),
      };
    },
  }],
});

const plain = (text: string) => text.replace(/\\([!-/:-@[-`{-~])/g, '$1');
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decoded = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return name ? NAMED[name] ?? all : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

/** Makes the blocks of a card out of Markdown. What drey has no place for stays readable: a table becomes a block of code, and an image a link. */
export function textToBlocks(text: string, find: FindTitle): DocNode[] {
  const inline = (tokens: Token[] = [], outer: Marks = []): DocNode[] => {
    const out: DocNode[] = [];
    let marks = outer;
    const add = (words: string, own = marks) => {
      const last = out.at(-1);
      if (!words) return;
      if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(own)) last.text += words;
      else out.push({ type: 'text', text: words, ...(own.length && { marks: own }) });
    };
    const inside = (token: Token, ...more: Marks) => {
      const all = [...marks.filter((m) => !more.some((n) => n.type === m.type)), ...more];
      for (const n of inline((token as Tokens.Generic).tokens, all)) {
        if (n.type === 'text') add(n.text!, n.marks);
        else out.push(n);
      }
    };
    for (const token of tokens as Tokens.Generic[]) {
      switch (token.type) {
        case 'strong': inside(token, { type: 'bold' }); break;
        case 'em': inside(token, { type: 'italic' }); break;
        case 'del': inside(token, { type: 'strike' }); break;
        case 'link': {
          const cardId = token.href.match(/^card:([\w-]+)$/)?.[1];
          const label = inline(token.tokens, marks);
          // An address that's only written out can have backslashes in it, which were there to keep it from becoming something else.
          if (token.autolink) add(plain(token.text), [...marks, { type: 'link', attrs: { href: plain(token.href) } }]);
          else if (!cardId) inside(token, { type: 'link', attrs: { href: token.href } });
          else out.push({ ...cardLink(cardId, label.map((n) => n.text ?? ' ').join('').trim(), find), ...(label[0]?.marks && { marks: label[0].marks }) });
          break;
        }
        case 'image': add(decoded(token.text) || token.href, [...marks.filter((m) => m.type !== 'link'), { type: 'link', attrs: { href: token.href } }]); break;
        // In drey, code can't be anything else at the same time. Losing the address of a link would be worse.
        case 'codespan': add(token.text, marks.some((m) => m.type === 'link') ? marks : [{ type: 'code' }]); break;
        case 'br': out.push({ type: 'hardBreak' }); break;
        case 'checkbox': break;
        case 'escape': add(token.text); break;
        case 'html':
          if (/^<br\s*\/?>$/i.test(token.text)) out.push({ type: 'hardBreak' });
          else if (/^<u>$/i.test(token.text)) marks = [...marks, { type: 'underline' }];
          else if (/^<\/u>$/i.test(token.text)) marks = marks.filter((m) => m.type !== 'underline');
          else if (!token.text.startsWith('<!--')) add(token.text);
          break;
        case 'text':
          if (token.tokens) inside(token);
          else add(decoded(token.text.replace(/ *\n */g, ' ')));
          break;
        default: add(token.raw);
      }
    }
    return out;
  };

  const paragraph = (tokens?: Token[]) => node('paragraph', inline(tokens));
  /** Items of lists always start with some text, even if there is none. */
  const item = (type: string, content: DocNode[], attrs?: DocNode['attrs']) => node(type, content[0]?.type === 'paragraph' ? content : [paragraph(), ...content], attrs);
  const list = ({ items, ordered, start }: Tokens.List): DocNode[] => {
    const lists: DocNode[] = [];
    for (const { tokens, task, checked } of items) {
      // Something to do that has no words yet isn't seen as one.
      const empty = task ? undefined : tokens[0]?.raw.match(/^\[([ x])\]\s*$/i)?.[1];
      const isTask = task || empty !== undefined;
      const type = isTask ? 'taskList' : ordered ? 'orderedList' : 'bulletList';
      const content = blocks(empty === undefined ? tokens : tokens.slice(1));
      if (lists.at(-1)?.type !== type) lists.push(node(type, [], type === 'orderedList' ? { start: Number(start || 1) + items.findIndex((i) => i.tokens === tokens) } : undefined));
      const { content: before = [] } = lists.at(-1)!;
      lists.at(-1)!.content = [...before, item(isTask ? 'taskItem' : 'listItem', content, isTask ? { checked: task ? !!checked : empty !== ' ' } : undefined)];
    }
    return lists;
  };
  const code = (words: string, language?: string) => node('codeBlock', words ? [{ type: 'text', text: words }] : [], { language: language || null });
  const blocks = (tokens: Token[]): DocNode[] => (tokens as Tokens.Generic[]).flatMap((token): DocNode[] => {
    switch (token.type) {
      case 'space': case 'def': case 'checkbox': return [];
      case 'heading': return [node('heading', inline(token.tokens), { level: Math.min(token.depth, 3) })];
      case 'paragraph': case 'text': return [paragraph(token.tokens ?? [token])];
      case 'list': return list(token as Tokens.List);
      case 'blockquote': {
        const inside = blocks(token.tokens!);
        return [node('blockquote', inside.length ? inside : [paragraph()])];
      }
      // It gets one more line than it has if the last one is empty.
      case 'code': return [code(token.text.replace(/\n$/, ''), token.lang?.split(/\s/)[0])];
      case 'table': return [code(token.raw.trim())];
      case 'hr': return [{ type: 'horizontalRule' }];
      case 'details': {
        const { open, level, line, tokens: inside } = token as Details;
        return [node('toggle', [level ? node('heading', inline(line), { level: Math.min(level, 3) }) : paragraph(line), ...blocks(inside)], { folded: !open })];
      }
      default: {
        const words = token.raw.replace(/<!--[^]*?-->/g, '').trim();
        return words ? [node('paragraph', [{ type: 'text', text: words.replace(/\s*\n\s*/g, ' ') }])] : [];
      }
    }
  });
  return blocks(markdown.lexer(text));
}

/** Uses the saved form of every block that still says the same, because Markdown leaves some things out, such as empty lines. */
export function keepSame(before: DocNode[], after: DocNode[], find: FindTitle): DocNode[] {
  const said = new Map([...before, ...after].map((block) => [block, blocksToText([block], find)]));
  const out: DocNode[] = [];
  let next = 0;
  let changed: DocNode[] = [];
  /** Goes on to a block that stayed. What changed takes the places of what was there before it, and empty lines stay in between. */
  const goTo = (index: number) => {
    for (const old of before.slice(next, index)) {
      if (!said.get(old)) out.push(old);
      else if (changed.length) out.push(changed.shift()!);
    }
    out.push(...changed);
    changed = [];
    next = index + 1;
  };
  for (const block of after) {
    const same = before.findIndex((old, i) => i >= next && said.get(old) === said.get(block));
    if (same < 0) changed.push(block);
    else {
      goTo(same);
      out.push(before[same]);
    }
  }
  goTo(before.length);
  return out;
}
