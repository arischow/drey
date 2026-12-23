import { useEffect, useState } from 'react';
import { CARD_WIDTH } from '../shared/layout.ts';
import { api } from './api.ts';
import { CardEditor, CardText } from './editor.tsx';
import { Icon, IconButton } from './icons.tsx';
import { addToBoard, closePanel, deleteCard, edit, openBoard, placeCard, useStore, view } from './store.ts';

export function Panel({ cardId }: { cardId: string }) {
  const card = useStore((s) => s.cards[cardId]);
  const editing = useStore((s) => s.editing?.place === 'panel' && s.editing.cardId === cardId);
  const board = useStore((s) => s.board);
  const here = useStore((s) => s.nodes.some((n) => n.type === 'card' && n.data.cardId === cardId));
  const gallery = useStore((s) => s.gallery);
  const boards = useStore((s) => s.boards);
  const [saved, setSaved] = useState<string[]>();
  // The list of cards is fetched again after every save, which is also when this answer can change.
  const library = useStore((s) => s.library);
  useEffect(() => {
    let old = false;
    api.boardsWith(cardId).then((found) => { if (!old) setSaved(found.map((b) => b.id)); }, () => undefined);
    return () => { old = true; };
  }, [cardId, library]);
  if (!card) return null;
  // What is on screen is newer than what was saved.
  const isOn = (id: string) => (id === board?.id ? here : !!saved?.includes(id));
  const places = boards.filter((b) => isOn(b.id));
  const free = boards.filter((b) => !isOn(b.id));
  const add = () => {
    const at = view.middle();
    void placeCard(cardId, { x: at.x - CARD_WIDTH / 2, y: at.y - 60 });
  };
  return (
    <aside className="panel" aria-label="Card">
      <header>
        <IconButton icon="trash" label="Move card to the trash" onClick={() => void deleteCard(cardId)} />
        <IconButton icon="close" label="Close" onClick={closePanel} />
      </header>
      <div className="panel-body">
        {editing
          ? <CardEditor cardId={cardId} toolbar={(bar) => <div className="panel-tools">{bar}</div>} />
          : <div className="panel-read" onClick={(e) => { if (!(e.target as HTMLElement).closest('a, input')) edit(cardId, 'panel'); }}>
              <CardText cardId={cardId} doc={card.doc} />
            </div>}
      </div>
      <footer>
        <h3>Appears on</h3>
        {places.length
          ? <ul>{places.map((b) => (
              <li key={b.id}><button type="button" className="button quiet" onClick={() => void openBoard(b.id, cardId)}><Icon name="target" /> {b.name}</button></li>
            ))}</ul>
          : saved && <p className="hint">Not on any board.</p>}
        <div className="panel-add">
          {!gallery && board && !here && <button type="button" className="button" onClick={add}><Icon name="plus" /> Add to “{board.name}”</button>}
          {saved && free.some((b) => gallery || b.id !== board?.id) && (
            <select className="button" value="" aria-label="Add to a board" onChange={(e) => void addToBoard(e.target.value, cardId)}>
              <option value="" disabled>{gallery || here ? 'Add to a board…' : 'Another board…'}</option>
              {free.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
        </div>
      </footer>
    </aside>
  );
}
