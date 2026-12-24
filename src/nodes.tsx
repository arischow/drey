import {
  BaseEdge, EdgeLabelRenderer, getBezierPath, Handle, NodeResizeControl, NodeResizer, NodeToolbar, Position,
  ResizeControlVariant, type EdgeProps, type NodeProps,
} from '@xyflow/react';
import { memo, useEffect, useRef, useState } from 'react';
import type { Color } from '../shared/types.ts';
import { CardEditor, CardText } from './editor.tsx';
import { IconButton } from './icons.tsx';
import { composing } from './keys.ts';
import {
  beginChange, edit, endChange, openPanel, removeFromBoard, setColor, setFit, setLabel, setSectionTitle, useStore,
  type CardNode, type LinkEdge, type SectionNode,
} from './store.ts';

const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left];
const Dots = () => SIDES.map((side) => <Handle key={side} id={side} type="source" position={side} aria-label={`Connect from ${side}`} />);

const COLOR_NAMES = ['No colour', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'];
export const Colors = ({ value, onPick }: { value?: Color; onPick: (c: Color) => void }) => (
  <div className="colors" role="group" aria-label="Colour">
    {COLOR_NAMES.map((name, i) => (
      <button key={name} type="button" className="color-dot" data-color={i} title={name} aria-label={name} aria-pressed={value === i}
        onClick={() => onPick(i as Color)} />
    ))}
  </div>
);

const useSingleSelection = () => useStore((s) => s.nodes.reduce((n, x) => n + (x.selected ? 1 : 0), 0) === 1);

export const CardOnBoard = memo(function CardOnBoard({ id, data, selected }: NodeProps<CardNode>) {
  const card = useStore((s) => s.cards[data.cardId]);
  const editing = useStore((s) => s.editing?.place === 'board' && s.editing.cardId === data.cardId);
  const single = useSingleSelection();
  if (!card) return null;
  return (
    <>
      <article className={`card ${data.fit ? '' : 'fixed'}`} data-color={data.color} data-editing={editing || undefined}>
        <div className={`card-scroll ${selected && !data.fit ? 'nowheel' : ''}`}>
          {editing
            ? <CardEditor cardId={card.id} toolbar={(bar) => <NodeToolbar isVisible position={Position.Top} offset={12}>{bar}</NodeToolbar>} />
            : <CardText cardId={card.id} doc={card.doc} />}
        </div>
      </article>
      <Dots />
      {selected && single && (
        <>
          <NodeResizeControl position="right" variant={ResizeControlVariant.Line} resizeDirection="horizontal" minWidth={160} maxWidth={1200}
            onResizeStart={beginChange} onResizeEnd={() => setTimeout(endChange)} />
          <div onDoubleClick={(e) => { e.stopPropagation(); beginChange(); setFit(id, true); endChange(); }}
            title={data.fit ? undefined : 'Double-click to fit the text again'}>
            <NodeResizeControl position="bottom" variant={ResizeControlVariant.Line} resizeDirection="vertical" minHeight={56} maxHeight={2000}
              onResizeStart={() => { beginChange(); setFit(id, false); }} onResizeEnd={() => setTimeout(endChange)} />
          </div>
        </>
      )}
      <NodeToolbar isVisible={selected && single && !editing} position={Position.Top} offset={12}>
        <div className="node-bar">
          <Colors value={data.color} onPick={(c) => setColor([id], c)} />
          <span className="divider" />
          <IconButton icon="pencil" label="Edit (Enter)" onClick={() => edit(card.id, 'board')} />
          <IconButton icon="panel" label="Open at the side" onClick={() => void openPanel(card.id)} />
          <IconButton icon="close" label="Remove from this board (Delete)" onClick={() => removeFromBoard([id])} />
        </div>
      </NodeToolbar>
    </>
  );
});

export const Section = memo(function Section({ id, data, selected }: NodeProps<SectionNode>) {
  const single = useSingleSelection();
  const [title, setTitle] = useState(data.title);
  useEffect(() => setTitle(data.title), [data.title]);
  const [naming, setNaming] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (naming) input.current?.select(); }, [naming]);
  const finish = () => { setNaming(false); setSectionTitle(id, title.trim()); };
  return (
    <div className="section" data-color={data.color}>
      <div className="section-label" onDoubleClick={(e) => { e.stopPropagation(); setNaming(true); }} title="Drag to move, double-click to rename">
        {naming
          ? <input ref={input} className="nodrag" value={title} aria-label="Group name" autoFocus onChange={(e) => setTitle(e.target.value)} onBlur={finish}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (composing(e.nativeEvent)) return;
                if (e.key === 'Enter') finish();
                if (e.key === 'Escape') { setTitle(data.title); setNaming(false); }
              }} />
          : data.title || 'Untitled group'}
      </div>
      <Dots />
      <NodeResizer isVisible={selected && single} minWidth={160} minHeight={100} onResizeStart={beginChange} onResizeEnd={() => setTimeout(endChange)} />
      <NodeToolbar isVisible={selected && single && !naming} position={Position.Top} offset={34}>
        <div className="node-bar">
          <Colors value={data.color} onPick={(c) => setColor([id], c)} />
          <span className="divider" />
          <IconButton icon="pencil" label="Rename" onClick={() => setNaming(true)} />
          <IconButton icon="close" label="Remove group, keep its cards (Delete)" onClick={() => removeFromBoard([id])} />
        </div>
      </NodeToolbar>
    </div>
  );
});

export const Link = memo(function Link(props: EdgeProps<LinkEdge>) {
  const { id, data, selected, markerEnd } = props;
  const [path, x, y] = getBezierPath(props);
  const editing = useStore((s) => s.editingEdge === id);
  const label = data?.label ?? '';
  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} interactionWidth={24} />
      {(label || selected || editing) && (
        <EdgeLabelRenderer>
          <div className="link-label nodrag nopan" data-selected={selected || undefined} data-empty={!label || undefined}
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>
            {editing
              ? <LabelInput initial={label} onDone={(value) => setLabel(id, value)} />
              : (
                <button type="button" onClick={() => (selected || !label) && useStore.setState({ editingEdge: id })}
                  onDoubleClick={() => useStore.setState({ editingEdge: id })}>
                  {label || 'Add label'}
                </button>
              )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

function LabelInput({ initial, onDone }: { initial: string; onDone: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (v: string) => {
    if (done.current) return;
    done.current = true;
    onDone(v.trim());
  };
  return (
    <input value={value} autoFocus maxLength={200} aria-label="Connection label" size={Math.max(8, value.length + 1)}
      onFocus={(e) => e.target.select()} onChange={(e) => setValue(e.target.value)} onBlur={() => finish(value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (composing(e.nativeEvent)) return;
        if (e.key === 'Enter') finish(value);
        if (e.key === 'Escape') finish(initial);
      }} />
  );
}
