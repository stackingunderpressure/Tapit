import { useEffect, useMemo, useRef, useState } from 'react';
import type { KinGraph, KinNode } from './kinGraph.ts';
import { layoutTree } from './treeLayout.ts';
import { genderKinLabel } from './gender.ts';
import { KinAvatar } from './KinAvatar.tsx';
import { NODE_H, NODE_W, columnsFor, placeNodes } from './canvasPlacement.ts';

// Family-tree — the connected node-link CANVAS.
//
// A dumb renderer over the pure treeLayout engine: nodes sit on their
// (row, col) grid, each row centered, with orthogonal connector lines drawn
// behind them (parent_of down the generations, spouse across a couple). You
// are ringed in the middle. The whole thing scrolls if the family is wider or
// taller than the viewport, so it reads as a branching tree on a phone.


interface Props {
  graph: KinGraph;
  selfId: string | null;
  onSelect: (node: KinNode, relationship: string) => void;
  /** Tapping an empty "known spot above you" placeholder — childId is the
   *  person whose missing parent this slot would fill. */
  onAddAncestor?: (childId: string) => void;
}

export function FamilyTreeCanvas({
  graph,
  selfId,
  onSelect,
  onAddAncestor,
}: Props) {
  // Wrap wide generations to the space there is (fix list item 9): measure
  // the canvas box, and fit as many people across as it holds.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxW, setBoxW] = useState(343);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBoxW(el.clientWidth || 343);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const layout = useMemo(() => layoutTree(graph, selfId), [graph, selfId]);
  const { positions, width, height } = useMemo(() => placeNodes(layout, columnsFor(boxW)), [layout, boxW]);

  const edges = layout.edges;

  return (
    <div ref={boxRef} className="overflow-auto" style={{ maxHeight: '46dvh' }}>
      <div className="relative mx-auto" style={{ width, height }}>
        <svg
          width={width}
          height={height}
          className="absolute inset-0"
          aria-hidden
        >
          {edges.map((e, i) => {
            const a = positions.get(e.fromId);
            const b = positions.get(e.toId);
            if (!a || !b) return null;
            if (e.relation === 'spouse') {
              return (
                <line
                  key={`s${i}`}
                  x1={a.cx}
                  y1={a.cy}
                  x2={b.cx}
                  y2={b.cy}
                  stroke="rgba(120,90,40,0.45)"
                  strokeWidth={2}
                  strokeDasharray="3 3"
                />
              );
            }
            // parent_of: orthogonal elbow from the parent's bottom to the
            // child's top, bending at the midpoint between the two rows.
            // A branch into an empty "add a parent" slot is drawn faint +
            // dashed so it reads as a gap waiting to be filled; a real
            // lineage branch is drawn clearly so the tree looks connected.
            const intoSlot = Boolean(graph.nodes.get(e.fromId)?.placeholderFor);
            const pBottom = a.cy + NODE_H / 2 - 18;
            const cTop = b.cy - NODE_H / 2 + 18;
            const midY = (pBottom + cTop) / 2;
            return (
              <path
                key={`p${i}`}
                d={`M ${a.cx} ${pBottom} L ${a.cx} ${midY} L ${b.cx} ${midY} L ${b.cx} ${cTop}`}
                fill="none"
                stroke={intoSlot ? 'rgba(70,60,45,0.28)' : 'rgba(70,60,45,0.55)'}
                strokeWidth={intoSlot ? 1.5 : 2.25}
                strokeDasharray={intoSlot ? '4 4' : undefined}
              />
            );
          })}
        </svg>

        {layout.nodes.map((n) => {
          const p = positions.get(n.id);
          if (!p) return null;
          // An empty "known spot above you" — a dashed ghost that opens the
          // add-a-parent form for its child when tapped.
          if (n.node.placeholderFor) {
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onAddAncestor?.(n.node.placeholderFor as string)}
                className="absolute flex flex-col items-center justify-center rounded-xl border border-dashed border-ink/15 bg-white px-1.5 py-1.5 text-center text-muted transition active:animate-fresh-press motion-reduce:active:animate-none hover:text-accent"
                style={{
                  left: p.cx - NODE_W / 2,
                  top: p.cy - NODE_H / 2,
                  width: NODE_W,
                  height: NODE_H,
                }}
                aria-label="Add a missing parent"
              >
                <span aria-hidden className="text-xl leading-none">
                  +
                </span>
                <span className="mt-1 text-[10px] leading-tight">add parent</span>
              </button>
            );
          }
          const label = genderKinLabel(n.relationship, n.node.sex);
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => onSelect(n.node, n.relationship)}
              className={`absolute flex flex-col items-center rounded-xl border bg-white px-1.5 py-1.5 text-center transition active:animate-fresh-press motion-reduce:active:animate-none hover:bg-ink/[0.03] ${
                n.isSelf ? 'border-accent ring-2 ring-accent/40' : 'border-ink/15'
              }`}
              style={{
                left: p.cx - NODE_W / 2,
                top: p.cy - NODE_H / 2,
                width: NODE_W,
              }}
            >
              <KinAvatar node={n.node} size={34} />
              <span className="mt-1 w-full truncate text-[12px] font-medium leading-tight">
                {n.node.displayName}
              </span>
              <span className="w-full truncate text-[10px] text-muted">
                {n.isSelf ? 'you' : label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
