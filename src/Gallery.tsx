import { memo, useEffect, useRef } from 'react';
import type { DocNode } from '../shared/types.ts';
import { typing } from './Board.tsx';
import { dragCard } from './drag.ts';
import { CardText } from './editor.tsx';
import { Icon } from './icons.tsx';
import { createLooseCard, openPanel, search, showMore, useStore } from './store.ts';

/** Every card, on its own terms: no board, no position and no colour. */
export function Gallery() {
  const library = useStore((s) => s.library);
  const query = useStore((s) => s.query);
  const shown = useStore((s) => s.shown);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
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
        <span className="count" role="status">{query ? `${library.length} found` : library.length}</span>
        <SearchBox />
        <button type="button" className="button primary" onClick={createLooseCard} title="New card (N)"><Icon name="plus" /> New card</button>
      </header>
      <div className="gallery-scroll">
        <ul className="tiles">
          {library.slice(0, shown).map((c) => (
            <li key={c.id}><Tile id={c.id} title={c.title} snippet={c.snippet} doc={query ? undefined : c.doc} /></li>
          ))}
        </ul>
        {library.length > shown && <button type="button" className="button more" onClick={showMore}>Show more</button>}
        {!library.length && <p className="empty">{query ? `No cards mention “${query}”.` : 'Cards you write show up here. They don’t need a board.'}</p>}
      </div>
    </div>
  );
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
  const open = useStore((s) => s.panelCardId === id);
  // Follows what is being typed at the side without waiting for it to be saved.
  const current = useStore((s) => s.cards[id]?.doc) ?? doc;
  return (
    <div className="tile" role="button" tabIndex={0} aria-label={title || 'Untitled'} data-open={open || undefined} draggable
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
