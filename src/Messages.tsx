import { dismissToast, useStore } from './store.ts';

/** Short messages over the page. An open card shows them itself, because nothing behind its window can be clicked. */
export function Messages() {
  const toast = useStore((s) => s.toast);
  const failing = useStore((s) => s.saveState === 'failing');
  return (
    <>
      {failing && <p className="banner" role="alert">Your changes aren’t saving. Check that Squirrel is still running in your terminal, and keep this window open. It keeps trying.</p>}
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          {toast.text}
          {toast.action && <button type="button" onClick={() => { dismissToast(); toast.action!.run(); }}>{toast.action.label}</button>}
        </div>
      )}
    </>
  );
}
