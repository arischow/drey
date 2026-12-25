import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { api } from './api.ts';
import { dragCard } from './drag.ts';
import { Icon, IconButton } from './icons.tsx';
import { composing } from './keys.ts';
import { addToBoard, addToNewBoard, createTitled, knowTitle, openBoard, placeCard, useStore, view, type Linking } from './store.ts';

const LIMIT = 100;

/** A card or a board that a search found. */
interface Found { id: string; title: string; snippet?: string }

const findCards = (query: string): Promise<Found[]> => api.cards(query);
/** What can still be added comes first. */
const newFirst = (found: Found[], there: Set<string>) => [...found.filter((f) => !there.has(f.id)), ...found.filter((f) => there.has(f.id))];

/** A search over all cards, for adding one to the open board or finding one that is already on it. */
export function Picker({ onClose }: { onClose: () => void }) {
  const nodes = useStore((s) => s.nodes);
  const here = useMemo(() => new Set(nodes.flatMap((n) => (n.type === 'card' ? [n.data.cardId] : []))), [nodes]);
  const arrange = useCallback((found: Found[]) => newFirst(found, here), [here]);
  return (
    <Search label="Find a card" kind="cards" find={findCards} arrange={arrange} note={(c) => here.has(c.id) && 'On this board'} draggable onClose={onClose}
      onPick={({ id }) => {
        onClose();
        if (here.has(id)) useStore.setState({ focusCardId: id });
        else void placeCard(id, view.spot());
      }} />
  );
}

/** The search for a card to link to, next to where the link will go. */
export function LinkSearch() {
  const linking = useStore((s) => s.linking);
  return linking && <LinkSearchAt linking={linking} />;
}

function LinkSearchAt({ linking }: { linking: Linking }) {
  const { cardId, words, at, pick, close } = linking;
  const arrange = useCallback((found: Found[]) => found.filter((c) => c.id !== cardId), [cardId]);
  const choose = ({ id, title }: { id: string; title: string }) => {
    knowTitle(id, title);
    pick(id);
  };
  return (
    <Search label="Link to a card" kind="other cards" words={words} find={findCards} arrange={arrange} style={beside({ ...at, left: at.left - 14 })}
      onClose={close} onPick={choose}
      onCreate={async (title) => {
        const id = await createTitled(title);
        // The search may have been closed in the meantime.
        if (id && useStore.getState().linking === linking) choose({ id, title });
      }} />
  );
}

/** The search for a board to put a card on, next to the button that opens it. `on` are the boards that already have the card. */
export function BoardSearch({ cardId, on, at, onClose }: { cardId: string; on: Set<string>; at: Spot; onClose: SearchProps['onClose'] }) {
  const boards = useStore((s) => s.boards);
  const find = useCallback(async (query: string): Promise<Found[]> => {
    const words = query.toLowerCase().split(/\s+/);
    return boards.filter((b) => words.every((w) => b.name.toLowerCase().includes(w))).map((b) => ({ id: b.id, title: b.name }));
  }, [boards]);
  return (
    <Search label="Add to a board" kind="boards" maxLength={200} find={find} arrange={(found) => newFirst(found, on)}
      note={(b) => on.has(b.id) && 'Already on it'} style={beside(at, 360)} onClose={onClose}
      onPick={({ id }) => {
        onClose(true);
        void (on.has(id) ? openBoard(id, cardId) : addToBoard(id, cardId));
      }}
      onCreate={async (name) => {
        onClose(true);
        await addToNewBoard(name, cardId);
      }} />
  );
}

/** What a search opens next to, on the screen. The search doesn't go further to the right than `right`. */
export interface Spot { left: number; top: number; bottom: number; right?: number }

const EDGE = 10;

/** Below the line of text or the button, or above it when there isn't enough room. */
function beside({ left, top, bottom, right = innerWidth - EDGE }: Spot, widest = 380): CSSProperties {
  const gap = 6;
  const width = Math.min(widest, right - EDGE);
  const below = innerHeight - bottom - gap - EDGE;
  const above = top - gap - EDGE;
  return {
    position: 'fixed', translate: 'none', zIndex: 20, width, left: Math.max(EDGE, Math.min(left, right - width)),
    ...(below >= 260 || below >= above
      ? { top: bottom + gap, bottom: 'auto', maxHeight: Math.min(360, below) }
      : { bottom: innerHeight - top + gap, maxHeight: Math.min(360, above) }),
  };
}

interface SearchProps {
  label: string;
  kind: 'cards' | 'other cards' | 'boards';
  /** What to search for at first. */
  words?: string;
  maxLength?: number;
  find: (query: string) => Promise<Found[]>;
  arrange: (found: Found[]) => Found[];
  note?: (found: Found) => string | false;
  onPick: (found: Found) => void;
  /** Offers to create something with the title that was typed, if there is nothing with it yet. */
  onCreate?: (title: string) => Promise<void>;
  /** `goBack` is false when the focus already went somewhere else. */
  onClose: (goBack: boolean) => void;
  draggable?: boolean;
  style?: CSSProperties;
}

function Search({ label, kind, words = '', maxLength, find, arrange, note, onPick, onCreate, onClose, draggable, style }: SearchProps) {
  const [query, setQuery] = useState(words);
  const [found, setFound] = useState<{ query: string; all: Found[] }>();
  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const creating = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let old = false;
    const timer = setTimeout(() => {
      find(query).then((all) => { if (!old) setFound({ query, all }); }, () => undefined);
    }, query ? 80 : 0);
    return () => { old = true; clearTimeout(timer); };
  }, [query, find]);

  const upToDate = found?.query === query;
  const title = query.trim().replace(/\s+/g, ' ');
  const matches = useMemo(() => arrange(found?.all ?? []), [found, arrange]);
  const shown = matches.slice(0, LIMIT);
  const canCreate = !!onCreate && !!title && upToDate && !found.all.some((c) => c.title.toLowerCase() === title.toLowerCase());
  const count = shown.length + (canCreate ? 1 : 0);
  const current = Math.min(active, count - 1);

  const choose = (index: number) => {
    if (shown[index]) return onPick(shown[index]);
    if (!canCreate || creating.current) return;
    creating.current = true;
    void onCreate(title).finally(() => { creating.current = false; });
  };
  const move = (to: number) => {
    const next = (to + count) % count || 0;
    setActive(next);
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };
  // Enter can come before the results for what was just typed.
  useEffect(() => {
    if (!waiting || !upToDate) return;
    setWaiting(false);
    choose(current);
  });

  const option = (index: number) => ({
    id: `pick-${index}`, role: 'option', 'aria-selected': index === current,
    onPointerMove: () => { if (index !== current) setActive(index); },
    onClick: () => choose(index),
  });
  return (
    <div className="picker" ref={box} tabIndex={-1} data-dragging={dragging || undefined} style={style}
      onBlur={() => setTimeout(() => {
        // Clicking anywhere else closes the list, but switching to another window doesn't.
        if (box.current && document.hasFocus() && !box.current.contains(document.activeElement)) onClose(false);
      })}
      onKeyDown={(e) => {
        if (composing(e.nativeEvent)) return;
        if (e.key === 'Escape') onClose(true);
        else if (e.key === 'ArrowDown') move(current + 1);
        else if (e.key === 'ArrowUp') move(current - 1);
        else if (e.key === 'Enter' && e.target === input.current) setWaiting(true);
        else return;
        e.preventDefault();
      }}>
      <div className="picker-search">
        <Icon name="search" />
        <input ref={input} autoFocus type="text" value={query} placeholder={label} maxLength={maxLength} autoComplete="off" role="combobox" aria-label={label}
          aria-expanded="true" aria-controls="picker-list" aria-activedescendant={count ? `pick-${current}` : undefined}
          onFocus={(e) => { if (query === words) e.target.select(); }}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setWaiting(false); list.current?.scrollTo(0, 0); }} />
        <IconButton icon="close" label="Close" onClick={() => onClose(true)} />
      </div>
      <ul ref={list} id="picker-list" role="listbox" aria-label={kind === 'boards' ? 'Boards' : 'Cards'}>
        {shown.map((c, i) => (
          <li key={c.id} {...option(i)} draggable={draggable}
            onDragStart={(e) => {
              dragCard(e, c);
              // Makes way for the drop. Doing it right now would end the drag before it begins.
              setTimeout(() => setDragging(true));
            }}
            onDragEnd={() => { setDragging(false); input.current?.focus(); }}>
            <strong>{c.title || 'Untitled'}</strong>
            {note?.(c) && <span className="where">{note(c)}</span>}
            {c.snippet && <span className="snippet">{c.snippet}</span>}
          </li>
        ))}
        {canCreate && <li key="new" className="create" {...option(shown.length)}><span><Icon name="plus" /> Create “{title}”</span></li>}
      </ul>
      {found && !count && <p className="hint">{nothing(kind, query)}</p>}
      {matches.length > LIMIT && <p className="hint">Showing {LIMIT} of {matches.length}. Search to find the rest.</p>}
    </div>
  );
}

/** What to say when the list is empty. */
function nothing(kind: SearchProps['kind'], query: string) {
  if (kind === 'boards') return 'You don’t have any boards yet. Type a name to make one.';
  return query ? `No ${kind} mention “${query}”.` : `You haven’t written any ${kind} yet.`;
}
