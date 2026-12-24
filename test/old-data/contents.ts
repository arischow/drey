import type { Store } from '../../server/store.ts';
import type { TrashItem } from '../../shared/types.ts';

/** Everything someone would miss if it was gone. */
export const contents = (store: Store) => ({
  ...store.exportData(),
  trash: store.trash().map(inTrash),
});

/** Leaves out what drey only says about something in the trash, to help recognise it. */
export const inTrash = ({ kind, id, title, deletedAt }: TrashItem) => ({ kind, id, title, deletedAt });

/** What a database is supposed to have in it, in the same form that a file with JSON gives. */
export const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
