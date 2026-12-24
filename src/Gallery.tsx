import { memo, useEffect, useRef } from 'react';
import type { DocNode } from '../shared/types.ts';
import { typing } from './Board.tsx';
import { dragCard } from './drag.ts';
import { CardText } from './editor.tsx';
import { Icon } from './icons.tsx';
import { composing } from './keys.ts';
import { createLooseCard, deleteEmptyCards, openPanel, search, showMore, showOnlyLoose, useStore } from './store.ts';

/** Every card, on its own terms: no board, no position and no colour. */
export function Gallery() {
  const library = useStore((s) => s.library);
  const query = useStore((s) => s.query);
  const onlyLoose = useStore((s) => s.onlyLoose);
  const shown = useStore((s) => s.shown);
  const loose = library.filter((c) => c.loose);
  const cards = onlyLoose ? loose : library;
  // A card that is open may only be empty because it's new.
  const openCardId = useStore((s) => s.panelCardId);
  const empty = loose.filter((c) => c.empty && c.id !== openCardId).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || composing(e)) return;
      if (typing(e.target) || useStore.getState().editing || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      createLooseCard();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="gallery">
      <header>
        <h1>All cards</h1>
        <span className="count" role="status">{query ? `${cards.length} found` : onlyLoose ? `${cards.length} of ${library.length}` : cards.length}</span>
        <button type="button" className="button only-loose" aria-pressed={onlyLoose} onClick={() => showOnlyLoose(!onlyLoose)}
          title={onlyLoose ? 'Show all cards' : 'Show only cards that still need a board'}>
          <Icon name="filter" /> Not on a board {loose.length > 0 && <span className="waiting">{loose.length}</span>}
        </button>
        <SearchBox />
        <button type="button" className="button primary" onClick={createLooseCard} title="New card (N)"><Icon name="plus" /> New card</button>
      </header>
      <div className="gallery-scroll">
        {empty > 0 && (
          <p className="clean-up">
            {empty === 1 ? '1 empty card isn’t on a board.' : `${empty} empty cards aren’t on a board.`}
            <button type="button" className="button" onClick={() => void deleteEmptyCards()}><Icon name="trash" /> {empty === 1 ? 'Delete it' : 'Delete them'}</button>
          </p>
        )}
        <ul className="tiles">
          {cards.slice(0, shown).map((c) => (
            <li key={c.id}><Tile id={c.id} title={c.title} snippet={c.snippet} doc={query ? undefined : c.doc} /></li>
          ))}
        </ul>
        {cards.length > shown && <button type="button" className="button more" onClick={showMore}>Show more</button>}
        {!cards.length && <p className="empty">{nothing(query, library.length > 0)}</p>}
      </div>
    </div>
  );
}

/** Why there are no cards to show. `onBoards` is whether there would be some without the filter. */
function nothing(query: string, onBoards: boolean) {
  if (onBoards) return query ? `Every card that mentions “${query}” is on a board.` : 'Every card is on a board.';
  return query ? `No cards mention “${query}”.` : 'Cards you write show up here. They don’t need a board.';
}

function SearchBox() {
  const query = useStore((s) => s.query);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      input.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <label className="search">
      <Icon name="search" />
      <input ref={input} type="search" value={query} placeholder="Search cards" aria-label="Search cards" title="⌘K"
        onChange={(e) => search(e.target.value)} />
    </label>
  );
}

/** While searching there is no `doc`, and the tile shows the part of the text that matched. */
const Tile = memo(function Tile({ id, title, snippet, doc }: { id: string; title: string; snippet: string; doc?: DocNode }) {
  // Follows what is being typed in the open card without waiting for it to be saved.
  const current = useStore((s) => s.cards[id]?.doc) ?? doc;
  return (
    <div className="tile" role="button" tabIndex={0} aria-label={title || 'Untitled'} draggable
      onDragStart={(e) => dragCard(e, { id, title })}
      onClick={() => void openPanel(id)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        void openPanel(id);
      }}>
      {/* Links and checkboxes in here are only a picture of the card. */}
      <div className="tile-text" inert>
        {doc && current
          ? <CardText cardId={id} doc={current} />
          : <div className="card-text"><h1 className="card-title">{title}</h1><p>{snippet}</p></div>}
      </div>
    </div>
  );
});
