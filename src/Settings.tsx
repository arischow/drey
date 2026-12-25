import { useEffect, useRef, useState } from 'react';
import type { BackupInfo, Program } from '../shared/types.ts';
import { api } from './api.ts';
import { saveEverything } from './store.ts';

const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

const quoted = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`);
const forClaudeCode = ({ command, args, env }: Program) => [
  'claude mcp add --scope user drey', ...Object.entries(env).map(([name, value]) => `-e ${quoted(`${name}=${value}`)}`), '--', ...[command, ...args].map(quoted),
].join(' ');
const forOthers = (program: Program) => JSON.stringify({ mcpServers: { drey: program } }, null, 2);

/** Something to put into another program. */
function Copyable({ text, label }: { text: string; label: string }) {
  const code = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const timer = copied && setTimeout(() => setCopied(false), 2000);
    return () => { if (timer) clearTimeout(timer); };
  }, [copied]);
  return (
    <div className="copyable">
      <pre ref={code} tabIndex={0} aria-label={label}>{text}</pre>
      <button type="button" className="button" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {
        // Then it only takes a ⌘C.
        getSelection()?.selectAllChildren(code.current!);
      })}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

export function Settings({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [backups, setBackups] = useState<BackupInfo>();
  const [assistant, setAssistant] = useState<Program>();
  // The app's usual messages would be hidden behind this window.
  const [note, setNote] = useState('');
  useEffect(() => {
    dialog.current?.showModal();
    void api.assistant().then(setAssistant, () => undefined);
    void saveEverything().then(async () => {
      setBackups(await api.backups());
    }).catch(() => setNote('Couldn’t load your backups. Check that drey is still running in your terminal.'));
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
          <h3>AI assistants</h3>
          <p>An assistant such as Claude can search and read your cards, write new ones, and connect them on boards. It can also change cards and move them to the trash, but not delete them for good. What it reads goes to the company that runs it.</p>
          {assistant && (
            <>
              <p>To let Claude Code do this, run this in your terminal:</p>
              <Copyable label="Command for Claude Code" text={forClaudeCode(assistant)} />
              <details>
                <summary>Other apps</summary>
                <p>Add this to the MCP settings of the app, and restart it:</p>
                <Copyable label="MCP settings for other apps" text={forOthers(assistant)} />
              </details>
            </>
          )}
        </section>

        <section>
          <h3>Backups</h3>
          <p>drey copies your data once a day when something has changed, and keeps the last 14 of those copies. Copies you make yourself are never removed.</p>
          <button type="button" className="button" onClick={async () => {
            setNote('');
            const complete = await saveEverything();
            try {
              setBackups(await api.backupNow());
              setNote(complete ? 'Backed up.' : 'Backed up, except your last changes, which haven’t saved yet.');
            } catch {
              setNote('The backup failed. Check that drey is still running and that there’s free disk space.');
            }
          }}>Back up now</button>
          {!!backups?.files.length && (
            <ul className="plain">{backups.files.slice(0, 5).map((f) => <li key={f.name}>{when.format(f.createdAt)} <span className="hint">{size(f.size)}</span></li>)}</ul>
          )}
          {backups && <p className="hint path">Kept in {backups.folder}</p>}
        </section>
      </div>
    </dialog>
  );
}
