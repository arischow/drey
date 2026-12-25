import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { Store } from '../server/store.ts';
import type { DocNode } from '../shared/types.ts';

const folders: string[] = [];
const stores: Store[] = [];
after(() => {
  stores.forEach((s) => s.close());
  folders.forEach((f) => rmSync(f, { recursive: true, force: true }));
});
/** A folder that is there until the tests are done. */
export function newFolder() {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'drey-test-')));
  folders.push(folder);
  return folder;
}
export function newStore(folder = newFolder()) {
  const store = new Store(folder);
  stores.push(store);
  return { store, folder };
}

export const t = (text: string, ...marks: string[]): DocNode => ({ type: 'text', text, marks: marks.map((type) => ({ type })) });
export const p = (...content: (DocNode | string)[]): DocNode => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? t(c) : c)) });
export const doc = (title: string, ...content: DocNode[]): DocNode => ({ type: 'doc', content: [{ type: 'title', content: title ? [t(title)] : [] }, ...content] });
