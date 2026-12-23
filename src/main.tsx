import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/style.css';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Board } from './Board.tsx';
import { Gallery } from './Gallery.tsx';
import { Panel } from './Panel.tsx';
import { Settings } from './Settings.tsx';
import { Sidebar } from './Sidebar.tsx';
import { dismissToast, start, useStore } from './store.ts';
import './style.css';

function App() {
  const board = useStore((s) => s.board);
  const gallery = useStore((s) => s.gallery);
  const loaded = useStore((s) => s.loaded);
  const panelCardId = useStore((s) => s.panelCardId);
  const toast = useStore((s) => s.toast);
  const failing = useStore((s) => s.saveState === 'failing');
  const [settings, setSettings] = useState(false);
  const page = gallery ? 'All cards' : board?.name;
  useEffect(() => { document.title = page ? `${page} – Squirrel` : 'Squirrel'; }, [page]);
  return (
    <>
      <div className="app">
        <Sidebar onSettings={() => setSettings(true)} />
        <main>
          {gallery && <Gallery />}
          {!gallery && board && <ReactFlowProvider key={board.id}><Board boardId={board.id} /></ReactFlowProvider>}
          {loaded && !gallery && !board && <p className="board-hint">Make a board in the list on the left to get started</p>}
          {failing && <p className="banner" role="alert">Your changes aren’t saving. Check that Squirrel is still running in your terminal, and keep this window open. It keeps trying.</p>}
          {toast && (
            <div className="toast" role="status" key={toast.id}>
              {toast.text}
              {toast.action && <button type="button" onClick={() => { dismissToast(); toast.action!.run(); }}>{toast.action.label}</button>}
            </div>
          )}
        </main>
        {panelCardId && <Panel cardId={panelCardId} key={panelCardId} />}
      </div>
      {settings && <Settings onClose={() => setSettings(false)} />}
    </>
  );
}

void start();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
