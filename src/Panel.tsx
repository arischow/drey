import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { CardEditor, CardText } from './editor.tsx';
import { Icon, IconButton } from './icons.tsx';
import { composing } from './keys.ts';
import { Messages } from './Messages.tsx';
import { LinkSearch } from './Picker.tsx';
import { addToBoard, closePanel, deleteCard, edit, goToCard, openBoard, placeCard, useStore, view } from './store.ts';

/** A card open at the side of a board, which stays in use next to it. */
export function Panel({ cardId }: { cardId: string }) {
  return <aside className="panel panel-side" aria-label="Card"><OpenCard cardId={cardId} onClose={closePanel} /></aside>;
}

/** A card open over the gallery, with more room to write. */
export function CardWindow({ cardId }: { cardId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const pressedOutside = useRef(false);
  useLayoutEffect(() => {
    dialog.current?.showModal();
    setOpen(true);
  }, []);
  // Closing the dialog itself, rather than only removing it, gives the focus back to the card's tile.
  const close = () => dialog.current?.close();
  return (
    <dialog ref={dialog} className="panel panel-window" aria-label="Card" onClose={closePanel}
      // Escape can also mean cancelling what an input method is composing.
      onKeyDown={(e) => { if (e.key === 'Escape' && composing(e.nativeEvent)) e.preventDefault(); }}
      onMouseDown={(e) => {
        pressedOutside.current = e.target === dialog.current;
        // Pressing an empty part of the window leaves the cursor in the text.
        if (!(e.target as HTMLElement).closest('.panel-body, .picker, button, select')) e.preventDefault();
      }}
      // Selecting text and letting go outside the window is also a click out there, but shouldn't close it.
      onClick={(e) => { if (pressedOutside.current && e.target === dialog.current) close(); }}>
      {/* Nothing can take the focus until the dialog is open, so the editor waits for that. */}
      {open && <><OpenCard cardId={cardId} key={cardId} onClose={close} /><Messages /><LinkSearch /></>}
    </dialog>
  );
}

function OpenCard({ cardId, onClose }: { cardId: string; onClose: () => void }) {
  const card = useStore((s) => s.cards[cardId]);
  const editing = useStore((s) => s.editing?.place === 'panel' && s.editing.cardId === cardId);
  const board = useStore((s) => s.board);
  const here = useStore((s) => s.nodes.some((n) => n.type === 'card' && n.data.cardId === cardId));
  const gallery = useStore((s) => s.page === 'cards');
  const boards = useStore((s) => s.boards);
  const [saved, setSaved] = useState<string[]>();
  const [linking, setLinking] = useState<{ id: string; title: string }[]>([]);
  // The list of cards is fetched again after every save, which is also when these answers can change.
  const library = useStore((s) => s.library);
  useEffect(() => {
    let old = false;
    api.boardsWith(cardId).then((found) => { if (!old) setSaved(found.map((b) => b.id)); }, () => undefined);
    api.linksTo(cardId).then((found) => { if (!old) setLinking(found); }, () => undefined);
    return () => { old = true; };
  }, [cardId, library]);
  if (!card) return null;
  // What is on screen is newer than what was saved.
  const isOn = (id: string) => (id === board?.id ? here : !!saved?.includes(id));
  const places = boards.filter((b) => isOn(b.id));
  const free = boards.filter((b) => !isOn(b.id));
  return (
    <>
      <header>
        <IconButton icon="trash" label="Move card to the trash" onClick={() => void deleteCard(cardId)} />
        <IconButton icon="close" label="Close" onClick={onClose} />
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
              <li key={b.id}><button type="button" className="button quiet" onClick={() => void openBoard(b.id, cardId)}><Icon name="board" /> {b.name}</button></li>
            ))}</ul>
          : saved && <p className="hint">Not on any board.</p>}
        <div className="panel-add">
          {!gallery && board && !here && <button type="button" className="button" onClick={() => void placeCard(cardId, view.spot())}><Icon name="plus" /> Add to “{board.name}”</button>}
          {saved && free.some((b) => gallery || b.id !== board?.id) && (
            <select className="button" value="" aria-label="Add to a board" onChange={(e) => void addToBoard(e.target.value, cardId)}>
              <option value="" disabled>{gallery || here ? 'Add to a board…' : 'Another board…'}</option>
              {free.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
        </div>
        {linking.length > 0 && (
          <div className="linked-from">
            <h3>Linked from</h3>
            <ul>{linking.map((c) => (
              <li key={c.id}><button type="button" className="button quiet" onClick={() => goToCard(c.id)}><Icon name="card" /> <span>{c.title || 'Untitled'}</span></button></li>
            ))}</ul>
          </div>
        )}
      </footer>
    </>
  );
}
