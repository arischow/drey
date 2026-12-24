import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { CardSummary } from '../shared/types.ts';
import { api } from './api.ts';
import { dragCard } from './drag.ts';
import { Icon, IconButton } from './icons.tsx';
import { composing } from './keys.ts';
import { createTitled, knowTitle, placeCard, useStore, view, type Linking } from './store.ts';

const LIMIT = 100;

/** A search over all cards, for adding one to the open board or finding one that is already on it. */
export function Picker({ onClose }: { onClose: () => void }) {
  const nodes = useStore((s) => s.nodes);
  const here = useMemo(() => new Set(nodes.flatMap((n) => (n.type === 'card' ? [n.data.cardId] : []))), [nodes]);
  // Cards that can still be added come first.
  const arrange = useCallback((found: CardSummary[]) => [...found.filter((c) => !here.has(c.id)), ...found.filter((c) => here.has(c.id))], [here]);
  return (
    <CardSearch label="Find a card" arrange={arrange} note={(c) => here.has(c.id) && 'On this board'} draggable onClose={onClose}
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
  const arrange = useCallback((found: CardSummary[]) => found.filter((c) => c.id !== cardId), [cardId]);
  const choose = ({ id, title }: { id: string; title: string }) => {
    knowTitle(id, title);
    pick(id);
  };
  return (
    <CardSearch label="Link to a card" words={words} arrange={arrange} style={beside(at)} onClose={close} onPick={choose}
      onCreate={async (title) => {
        const id = await createTitled(title);
        // The search may have been closed in the meantime.
        if (id && useStore.getState().linking === linking) choose({ id, title });
      }} />
  );
}

/** Below the line of text, or above it when there isn't enough room. */
function beside({ left, top, bottom }: Linking['at']): CSSProperties {
  const [gap, edge] = [6, 10];
  const width = Math.min(380, innerWidth - edge * 2);
  const below = innerHeight - bottom - gap - edge;
  const above = top - gap - edge;
  return {
    position: 'fixed', translate: 'none', zIndex: 20, width, left: Math.max(edge, Math.min(left - 14, innerWidth - width - edge)),
    ...(below >= 260 || below >= above
      ? { top: bottom + gap, bottom: 'auto', maxHeight: Math.min(360, below) }
      : { bottom: innerHeight - top + gap, maxHeight: Math.min(360, above) }),
  };
}

interface SearchProps {
  label: string;
  /** What to search for at first. */
  words?: string;
  arrange: (found: CardSummary[]) => CardSummary[];
  note?: (card: CardSummary) => string | false;
  onPick: (card: CardSummary) => void;
  /** Offers to create a card with the title that was typed, if there is none yet. */
  onCreate?: (title: string) => Promise<void>;
  /** `goBack` is false when the focus already went somewhere else. */
  onClose: (goBack: boolean) => void;
  draggable?: boolean;
  style?: CSSProperties;
}

function CardSearch({ label, words = '', arrange, note, onPick, onCreate, onClose, draggable, style }: SearchProps) {
  const [query, setQuery] = useState(words);
  const [found, setFound] = useState<{ query: string; cards: CardSummary[] }>();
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
      api.cards(query).then((cards) => { if (!old) setFound({ query, cards }); }, () => undefined);
    }, query ? 80 : 0);
    return () => { old = true; clearTimeout(timer); };
  }, [query]);

  const upToDate = found?.query === query;
  const title = query.trim().replace(/\s+/g, ' ');
  const cards = useMemo(() => arrange(found?.cards ?? []), [found, arrange]);
  const shown = cards.slice(0, LIMIT);
  const canCreate = !!onCreate && !!title && upToDate && !found.cards.some((c) => c.title.toLowerCase() === title.toLowerCase());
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
        <input ref={input} autoFocus type="text" value={query} placeholder={label} autoComplete="off" role="combobox" aria-label={label}
          aria-expanded="true" aria-controls="picker-list" aria-activedescendant={count ? `pick-${current}` : undefined}
          onFocus={(e) => { if (query === words) e.target.select(); }}
          onChange={(e) => { setQuery(e.target.value); setActive(0); setWaiting(false); list.current?.scrollTo(0, 0); }} />
        <IconButton icon="close" label="Close" onClick={() => onClose(true)} />
      </div>
      <ul ref={list} id="picker-list" role="listbox" aria-label="Cards">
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
      {found && !count && <p className="hint">{query ? `No ${onCreate ? 'other ' : ''}cards mention “${query}”.` : `You haven’t written any ${onCreate ? 'other ' : ''}cards yet.`}</p>}
      {cards.length > LIMIT && <p className="hint">Showing {LIMIT} of {cards.length}. Search to find the rest.</p>}
    </div>
  );
}
