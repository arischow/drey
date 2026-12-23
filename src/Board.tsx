import {
  Background, BackgroundVariant, ConnectionMode, MarkerType, NodeToolbar, Position, ReactFlow, SelectionMode, useReactFlow, useViewport,
  type OnConnectEnd, type Viewport,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CARD_WIDTH, spotInView } from '../shared/layout.ts';
import type { Side } from '../shared/types.ts';
import { CARD_DRAG } from './drag.ts';
import { Icon, IconButton } from './icons.tsx';
import { CardOnBoard, Colors, Link, Section } from './nodes.tsx';
import { Picker } from './Picker.tsx';
import {
  beginDrag, changeEdges, changeNodes, connect, createCard, createSection, edit, endChange, heightOf, placeCard, redo,
  removeFromBoard, selectAll, selectCard, setColor, stopEditing, undo, useStore, view, widthOf, type BoardNode, type LinkEdge,
} from './store.ts';

const nodeTypes = { card: CardOnBoard, section: Section };
const edgeTypes = { link: Link };
const edgeDefaults = { markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: 'var(--line)' } };
const fitOptions = { maxZoom: 1, padding: '8%' as const, duration: 250 };

const viewportKey = (boardId: string) => `drey:view:${boardId}`;
function savedViewport(boardId: string): Viewport | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(viewportKey(boardId)) ?? 'null');
    return [v?.x, v?.y, v?.zoom].every(Number.isFinite) ? v : undefined;
  } catch {
    return undefined;
  }
}

export const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Vimium and similar extensions take N before the page sees it, but leave C alone. */
export const isNewCardKey = (e: KeyboardEvent) => /^[cn]$/i.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey;

/** Which side of a card a line should attach to when it comes from the given point. */
function nearestSide(node: BoardNode, from: { x: number; y: number }): Side {
  const [w, h] = [widthOf(node), heightOf(node)];
  const dx = (from.x - (node.position.x + w / 2)) / w;
  const dy = (from.y - (node.position.y + h / 2)) / h;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
}
const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

export function Board({ boardId }: { boardId: string }) {
  const nodes = useStore((s) => s.nodes);
  const edges = useStore((s) => s.edges);
  const focusCardId = useStore((s) => s.focusCardId);
  const flow = useReactFlow<BoardNode, LinkEdge>();
  const wrapper = useRef<HTMLDivElement>(null);
  const start = useMemo(() => savedViewport(boardId), [boardId]);

  const middle = useCallback(() => {
    const r = wrapper.current!.getBoundingClientRect();
    return flow.screenToFlowPosition({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  }, [flow]);
  const spot = useCallback(() => {
    const cards = useStore.getState().nodes.filter((n) => n.type === 'card');
    const r = wrapper.current!.getBoundingClientRect();
    const from = flow.screenToFlowPosition({ x: r.left, y: r.top });
    // The toolbar covers the bottom edge.
    const to = flow.screenToFlowPosition({ x: r.right, y: r.bottom - 60 });
    const free = spotInView(cards.map((n) => ({ ...n.position, w: widthOf(n), h: heightOf(n) })), { ...from, w: to.x - from.x, h: to.y - from.y });
    if (free) return free;
    // No room: go on top, but not exactly over another card.
    const at = middle();
    let [x, y] = [at.x - CARD_WIDTH / 2, at.y - 60];
    while (cards.some((n) => Math.abs(n.position.x - x) < 8 && Math.abs(n.position.y - y) < 8)) { x += 28; y += 28; }
    return { x, y };
  }, [flow, middle]);
  useEffect(() => { view.spot = spot; }, [spot]);
  const newCard = useCallback(() => createCard(spot()), [spot]);
  const [picking, setPicking] = useState(false);
  const togglePicker = useCallback(() => {
    stopEditing();
    setPicking((open) => !open);
  }, []);
  const closePicker = useCallback(() => setPicking(false), []);

  useEffect(() => {
    if (!focusCardId) return;
    const node = nodes.find((n) => n.type === 'card' && n.data.cardId === focusCardId);
    if (!node?.measured?.width) return;
    selectCard(node.id);
    void flow.setCenter(node.position.x + widthOf(node) / 2, node.position.y + heightOf(node) / 2, { zoom: Math.max(0.8, flow.getZoom()), duration: 300 });
  }, [focusCardId, nodes, flow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return;
      const command = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      // React Flow would otherwise also act on the key, such as selecting the focused card on Enter.
      const run = (work: () => void) => { e.preventDefault(); e.stopPropagation(); work(); };
      if (command && key === 'k') return run(togglePicker);
      if (typing(e.target)) return;
      const s = useStore.getState();
      const picked = s.nodes.filter((n) => n.selected);
      if (command && key === 'z') run(e.shiftKey ? redo : undo);
      else if (command && key === 'y') run(redo);
      else if (command && key === 'a') run(selectAll);
      else if (command && key === 'g') run(() => createSection(picked.map((n) => n.id)));
      // While a card is open, plain keys are meant for its text, even if it isn't focused yet.
      else if (command || e.altKey || s.editing?.place === 'board') return;
      else if (isNewCardKey(e)) run(newCard);
      else if (e.shiftKey && e.code === 'Digit1') run(() => void flow.fitView(fitOptions));
      else if (key === 'delete' || key === 'backspace') {
        const links = s.edges.filter((x) => x.selected).map((x) => x.id);
        if (picked.length || links.length) run(() => removeFromBoard(picked.map((n) => n.id), links));
      } else if (key === 'enter') {
        // A button or link reached with Tab keeps its own Enter.
        if (e.target instanceof Element && e.target.closest('button, a')) return;
        const [node] = picked;
        const link = s.edges.find((x) => x.selected);
        if (picked.length === 1) run(() => (node.type === 'card' ? edit(node.data.cardId, 'board') : useStore.setState({ editingLabel: node.id })));
        else if (!node && link) run(() => useStore.setState({ editingLabel: link.id }));
      }
    };
    // Runs before React Flow's own handlers, which also react to Enter and Backspace.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [flow, newCard, togglePicker]);

  const onConnectEnd = useCallback<OnConnectEnd>((_event, state) => {
    // `toHandle` is set when the line was dropped on a dot, which onConnect already handled.
    if (state.isValid || !state.fromNode || !state.to) return;
    const { to, fromNode, fromPosition } = state;
    const side = (fromPosition ?? 'right') as Side;
    const hit = useStore.getState().nodes.findLast((n) => n.type === 'card'
      && to.x >= n.position.x && to.x <= n.position.x + widthOf(n) && to.y >= n.position.y && to.y <= n.position.y + heightOf(n));
    if (hit) return connect(fromNode.id, hit.id, side, nearestSide(hit, state.from ?? to));
    const enter = OPPOSITE[side];
    const offset = { left: [0, -30], right: [-CARD_WIDTH, -30], top: [-CARD_WIDTH / 2, 0], bottom: [-CARD_WIDTH / 2, -70] }[enter];
    createCard({ x: to.x + offset[0], y: to.y + offset[1] }, { nodeId: fromNode.id, side, enter });
  }, []);

  return (
    // A button clicked with the mouse gives up the focus, so that Enter goes back to editing what is selected.
    <div className="board" ref={wrapper} onClick={(e) => { if (e.detail) (e.target as Element).closest('button')?.blur(); }}>
      <ReactFlow<BoardNode, LinkEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={edgeDefaults}
        onNodesChange={changeNodes}
        onEdgesChange={changeEdges}
        onNodeDragStart={(_e, _n, dragged) => beginDrag(dragged)}
        onNodeDragStop={endChange}
        onSelectionDragStart={(_e, dragged) => beginDrag(dragged)}
        onSelectionDragStop={endChange}
        onNodeDoubleClick={(e, n) => { if (n.type === 'card' && !(e.target instanceof HTMLInputElement)) edit(n.data.cardId, 'board'); }}
        onNodeClick={(_e, n) => { const { editing } = useStore.getState(); if (n.type !== 'card' || editing?.cardId !== n.data.cardId) stopEditing(); }}
        onEdgeClick={stopEditing}
        onEdgeDoubleClick={(_e, x) => useStore.setState({ editingLabel: x.id })}
        onPaneClick={stopEditing}
        onSelectionStart={stopEditing}
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).classList.contains('react-flow__pane')) return;
          const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
          createCard({ x: at.x - 20, y: at.y - 24 });
        }}
        onConnect={(c) => connect(c.source, c.target, c.sourceHandle as Side, c.targetHandle as Side)}
        onConnectEnd={onConnectEnd}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(CARD_DRAG)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }}
        onDrop={(e) => {
          const cardId = e.dataTransfer.getData(CARD_DRAG);
          if (!cardId) return;
          e.preventDefault();
          const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
          void placeCard(cardId, { x: at.x - CARD_WIDTH / 2, y: at.y - 24 });
        }}
        onMoveEnd={(_e, v) => localStorage.setItem(viewportKey(boardId), JSON.stringify(v))}
        defaultViewport={start}
        fitView={!start}
        fitViewOptions={fitOptions}
        minZoom={0.1}
        maxZoom={2.5}
        connectionMode={ConnectionMode.Loose}
        connectOnClick={false}
        connectionDragThreshold={4}
        connectionRadius={24}
        zIndexMode="manual"
        deleteKeyCode={null}
        multiSelectionKeyCode={['Meta', 'Shift', 'Control']}
        selectionKeyCode={null}
        selectionMode={SelectionMode.Full}
        selectionOnDrag
        panOnDrag={[1, 2]}
        panOnScroll
        zoomOnDoubleClick={false}
        nodeDragThreshold={3}
        attributionPosition="bottom-right"
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} />
        <SelectionBar />
      </ReactFlow>
      {!nodes.length && <p className="board-hint">Double-click anywhere to write your first card</p>}
      {picking && <Picker onClose={closePicker} />}
      <BottomBar newCard={newCard} picking={picking} togglePicker={togglePicker} newGroup={() => { const at = middle(); createSection([], { x: at.x - 210, y: at.y - 150 }); }} />
    </div>
  );
}

function SelectionBar() {
  const nodes = useStore((s) => s.nodes);
  const picked = useMemo(() => nodes.filter((n) => n.selected), [nodes]);
  const ids = useMemo(() => picked.map((n) => n.id), [picked]);
  if (ids.length < 2) return null;
  const [{ data: { color } }] = picked;
  return (
    <NodeToolbar nodeId={ids} isVisible position={Position.Top} offset={16}>
      <div className="node-bar">
        <Colors value={picked.every((n) => n.data.color === color) ? color : undefined} onPick={(c) => setColor(ids, c)} />
        <span className="divider" />
        <button type="button" className="button quiet" onClick={() => createSection(ids)}><Icon name="group" /> Group</button>
        <IconButton icon="close" label="Remove from this board (Delete)" onClick={() => removeFromBoard(ids)} />
      </div>
    </NodeToolbar>
  );
}

function BottomBar({ newCard, picking, togglePicker, newGroup }:
  { newCard: () => void; picking: boolean; togglePicker: () => void; newGroup: () => void }) {
  const flow = useReactFlow();
  const { zoom } = useViewport();
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  return (
    <div className="bottom-bar" role="toolbar" aria-label="Board tools">
      <button type="button" className="button primary" onClick={newCard} title="New card (C)"><Icon name="plus" /> <span>New card</span></button>
      {/* Leaving the focus where it is lets this button close the list instead of closing and reopening it. */}
      <button type="button" className="button quiet" onMouseDown={(e) => e.preventDefault()} onClick={togglePicker} aria-expanded={picking}
        title="Add a card you already have, or find one on this board (⌘K)"><Icon name="existing" /> <span>Add existing</span></button>
      <button type="button" className="button quiet" onClick={newGroup} title="New group"><Icon name="group" /> <span>New group</span></button>
      <span className="divider" />
      <IconButton icon="undo" label="Undo" disabled={!canUndo} onClick={undo} />
      <IconButton icon="redo" label="Redo" disabled={!canRedo} onClick={redo} />
      <span className="divider" />
      <span className="zoom-part">
        <IconButton icon="minus" label="Zoom out" onClick={() => void flow.zoomOut({ duration: 150 })} />
        <button type="button" className="zoom" title="Back to 100%" onClick={() => void flow.zoomTo(1, { duration: 200 })}>{Math.round(zoom * 100)}%</button>
        <IconButton icon="plus" label="Zoom in" onClick={() => void flow.zoomIn({ duration: 150 })} />
      </span>
      <IconButton icon="fit" label="Show everything (Shift 1)" onClick={() => void flow.fitView(fitOptions)} />
    </div>
  );
}
