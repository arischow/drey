import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import type { DocNode } from '../../shared/types.ts';

export { expect } from '@playwright/test';

/** `pnpm ship` tests the code inside the app it built. Otherwise this is the project itself, and its page has to be built first. */
const code = resolve(process.env.DREY_CODE ?? join(import.meta.dirname, '../..'));

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

/** A real server with its own new data, which has the sample board in it, and the page it serves. */
export class Drey {
  /** What a test expects the page to complain about in its console, such as a server that doesn't answer. */
  expected: RegExp[] = [];
  readonly complaints: string[] = [];
  private process?: ChildProcess;
  readonly page: Page;
  readonly url: string;
  readonly data: string;
  private readonly port: number;

  constructor(page: Page, data: string, port: number) {
    this.page = page;
    this.data = data;
    this.port = port;
    this.url = `http://localhost:${port}`;
    // Browsers say this when something changes size while it's being measured, as a new card does. They just measure it again.
    page.on('pageerror', (error) => { if (!error.message.startsWith('ResizeObserver loop')) this.complaints.push(error.stack || error.message); });
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) this.complaints.push(`${message.text()} ${message.location().url}`);
    });
  }

  /** Starts the server the way the Mac app does. It stops by itself if this program disappears. */
  async start() {
    const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(code, 'mac/server.ts')], {
      cwd: code, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, DREY_DATA: this.data, PORT: String(this.port), DREY_EMPTY: '' },
    });
    this.process = server;
    let said = '';
    await new Promise<void>((ok, no) => {
      server.stderr.on('data', (chunk) => { said += chunk; });
      server.stdout.on('data', () => ok());
      server.on('exit', () => no(new Error(`The server stopped right away.\n${said}`)));
    });
  }

  async stop() {
    const { process: server } = this;
    if (!server || server.exitCode !== null) return;
    server.stdin!.end();
    await once(server, 'exit');
  }

  async api(path: string, method = 'GET', body?: unknown): Promise<any> {
    const answer = await fetch(`${this.url}/api/${path}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
    });
    if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`);
    return answer.json();
  }

  /** Makes a card without using the page. */
  make = (id: string, doc: DocNode) => this.api('cards', 'POST', { id, doc });
  async change(id: string, change: (doc: DocNode) => DocNode) {
    const card = await this.api(`cards/${id}`);
    return this.api(`cards/${id}`, 'PATCH', { rev: card.rev, doc: change(card.doc) });
  }
  /** Adds something to the end of a card without using the page. */
  append = (id: string, ...more: DocNode[]) => this.change(id, (d) => ({ ...d, content: [...d.content!, ...more] }));
  /** Where a card is on the sample board. */
  placement = async (cardId: string) => (await this.api('boards/sample-board')).placements.find((p: { cardId: string }) => p.cardId === cardId);
  titles = async (query: string) => ((await this.api(`cards?q=${encodeURIComponent(query)}&text=0`)) as { title: string }[]).map((c) => c.title).sort();

  /** Opens the page and waits until the board is there and has stopped moving. */
  async open() {
    await this.page.goto(this.url);
    await expect(this.cards).toHaveCount((await this.api('boards/sample-board')).placements.length);
    await this.still();
  }
  async still() {
    await this.page.evaluate(async () => {
      const board = document.querySelector('.react-flow__viewport');
      const now = () => board && getComputedStyle(board).transform;
      for (let same = 0, last = now(); same < 6; same = now() === last ? same + 1 : 0) {
        last = now();
        await new Promise(requestAnimationFrame);
      }
    });
  }

  get cards() { return this.page.locator('.react-flow__node-card'); }
  /** A card on the board, by the start of its title. */
  card = (title: string) => this.cards.filter({ has: this.page.locator('.card-title', { hasText: new RegExp(`^${title}`) }) });
  get selected() { return this.page.locator('.react-flow__node.selected .card-title'); }
  get editor() { return this.page.locator('.ProseMirror'); }
  get links() { return this.editor.locator('.card-link'); }
  get picker() { return this.page.locator('.picker'); }
  get side() { return this.page.locator('.panel-side'); }
  get window() { return this.page.locator('dialog.panel-window'); }
  get toast() { return this.page.locator('.toast'); }
  get linkedFrom() { return this.page.locator('.linked-from li'); }
  tile = (title: string) => this.page.locator('.tile').and(this.page.getByLabel(title, { exact: true }));
  button = (name: string | RegExp, inside: Page | Locator = this.page) => inside.getByRole('button', { name });

  press = (keys: string) => this.page.keyboard.press(keys);
  async type(text: string) {
    await this.page.keyboard.type(text);
  }
  /** Double-clicks a card to write in it, with the cursor at the end of the text. */
  async write(card: Locator) {
    await card.locator('.card-title').dblclick();
    await expect(card.locator('.ProseMirror')).toBeFocused();
    await this.press('Meta+ArrowDown');
  }
  /** Opens the board with only this in the card about the forgetting curve. */
  async show(...content: DocNode[]) {
    await this.change('sample-forgetting', () => doc('Forgetting curve', ...content));
    await this.open();
  }
  /** Does the same, and starts writing at the end of it. */
  async writeIn(...content: DocNode[]) {
    await this.show(...content);
    await this.write(this.card('Forgetting curve'));
  }
  /** What the server has in that card below its title, in the form that `outline` gives it. */
  lines = async () => outline((await this.api('cards/sample-forgetting')).doc.content.slice(1));
  expectLines = (...lines: string[]) => expect.poll(this.lines).toEqual(lines);
  /** Picks the first card that the open search finds. */
  async pick(query: string) {
    await expect(this.picker.getByRole('combobox')).toBeFocused();
    await this.type(query);
    await this.press('Enter');
    await expect(this.picker).toHaveCount(0);
    await expect(this.editor).toBeFocused();
  }
  /** Copies or pastes without the real clipboard, which belongs to whoever is using this computer. Returns what is on this one then. */
  private clipboard(what: 'copy' | 'paste', plain = '', html = '') {
    return this.page.evaluate(async ({ what, plain, html }) => {
      // Browsers tell the page what was just selected a moment later, but still before anyone could press ⌘C or ⌘V.
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const clipboardData = new DataTransfer();
      if (plain) clipboardData.setData('text/plain', plain);
      if (html) clipboardData.setData('text/html', html);
      document.activeElement!.dispatchEvent(new ClipboardEvent(what, { clipboardData, bubbles: true, cancelable: true }));
      return { plain: clipboardData.getData('text/plain'), html: clipboardData.getData('text/html') };
    }, { what, plain, html });
  }
  copy = () => this.clipboard('copy');
  paste = (plain: string, html?: string) => this.clipboard('paste', plain, html);
  /** Presses the mouse on something and moves it, by as much as it moves on the screen. `at` is where on it, from 0 to 1. */
  async drag(what: Locator, by: { x?: number; y?: number }, at = { x: 0.5, y: 0.5 }) {
    const box = (await what.boundingBox())!;
    const [x, y] = [box.x + box.width * at.x, box.y + box.height * at.y];
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + (by.x ?? 0), y + (by.y ?? 0), { steps: 6 });
    await this.page.mouse.up();
  }
  /** Saves what is on the screen in test-results/pictures, light and dark, for someone to look at. Works anywhere in a test. */
  async picture(name: string) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await this.page.emulateMedia({ colorScheme });
      const path = join(import.meta.dirname, '../../test-results/pictures', `${name.replaceAll(' ', '-')}-${colorScheme}.png`);
      await this.page.screenshot({ path, scale: 'css', animations: 'disabled' });
    }
    await this.page.emulateMedia({ colorScheme: null });
  }
  saved = () => expect(this.page.locator('.save-state')).toHaveText('Saved');
  /** Goes to the page with all cards. */
  async openGallery() {
    await this.button('All cards').click();
    await expect(this.page.locator('.tile').first()).toBeVisible();
  }
  /** Goes to the page with what was deleted. */
  async openTrash() {
    await this.button(/^Trash/, this.page.locator('.sidebar')).click();
    await expect(this.page).toHaveTitle('Trash – drey');
  }
  /** What asks whether something should really be deleted for good. */
  get question() { return this.page.locator('dialog.confirm'); }
  /** Something in the trash, by its title. */
  trashed = (title: string) => this.page.locator('.trash li').filter({ has: this.page.locator('strong').getByText(title, { exact: true }) });
}

export const test = base.extend<{ drey: Drey; database: string }>({
  /** A database to start with, instead of the sample board: `test.use({ database: 'a/file.db' })`. */
  database: ['', { option: true }],
  drey: async ({ page, database }, use) => {
    const data = await mkdtemp(join(tmpdir(), 'drey-ui-'));
    if (database) await copyFile(database, join(data, 'drey.db'));
    const drey = new Drey(page, data, await freePort());
    await drey.start();
    try {
      await use(drey);
    } finally {
      // Before the server goes, or the page would complain about that.
      await page.close();
      await drey.stop();
      await rm(data, { recursive: true, force: true });
    }
    expect(drey.complaints.filter((text) => !drey.expected.some((allowed) => allowed.test(text))), 'errors on the page').toEqual([]);
  },
});

const words = (content: (DocNode | string)[]) => content.map((c): DocNode => (typeof c === 'string' ? { type: 'text', text: c } : c));
export const link = (cardId: string, name: string | null = null): DocNode => ({ type: 'cardLink', attrs: { cardId, name } });
export const paragraph = (...content: (DocNode | string)[]): DocNode => ({ type: 'paragraph', content: words(content) });
export const heading = (level: number, text: string): DocNode => ({ type: 'heading', attrs: { level }, content: words([text]) });
export const toggle = (folded: boolean, ...content: DocNode[]): DocNode => ({ type: 'toggle', attrs: { folded }, content });
export const doc = (title: string, ...content: DocNode[]): DocNode => ({ type: 'doc', content: [{ type: 'title', content: words(title ? [title] : []) }, ...content] });

/**
 * What is in a card, with one line for each line of its text, and what is inside of something further to the right.
 * It looks like Markdown. ▸ is a folded toggle, ▾ an open one, and [[…]] a link with its own name, or else the ID of the card.
 */
function outline(nodes: DocNode[], indent = ''): string[] {
  const inside = (mark: string, content: DocNode[]) => outline(content, `${indent}  `).map((line, i) => (i ? line : `${indent}${mark} ${line.trimStart()}`));
  return nodes.flatMap(({ type, attrs, content = [] }) => {
    switch (type) {
      case 'toggle': return inside(attrs!.folded ? '▸' : '▾', content);
      case 'blockquote': return inside('>', content);
      case 'bulletList': return content.flatMap((item) => inside('-', item.content!));
      case 'orderedList': return content.flatMap((item, i) => inside(`${Number(attrs!.start) + i}.`, item.content!));
      case 'taskList': return content.flatMap((item) => inside(item.attrs!.checked ? '[x]' : '[ ]', item.content!));
      case 'horizontalRule': return [`${indent}---`];
    }
    const before = type === 'heading' ? `${'#'.repeat(Number(attrs!.level))} ` : type === 'codeBlock' ? '{} ' : '';
    return [indent + before + content.map(outlineWords).join('')];
  });
}
function outlineWords({ type, attrs, text = '', marks = [] }: DocNode): string {
  if (type === 'cardLink') return `[[${attrs!.name ?? attrs!.cardId}]]`;
  return marks.reduce((all, mark) => {
    if (mark.type === 'link') return `[${all}](${mark.attrs!.href})`;
    const sign = { bold: '**', italic: '*' }[mark.type] ?? '';
    return sign + all + sign;
  }, text);
}

/** Checks that something is on the screen as a whole. */
export async function expectOnScreen(what: Locator) {
  await expect(what).toBeVisible();
  await expect.poll(() => what.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
  }), 'is on the screen as a whole').toBe(true);
}
/** Checks that everything in a row of buttons or words is on the same line, and none of it is cut off. */
export async function expectOneLine(items: Locator) {
  await expect(items.first()).toBeVisible();
  const boxes = await items.evaluateAll((elements) => elements.map((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return (top + bottom) / 2;
  }));
  expect(Math.max(...boxes) - Math.min(...boxes), 'on one line').toBeLessThan(4);
}
