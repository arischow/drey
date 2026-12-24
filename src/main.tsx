import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/style.css';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Board } from './Board.tsx';
import { Gallery } from './Gallery.tsx';
import { Messages } from './Messages.tsx';
import { CardWindow, Panel } from './Panel.tsx';
import { LinkSearch } from './Picker.tsx';
import { Settings } from './Settings.tsx';
import { Sidebar } from './Sidebar.tsx';
import { start, useStore } from './store.ts';
import { Trash } from './Trash.tsx';
import './style.css';

function App() {
  const board = useStore((s) => s.board);
  const page = useStore((s) => s.page);
  const loaded = useStore((s) => s.loaded);
  const panelCardId = useStore((s) => s.panelCardId);
  const [settings, setSettings] = useState(false);
  const title = { cards: 'All cards', trash: 'Trash', board: board?.name }[page];
  useEffect(() => { document.title = title ? `${title} – drey` : 'drey'; }, [title]);
  return (
    <>
      <div className="app">
        <Sidebar onSettings={() => setSettings(true)} />
        <main>
          {page === 'cards' && <Gallery />}
          {page === 'trash' && <Trash />}
          {page === 'board' && board && <ReactFlowProvider key={board.id}><Board boardId={board.id} /></ReactFlowProvider>}
          {loaded && page === 'board' && !board && <p className="board-hint">Make a board in the list on the left to get started</p>}
          {!(page === 'cards' && panelCardId) && <><Messages /><LinkSearch /></>}
        </main>
        {panelCardId && page === 'board' && <Panel cardId={panelCardId} key={panelCardId} />}
      </div>
      {panelCardId && page === 'cards' && <CardWindow cardId={panelCardId} />}
      {settings && <Settings onClose={() => setSettings(false)} />}
    </>
  );
}

void start();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
