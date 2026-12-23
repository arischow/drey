import { useEffect, useRef, useState } from 'react';
import type { BackupInfo, TrashItem } from '../shared/types.ts';
import { api } from './api.ts';
import { restore, saveEverything } from './store.ts';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

export function Settings({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [backups, setBackups] = useState<BackupInfo>();
  const [trash, setTrash] = useState<TrashItem[]>([]);
  // The app's usual messages would be hidden behind this window.
  const [note, setNote] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    void saveEverything().then(async () => {
      setBackups(await api.backups());
      setTrash(await api.trash());
    }).catch(() => setNote('Couldn’t load your backups and trash. Check that Squirrel is still running in your terminal.'));
  }, []);

  const download = async () => {
    if (!(await saveEverything())) return setNote('Your last changes haven’t saved yet, so the export would be incomplete. Try again in a moment.');
    const link = document.createElement('a');
    link.href = '/api/export';
    link.download = '';
    link.click();
  };

  return (
    <dialog ref={dialog} className="settings" onClose={onClose} aria-labelledby="settings-title"
      onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }}>
      <div className="settings-body">
        <header>
          <h2 id="settings-title">Settings</h2>
          <button type="button" className="button quiet" onClick={() => dialog.current?.close()}>Done</button>
        </header>
        {note && <p className="note" role="status">{note}</p>}

        <section>
          <h3>Export</h3>
          <p>Download everything as a zip: cards as Markdown and boards as JSON Canvas, with their layout and connections. Obsidian can open the unzipped folder.</p>
          <button type="button" className="button" onClick={() => void download()}>Export everything</button>
        </section>

        <section>
          <h3>Backups</h3>
          <p>Squirrel copies your data once a day when something has changed, and keeps the last 14 of those copies. Copies you make yourself are never removed.</p>
          <button type="button" className="button" onClick={async () => {
            setNote('');
            const complete = await saveEverything();
            try {
              setBackups(await api.backupNow());
              setNote(complete ? 'Backed up.' : 'Backed up, except your last changes, which haven’t saved yet.');
            } catch {
              setNote('The backup failed. Check that Squirrel is still running and that there’s free disk space.');
            }
          }}>Back up now</button>
          {!!backups?.files.length && (
            <ul className="plain">{backups.files.slice(0, 5).map((f) => <li key={f.name}>{when.format(f.createdAt)} <span className="hint">{size(f.size)}</span></li>)}</ul>
          )}
          {backups && <p className="hint path">Kept in {backups.folder}</p>}
        </section>

        <section>
          <h3>Trash</h3>
          {trash.length
            ? <ul className="plain">{trash.map((item) => (
                <li key={item.id}>
                  <span>{item.title || 'Untitled'} <span className="hint">{item.kind}, {when.format(item.deletedAt)}</span></span>
                  <button type="button" className="button quiet" onClick={async () => {
                    const done = await restore(item.kind, item.id);
                    setNote(done ? `Restored “${item.title || 'Untitled'}”.` : 'That couldn’t be restored. Check that Squirrel is still running in your terminal.');
                    if (done) setTrash(await api.trash());
                  }}>Restore</button>
                </li>
              ))}</ul>
            : <p className="hint">Deleted cards and boards wait here until you restore them.</p>}
        </section>
      </div>
    </dialog>
  );
}
