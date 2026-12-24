import { useLayoutEffect, useRef, useState } from 'react';
import type { TrashItem } from '../shared/types.ts';
import { Icon } from './icons.tsx';
import { deleteForGood, restore, toast, useStore } from './store.ts';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
const nameOf = (item: TrashItem) => item.title || 'Untitled';

/** Deleted cards and boards, which wait here until someone restores them or deletes them for good. */
export function Trash() {
  const trash = useStore((s) => s.trash);
  const loaded = useStore((s) => s.loaded);
  /** What the user is being asked about. Something that gets here in the meantime isn't part of it. */
  const [asking, setAsking] = useState<TrashItem[] | null>(null);
  return (
    <div className="gallery trash-page">
      <header>
        <h1>Trash</h1>
        <span className="count" role="status">{trash.length}</span>
        <button type="button" className="button" disabled={!trash.length} onClick={() => setAsking(trash)}>Empty trash…</button>
      </header>
      <div className="gallery-scroll">
        <ul className="trash">
          {trash.map((item) => (
            <li key={`${item.kind} ${item.id}`}>
              <Icon name={item.kind === 'card' ? 'card' : 'board'} />
              <div className="about">
                <strong>{nameOf(item)}</strong>
                <span className="where">{item.kind === 'card' ? 'Card' : 'Board'}, deleted {when.format(item.deletedAt)}</span>
                <span className="snippet">{item.kind === 'card' ? item.snippet : item.cards ? `With ${count(item.cards, 'card')} on it` : 'With nothing on it'}</span>
              </div>
              <button type="button" className="button" onClick={async () => {
                if (await restore(item.kind, item.id)) toast(`Restored “${nameOf(item)}”.`);
              }}>Restore</button>
              <button type="button" className="button" onClick={() => setAsking([item])}>Delete for good…</button>
            </li>
          ))}
        </ul>
        {loaded && !trash.length && <p className="empty">Deleted cards and boards wait here until you restore them or delete them for good.</p>}
      </div>
      {asking && <Confirm items={asking} onClose={() => setAsking(null)} />}
    </div>
  );
}

function Confirm({ items, onClose }: { items: TrashItem[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => dialog.current?.showModal(), []);
  const [only] = items.length === 1 ? items : [];
  const cards = items.filter((i) => i.kind === 'card').length;
  const boards = items.length - cards;
  const kept = boards && items.some((i) => i.cards) ? `${cards ? 'Other cards' : 'The cards'} on the ${boards === 1 ? 'board' : 'boards'} stay in All cards. ` : '';
  const all = [cards && count(cards, 'card'), boards && count(boards, 'board')].filter(Boolean).join(' and ');
  return (
    <dialog ref={dialog} className="confirm" onClose={onClose} aria-labelledby="confirm-title" aria-describedby="confirm-text"
      onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div className="confirm-body">
        <h2 id="confirm-title">{only ? `Delete “${nameOf(only)}” for good?` : `Delete ${all} for good?`}</h2>
        <p id="confirm-text">{kept}You can’t undo this.</p>
        <footer>
          {/* The first button has the focus, so pressing Enter without reading deletes nothing. */}
          <button type="button" className="button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="button danger" onClick={async () => {
            dialog.current?.close();
            if (await deleteForGood(items)) toast(only ? `Deleted “${nameOf(only)}” for good.` : `Deleted ${all} for good.`);
          }}>Delete for good</button>
        </footer>
      </div>
    </dialog>
  );
}
