import { titleLine } from './doc.ts';
import type { DocNode } from './types.ts';

const MARK_ORDER = ['link', 'bold', 'italic', 'strike', 'underline'] as const;
type MarkName = (typeof MARK_ORDER)[number];
interface ActiveMark { name: MarkName; href: string }

const escapeText = (s: string) =>
  s.replace(/[\\`*_[\]<]/g, '\\$&').replace(/~~+|^~|~$/g, (all) => all.replaceAll('~', '\\~')).replace(/&(?=#?\w+;)/g, '\\&');

/** Escapes characters that would only be special at the start of a line. */
const escapeLineStart = (s: string) =>
  s
    .replace(/^(#{1,6})(?=\s|$)/, '\\$1')
    .replace(/^([-+])(?=\s|$)/, '\\$1')
    .replace(/^(>|-{2,}|=+\s*$)/, '\\$1')
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2');

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad = /^`|`$|^ .* $/.test(text) ? ' ' : '';
  return fence + pad + text + pad + fence;
}

const linkTarget = (href: string) => (/[\s()<>]/.test(href) ? `<${href.replace(/[<>\n]/g, encodeURIComponent)}>` : href);
const open = (m: ActiveMark) => ({ link: '[', bold: '**', italic: '*', strike: '~~', underline: '<u>' })[m.name];
const close = (m: ActiveMark) =>
  ({ link: `](${linkTarget(m.href)})`, bold: '**', italic: '*', strike: '~~', underline: '</u>' })[m.name];

function inline(nodes: DocNode[] = []): string {
  let out = '';
  let space = ''; // whitespace is held back so that markers always touch the text they wrap
  let active: ActiveMark[] = [];

  const switchTo = (next: ActiveMark[]) => {
    let shared = 0;
    while (
      shared < active.length && shared < next.length &&
      active[shared].name === next[shared].name && active[shared].href === next[shared].href
    ) shared++;
    for (const m of active.slice(shared).reverse()) out += close(m);
    out += space;
    space = '';
    // With a ! right in front of it, a link would be an image.
    for (const m of next.slice(shared)) out = (m.name === 'link' ? out.replace(/!$/, '\\!') : out) + open(m);
    active = next;
  };

  for (const node of nodes) {
    if (node.type === 'hardBreak') {
      switchTo([]);
      out = out.replace(/[ \t]+$/, '') + '\\\n';
      continue;
    }
    if (node.type !== 'text' || !node.text) continue;
    const marks = node.marks ?? [];
    const next = MARK_ORDER.flatMap((name) => {
      const mark = marks.find((m) => m.type === name);
      return mark ? [{ name, href: String(mark.attrs?.href ?? '') }] : [];
    });
    const isCode = marks.some((m) => m.type === 'code');
    const [, lead, core, trail] = isCode ? ['', '', node.text, ''] : node.text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    space += lead;
    if (!core) { space += trail; continue; }
    switchTo(next);
    out += isCode ? codeSpan(core) : escapeText(core);
    space = trail;
  }
  switchTo([]);
  return out.replace(/(\\\n|\s)+$/, '');
}

const indent = (text: string, first: string, rest: string) =>
  text.split('\n').map((line, i) => (i === 0 ? first + line : line ? rest + line : line)).join('\n');

function listItem(item: DocNode, marker: string): string {
  let [head, ...tail] = withoutToggles(item.content ?? []);
  const pad = ' '.repeat(marker.length);
  const prefix = item.type === 'taskItem' ? `[${item.attrs?.checked ? 'x' : ' '}] ` : '';
  // An item can't start with an empty line, or what follows it wouldn't belong to the item any more.
  if (!prefix && tail.length && !block(head)) [head, ...tail] = tail;
  let text = prefix + (head ? block(head) : '');
  for (const child of tail) {
    const body = block(child);
    // A list can follow text without an empty line, but only if it starts with 1 and has something in its first item.
    if (body) text += (/^(-|1\.) ./.test(body) ? '\n' : '\n\n') + body;
  }
  return indent(text, marker, pad).trimEnd();
}

function block(node: DocNode): string {
  const children = node.content ?? [];
  switch (node.type) {
    case 'paragraph':
      return inline(children).split('\n').map(escapeLineStart).join('\n');
    case 'heading':
      return `${'#'.repeat(Number(node.attrs?.level ?? 1))} ${inline(children).replace(/\\\n/g, ' ')}`;
    case 'bulletList':
    case 'taskList':
      return children.map((c) => listItem(c, '- ')).join('\n');
    case 'orderedList': {
      const start = Number(node.attrs?.start ?? 1);
      return children.map((c, i) => listItem(c, `${start + i}. `)).join('\n');
    }
    case 'blockquote':
      return blocks(children).split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
    case 'codeBlock': {
      const code = children.map((c) => c.text ?? '').join('');
      const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((r) => r.length));
      const fence = '`'.repeat(longest + 1);
      return `${fence}${String(node.attrs?.language ?? '')}\n${code}\n${fence}`;
    }
    case 'horizontalRule':
      return '---';
    // A toggle the way an assistant gets it, see server/cardText.ts.
    case 'details': {
      const [line, ...inside] = children;
      const tag = line.type === 'heading' ? `h${line.attrs?.level ?? 1}` : '';
      const summary = tag ? `<${tag}>${inline(line.content)}</${tag}>` : inline(line.content);
      return [`<details${node.attrs?.folded ? '' : ' open'}>\n<summary>${summary}</summary>`, blocks(inside), '</details>'].filter(Boolean).join('\n\n');
    }
    default:
      return children.length ? blocks(children) : escapeText(node.text ?? '');
  }
}

const listKind = (n?: DocNode) => (n?.type === 'taskList' ? 'bulletList' : /List$/.test(n?.type ?? '') ? n!.type : '');

/** Markdown has no toggles, but apps that read it can fold headings and lists. So they become a heading with its text, or items of a list. */
function withoutToggles(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  let items: DocNode[] | undefined;
  for (const node of nodes) {
    const content = node.content ?? [];
    if (node.type !== 'toggle' || content[0]?.type === 'heading') {
      out.push(...(node.type === 'toggle' ? withoutToggles(content) : [node]));
      items = undefined;
    } else {
      if (!items) out.push({ type: 'bulletList', content: items = [] });
      items.push({ type: 'listItem', content });
    }
  }
  return out;
}

function blocks(nodes: DocNode[]): string {
  let out = '';
  let previous: DocNode | undefined;
  for (const node of withoutToggles(nodes)) {
    const text = block(node);
    if (!text) continue;
    // Two neighbouring lists of the same kind would otherwise be read back as one.
    if (previous && listKind(previous) && listKind(previous) === listKind(node)) out += '\n\n<!-- -->';
    out += (out ? '\n\n' : '') + text;
    previous = node;
  }
  return out;
}

export function docToMarkdown(doc: DocNode): string {
  const title = inline(titleLine(doc)?.content).trim();
  const body = blocks((doc.content ?? []).filter((n) => n.type !== 'title'));
  return [title && `# ${title}`, body].filter(Boolean).join('\n\n') + '\n';
}
