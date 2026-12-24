import type { Store } from '../../server/store.ts';

/** Everything someone would miss if it was gone. */
export const contents = (store: Store) => ({
  ...store.exportData(),
  trash: store.trash(),
});

/** What a database is supposed to have in it, in the same form that a file with JSON gives. */
export const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
