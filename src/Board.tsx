import {
  Background, BackgroundVariant, ConnectionMode, MarkerType, NodeToolbar, Position, ReactFlow, SelectionMode, useReactFlow, useViewport,
  type OnConnectEnd, type Viewport,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { CARD_WIDTH } from '../shared/layout.ts';
import type { Side } from '../shared/types.ts';
import { Icon, IconButton } from './icons.tsx';
import { CardOnBoard, Colors, Link, Section } from './nodes.tsx';
import {
  beginDrag, changeEdges, changeNodes, connect, createCard, createSection, edit, endChange, heightOf, placeCard, redo,
  removeFromBoard, selectAll, selectCard, setColor, stopEditing, undo, useStore, view, widthOf, type BoardNode, type LinkEdge,
} from './store.ts';

const nodeTypes = { card: CardOnBoard, section: Section };
const edgeTypes = { link: Link };
const edgeDefaults = { markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: 'var(--line)' } };
const fitOptions = { maxZoom: 1, padding: '8%' as const, duration: 250 };
export const CARD_DRAG = 'application/x-squirrel-card';

const viewportKey = (boardId: string) => `squirrel:view:${boardId}`;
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
  useEffect(() => { view.middle = middle; }, [middle]);
  const newCard = useCallback(() => {
    const at = middle();
    // Step aside so that pressing the button repeatedly doesn't stack cards exactly on top of each other.
    const taken = (x: number, y: number) => useStore.getState().nodes.some((n) => n.type === 'card' && Math.abs(n.position.x - x) < 8 && Math.abs(n.position.y - y) < 8);
    let [x, y] = [at.x - CARD_WIDTH / 2, at.y - 60];
    while (taken(x, y)) { x += 28; y += 28; }
    createCard({ x, y });
  }, [middle]);

  useEffect(() => {
    if (!focusCardId) return;
    const node = nodes.find((n) => n.type === 'card' && n.data.cardId === focusCardId);
    if (!node?.measured?.width) return;
    selectCard(node.id);
    void flow.setCenter(node.position.x + widthOf(node) / 2, node.position.y + heightOf(node) / 2, { zoom: Math.max(0.8, flow.getZoom()), duration: 300 });
  }, [focusCardId, nodes, flow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.isComposing || document.querySelector('dialog[open]')) return;
      const s = useStore.getState();
      const picked = s.nodes.filter((n) => n.selected);
      const command = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const run = (work: () => void) => { e.preventDefault(); work(); };
      if (command && key === 'z') run(e.shiftKey ? redo : undo);
      else if (command && key === 'y') run(redo);
      else if (command && key === 'a') run(selectAll);
      else if (command && key === 'g') run(() => createSection(picked.map((n) => n.id)));
      // While a card is open, plain keys are meant for its text, even if it isn't focused yet.
      else if (command || e.altKey || s.editing?.place === 'board') return;
      else if (key === 'n') run(newCard);
      else if (e.shiftKey && e.code === 'Digit1') run(() => void flow.fitView(fitOptions));
      else if (key === 'delete' || key === 'backspace') {
        const links = s.edges.filter((x) => x.selected).map((x) => x.id);
        if (picked.length || links.length) run(() => removeFromBoard(picked.map((n) => n.id), links));
      } else if (key === 'enter') {
        const link = s.edges.find((x) => x.selected);
        if (picked.length === 1 && picked[0].type === 'card') { const { cardId } = picked[0].data; run(() => edit(cardId, 'board')); }
        else if (!picked.length && link) run(() => useStore.setState({ editingEdge: link.id }));
      }
    };
    // Runs before React Flow's own handlers, which also react to Enter and Backspace.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [flow, newCard]);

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
    <div className="board" ref={wrapper}>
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
        onEdgeDoubleClick={(_e, x) => useStore.setState({ editingEdge: x.id })}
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
      <BottomBar newCard={newCard} newGroup={() => { const at = middle(); createSection([], { x: at.x - 210, y: at.y - 150 }); }} />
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

function BottomBar({ newCard, newGroup }: { newCard: () => void; newGroup: () => void }) {
  const flow = useReactFlow();
  const { zoom } = useViewport();
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  return (
    <div className="bottom-bar" role="toolbar" aria-label="Board tools">
      <button type="button" className="button primary" onClick={newCard} title="New card (N)"><Icon name="plus" /> New card</button>
      <button type="button" className="button quiet" onClick={newGroup}><Icon name="group" /> New group</button>
      <span className="divider" />
      <IconButton icon="undo" label="Undo" disabled={!canUndo} onClick={undo} />
      <IconButton icon="redo" label="Redo" disabled={!canRedo} onClick={redo} />
      <span className="divider" />
      <IconButton icon="minus" label="Zoom out" onClick={() => void flow.zoomOut({ duration: 150 })} />
      <button type="button" className="zoom" title="Back to 100%" onClick={() => void flow.zoomTo(1, { duration: 200 })}>{Math.round(zoom * 100)}%</button>
      <IconButton icon="plus" label="Zoom in" onClick={() => void flow.zoomIn({ duration: 150 })} />
      <IconButton icon="fit" label="Show everything (Shift 1)" onClick={() => void flow.fitView(fitOptions)} />
    </div>
  );
}
