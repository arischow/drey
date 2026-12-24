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
import './style.css';

function App() {
  const board = useStore((s) => s.board);
  const gallery = useStore((s) => s.gallery);
  const loaded = useStore((s) => s.loaded);
  const panelCardId = useStore((s) => s.panelCardId);
  const [settings, setSettings] = useState(false);
  const page = gallery ? 'All cards' : board?.name;
  useEffect(() => { document.title = page ? `${page} – drey` : 'drey'; }, [page]);
  return (
    <>
      <div className="app">
        <Sidebar onSettings={() => setSettings(true)} />
        <main>
          {gallery && <Gallery />}
          {!gallery && board && <ReactFlowProvider key={board.id}><Board boardId={board.id} /></ReactFlowProvider>}
          {loaded && !gallery && !board && <p className="board-hint">Make a board in the list on the left to get started</p>}
          {!(gallery && panelCardId) && <><Messages /><LinkSearch /></>}
        </main>
        {panelCardId && !gallery && <Panel cardId={panelCardId} key={panelCardId} />}
      </div>
      {panelCardId && gallery && <CardWindow cardId={panelCardId} />}
      {settings && <Settings onClose={() => setSettings(false)} />}
    </>
  );
}

void start();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
