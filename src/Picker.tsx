import { useEffect, useMemo, useRef, useState } from 'react';
import type { CardSummary } from '../shared/types.ts';
import { api } from './api.ts';
import { dragCard } from './drag.ts';
import { Icon, IconButton } from './icons.tsx';
import { placeCard, useStore, view } from './store.ts';

const LIMIT = 100;

/** A search over all cards, for adding one to the open board or finding one that is already on it. */
export function Picker({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<CardSummary[]>();
  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const nodes = useStore((s) => s.nodes);
  const here = useMemo(() => new Set(nodes.flatMap((n) => (n.type === 'card' ? [n.data.cardId] : []))), [nodes]);

  useEffect(() => {
    let old = false;
    const timer = setTimeout(() => {
      api.cards(query).then((cards) => { if (!old) setFound(cards); }, () => undefined);
    }, query ? 80 : 0);
    return () => { old = true; clearTimeout(timer); };
  }, [query]);

  // Cards that can still be added come first.
  const cards = useMemo(() => [...(found ?? []).filter((c) => !here.has(c.id)), ...(found ?? []).filter((c) => here.has(c.id))], [found, here]);
  const shown = cards.slice(0, LIMIT);
  const current = Math.min(active, shown.length - 1);

  const pick = (cardId: string) => {
    onClose();
    if (here.has(cardId)) useStore.setState({ focusCardId: cardId });
    else void placeCard(cardId, view.spot());
  };
  const move = (to: number) => {
    const next = Math.max(0, Math.min(to, shown.length - 1));
    setActive(next);
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div className="picker" ref={box} tabIndex={-1} data-dragging={dragging || undefined}
      onBlur={() => setTimeout(() => {
        // Clicking anywhere else closes the list, but switching to another window doesn't.
        if (box.current && document.hasFocus() && !box.current.contains(document.activeElement)) onClose();
      })}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') onClose();
        else if (e.key === 'ArrowDown') move(current + 1);
        else if (e.key === 'ArrowUp') move(current - 1);
        else if (e.key === 'Enter' && e.target === input.current) { if (shown[current]) pick(shown[current].id); }
        else return;
        e.preventDefault();
      }}>
      <div className="picker-search">
        <Icon name="search" />
        <input ref={input} autoFocus type="text" value={query} placeholder="Find a card" autoComplete="off" role="combobox" aria-label="Find a card"
          aria-expanded="true" aria-controls="picker-list" aria-activedescendant={shown[current] && `pick-${shown[current].id}`}
          onChange={(e) => { setQuery(e.target.value); setActive(0); list.current?.scrollTo(0, 0); }} />
        <IconButton icon="close" label="Close" onClick={onClose} />
      </div>
      <ul ref={list} id="picker-list" role="listbox" aria-label="Cards">
        {shown.map((c, i) => (
          <li key={c.id} id={`pick-${c.id}`} role="option" aria-selected={i === current} draggable
            onPointerMove={() => { if (i !== current) setActive(i); }}
            onClick={() => pick(c.id)}
            onDragStart={(e) => {
              dragCard(e, c);
              // Makes way for the drop. Doing it right now would end the drag before it begins.
              setTimeout(() => setDragging(true));
            }}
            onDragEnd={() => { setDragging(false); input.current?.focus(); }}>
            <strong>{c.title || 'Untitled'}</strong>
            {here.has(c.id) && <span className="where">On this board</span>}
            {c.snippet && <span className="snippet">{c.snippet}</span>}
          </li>
        ))}
      </ul>
      {found && !shown.length && <p className="hint">{query ? `No cards mention “${query}”.` : 'You haven’t written any cards yet.'}</p>}
      {cards.length > LIMIT && <p className="hint">Showing {LIMIT} of {cards.length}. Search to find the rest.</p>}
    </div>
  );
}
