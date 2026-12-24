import { useRef, useState, type ReactNode } from 'react';
import type { Board } from '../shared/types.ts';
import { CARD_DRAG } from './drag.ts';
import { Icon, IconButton, type IconName } from './icons.tsx';
import { composing } from './keys.ts';
import { addToBoard, createBoard, deleteBoard, openBoard, openPage, renameBoard, useStore } from './store.ts';

export function Sidebar({ onSettings }: { onSettings: () => void }) {
  const boards = useStore((s) => s.boards);
  const saveState = useStore((s) => s.saveState);
  const trash = useStore((s) => s.trash.length);
  const [renaming, setRenaming] = useState<string | null>(null);

  return (
    <nav className="sidebar" aria-label="Pages">
      <header className="brand"><span aria-hidden="true">🐿️</span> Drey</header>

      <PageRow page="cards" icon="cards">All cards</PageRow>

      <section className="board-list">
        <div className="side-heading">
          <h2>Boards</h2>
          <IconButton icon="plus" label="New board" onClick={async () => setRenaming((await createBoard()) ?? null)} />
        </div>
        <ul>
          {boards.map((b) => <BoardRow key={b.id} board={b} renaming={renaming === b.id} setRenaming={setRenaming} />)}
        </ul>
        {!boards.length && <p className="hint">Make a board to start laying out cards.</p>}
      </section>

      <PageRow page="trash" icon="trash">Trash {trash > 0 && <span className="count">{trash}</span>}</PageRow>

      <footer>
        <button type="button" className="button quiet" onClick={onSettings}><Icon name="settings" /> Settings</button>
        <span className="save-state" data-state={saveState} role="status">
          {{ saved: 'Saved', saving: 'Saving…', failing: 'Not saving' }[saveState]}
        </span>
      </footer>
    </nav>
  );
}

function PageRow({ page, icon, children }: { page: 'cards' | 'trash'; icon: IconName; children: ReactNode }) {
  const current = useStore((s) => s.page === page);
  return (
    <div className="row" data-current={current || undefined}>
      <button type="button" className="row-main" aria-current={current ? 'page' : undefined} onClick={() => openPage(page)}><Icon name={icon} /> {children}</button>
    </div>
  );
}

function BoardRow({ board, renaming, setRenaming }: { board: Board; renaming: boolean; setRenaming: (id: string | null) => void }) {
  const current = useStore((s) => s.page === 'board' && s.board?.id === board.id);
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
            if (composing(e.nativeEvent)) return;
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
        <IconButton icon="trash" label={`Move ${board.name} to the trash`} onClick={() => void deleteBoard(board)} />
      </span>
    </li>
  );
}
