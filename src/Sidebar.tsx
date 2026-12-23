import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { Board, CardSummary } from '../shared/types.ts';
import { CARD_DRAG } from './Board.tsx';
import { Icon, IconButton } from './icons.tsx';
import { addToBoard, createBoard, deleteBoard, openBoard, openGallery, openPanel, renameBoard, search, useStore } from './store.ts';

const LIMIT = 300;

/** Lets a card be dragged onto the board or onto a board's name. */
export function dragCard(e: DragEvent, card: { id: string; title: string }) {
  e.dataTransfer.setData(CARD_DRAG, card.id);
  e.dataTransfer.effectAllowed = 'copy';
  // A small label under the pointer keeps the place you are aiming for in view.
  const chip = document.createElement('div');
  chip.className = 'drag-chip';
  chip.textContent = card.title || 'Untitled';
  document.body.append(chip);
  e.dataTransfer.setDragImage(chip, 12, 16);
  setTimeout(() => chip.remove());
}

export function SearchBox() {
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

export function Sidebar({ onSettings }: { onSettings: () => void }) {
  const boards = useStore((s) => s.boards);
  const library = useStore((s) => s.library);
  const query = useStore((s) => s.query);
  const saveState = useStore((s) => s.saveState);
  const nodes = useStore((s) => s.nodes);
  const gallery = useStore((s) => s.gallery);
  const [renaming, setRenaming] = useState<string | null>(null);
  const here = useMemo(() => new Set(nodes.flatMap((n) => (n.type === 'card' ? [n.data.cardId] : []))), [nodes]);

  return (
    <nav className="sidebar" aria-label="Boards and cards">
      <header className="brand"><span aria-hidden="true">🐿️</span> Squirrel</header>

      <div className="row" data-current={gallery || undefined}>
        <button type="button" className="row-main" aria-current={gallery ? 'page' : undefined} onClick={openGallery}><Icon name="cards" /> All cards</button>
      </div>

      <section className={gallery ? 'fill' : undefined}>
        <div className="side-heading">
          <h2>Boards</h2>
          <IconButton icon="plus" label="New board" onClick={async () => setRenaming((await createBoard()) ?? null)} />
        </div>
        <ul className="boards">
          {boards.map((b) => <BoardRow key={b.id} board={b} renaming={renaming === b.id} setRenaming={setRenaming} />)}
        </ul>
        {!boards.length && <p className="hint">Make a board to start laying out cards.</p>}
      </section>

      {!gallery && <section className="library">
        <div className="side-heading"><h2>Cards</h2></div>
        <SearchBox />
        <ul className="cards">
          {library.slice(0, LIMIT).map((c) => <CardRow key={c.id} card={c} here={here.has(c.id)} />)}
        </ul>
        {library.length > LIMIT && <p className="hint">Showing {LIMIT} of {library.length}. Search to find the rest.</p>}
        {!library.length && <p className="hint">{query ? `No cards mention “${query}”.` : 'Every card you write shows up here.'}</p>}
      </section>}

      <footer>
        <button type="button" className="button quiet" onClick={onSettings}><Icon name="settings" /> Settings</button>
        <span className="save-state" data-state={saveState} role="status">
          {{ saved: 'Saved', saving: 'Saving…', failing: 'Not saving' }[saveState]}
        </span>
      </footer>
    </nav>
  );
}

function BoardRow({ board, renaming, setRenaming }: { board: Board; renaming: boolean; setRenaming: (id: string | null) => void }) {
  const current = useStore((s) => !s.gallery && s.board?.id === board.id);
  const [over, setOver] = useState(false);
  const cancelled = useRef(false);
  if (renaming) {
    return (
      <li>
        <input className="rename" defaultValue={board.name} autoFocus aria-label="Board name" maxLength={200}
          onFocus={(e) => { cancelled.current = false; e.target.select(); }}
          onBlur={(e) => {
            setRenaming(null);
            if (!cancelled.current && e.target.value.trim() !== board.name) void renameBoard(board.id, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape') cancelled.current = true;
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }} />
      </li>
    );
  }
  return (
    <li className="row" data-current={current || undefined} data-over={over || undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(CARD_DRAG)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => {
        setOver(false);
        const cardId = e.dataTransfer.getData(CARD_DRAG);
        if (!cardId) return;
        e.preventDefault();
        void addToBoard(board.id, cardId);
      }}>
      <button type="button" className="row-main" aria-current={current ? 'page' : undefined} onClick={() => void openBoard(board.id)}
        onDoubleClick={() => setRenaming(board.id)}>{board.name}</button>
      <span className="row-actions">
        <IconButton icon="pencil" label={`Rename ${board.name}`} onClick={() => setRenaming(board.id)} />
        <IconButton icon="trash" label={`Delete ${board.name}`} onClick={() => void deleteBoard(board)} />
      </span>
    </li>
  );
}

function CardRow({ card, here }: { card: CardSummary; here: boolean }) {
  return (
    <li>
      <button type="button" className="card-row" draggable onDragStart={(e) => dragCard(e, card)}
        onClick={() => void openPanel(card.id)}>
        <strong>{card.title || 'Untitled'}</strong>
        {card.snippet && <span className="snippet">{card.snippet}</span>}
        {here && <span className="where">On this board</span>}
      </button>
    </li>
  );
}
