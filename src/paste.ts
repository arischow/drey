import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';

const make = (tag: string, ...content: (Node | string)[]) => {
  const element = document.createElement(tag);
  element.append(...content);
  return element;
};
const isEmpty = (element: Element) => !element.textContent.trim();

/**
 * Word doesn't copy lists as lists, but as paragraphs that start with a bullet or a number.
 * A note in their style says how deep they are in the list, and another one marks the bullet.
 */
function readWordLists(root: Element) {
  /** The lists that the last line was in, from the outside in. */
  let lists: { element: HTMLElement; level: number; next: number }[] = [];
  for (const line of root.querySelectorAll('[style*="mso-list"]')) {
    const level = Number(/mso-list:\s*l\d+\s+level(\d+)/i.exec(line.getAttribute('style')!)?.[1]);
    if (!level) continue;
    const marker = [...line.querySelectorAll('[style]')].find((e) => /mso-list:\s*ignore/i.test(e.getAttribute('style')!));
    const sign = marker?.textContent.trim() ?? '';
    marker?.remove();
    // Bullets are a single character, which can be a letter in a font that shows it as something else.
    const numbered = [...sign].length > 1 || /\p{N}/u.test(sign);
    if (line.tagName !== 'P') {
      // Headings can have numbers too.
      if (numbered) line.prepend(`${sign} `);
      continue;
    }

    if (line.previousElementSibling !== lists[0]?.element) lists = [];
    while (lists.length && lists.at(-1)!.level > level) lists.pop();
    const tag = numbered ? 'OL' : 'UL';
    const number = Number(/(\d+)\D*$/.exec(sign)?.[1] ?? NaN);
    const last = lists.at(-1);
    if (last?.level === level && (last.element.tagName !== tag || (number >= 0 && number !== last.next))) lists.pop();
    if (lists.at(-1)?.level !== level) {
      const element = make(tag);
      if (number >= 0) element.setAttribute('start', String(number));
      if (lists.length) lists.at(-1)!.element.lastElementChild!.append(element);
      else line.before(element);
      lists.push({ element, level, next: number >= 0 ? number : 1 });
    }
    const list = lists.at(-1)!;
    list.element.append(make('li', line));
    list.next++;
  }
}

/** The checkbox that a line of a list starts with. */
function checkbox(line: Element): HTMLInputElement | undefined {
  const box = line.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!box || box.closest('li') !== line) return;
  const before = new Range();
  before.setStart(line, 0);
  before.setEndBefore(box);
  return before.toString().trim() ? undefined : box;
}

/** GitHub and others have to-do lists that are normal lists with checkboxes in them, and some of the lines can be without one. */
function readTaskLists(root: Element) {
  for (const list of root.querySelectorAll('ul, ol')) {
    const lines = [...list.children].map((line) => ({ line, box: checkbox(line) }));
    if (!lines.some(({ box }) => box)) continue;
    let part: HTMLElement | undefined;
    for (const { line, box } of lines) {
      if (!part || !!part.dataset.type !== !!box) {
        part = make(box ? 'ul' : list.tagName);
        if (box) part.dataset.type = 'taskList';
        list.before(part);
      }
      part.append(line);
      if (!box) continue;
      line.setAttribute('data-type', 'taskItem');
      line.setAttribute('data-checked', String(box.checked));
      box.remove();
      line.append(make('div', ...line.childNodes));
    }
    list.remove();
  }
}

/** The first line of a toggle on a website is only a line here if it's a paragraph or a heading. */
function readToggles(root: Element) {
  for (const line of root.querySelectorAll('details > summary')) {
    const heading = line.querySelector('h1, h2, h3, h4, h5, h6');
    const only = heading?.textContent.trim() === line.textContent.trim();
    if (!only) for (const inner of line.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6')) inner.replaceWith(...inner.childNodes);
    line.parentElement!.prepend(heading && only ? heading : make('p', ...line.childNodes));
    line.remove();
  }
}

/** Whether a cell has more in it than fits into one line, as in the tables that websites use to arrange a page. */
const isLong = (cell: Element) => !!cell.querySelector('ul, ol, dl, pre, blockquote, h1, h2, h3, h4, h5, h6, hr, section, article, figure')
  || [...cell.querySelectorAll('p, div')].filter((e) => !isEmpty(e) && !e.querySelector('p, div')).length > 1;

/** What is in a cell. Spreadsheets make a whole cell bold or italic, some with a class that their style sheet has rules for. */
function words(cell: Element) {
  const element = make(cell.tagName === 'TH' ? 'strong' : 'span', ...cell.childNodes);
  for (const name of ['style', 'class']) element.setAttribute(name, cell.getAttribute(name) ?? '');
  return element;
}

/** Cards have no tables, so every row becomes a line with something between the cells. */
function readTables(root: Element) {
  // From the inside out, because a table can have other tables in it.
  for (const table of [...root.querySelectorAll('table')].reverse()) {
    const lines = make('div');
    if (table.caption) lines.append(make('p', ...table.caption.childNodes));
    for (const row of table.rows) {
      const cells = [...row.cells];
      while (cells.length && isEmpty(cells.at(-1)!)) cells.pop();
      if (cells.some(isLong)) {
        lines.append(...cells.map((cell) => make('div', ...cell.childNodes)));
      } else if (cells.length) {
        const line = make('p', ...cells.flatMap((cell, i) => [i ? ' | ' : '', words(cell)]));
        for (const part of line.querySelectorAll('p, div, br')) part.replaceWith(' ', ...part.childNodes, ' ');
        lines.append(line);
      }
    }
    table.replaceWith(lines);
  }
}

/** Makes sense of what other apps put on the clipboard, before the editor drops everything it doesn't know. */
function tidy(html: string): string {
  // What was copied from a card is already the way it should be.
  if (html.includes('data-pm-slice')) return html;
  const { body, head } = new DOMParser().parseFromString(html, 'text/html');
  body.querySelectorAll('script').forEach((e) => e.remove());
  // The editor applies these, but they aren't part of the text.
  body.prepend(...head.querySelectorAll('style'), ...body.querySelectorAll('style'));
  readWordLists(body);
  readTaskLists(body);
  readToggles(body);
  readTables(body);
  return body.innerHTML;
}

export const Paste = Extension.create({
  name: 'tidyPaste',
  addProseMirrorPlugins: () => [new Plugin({ props: { transformPastedHTML: tidy } })],
});
