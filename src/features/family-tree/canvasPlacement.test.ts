import { describe, it, expect } from 'vitest';
import type { TreeLayout } from './treeLayout.ts';
import { COL_GAP, columnsFor, placeNodes } from './canvasPlacement.ts';

// Fix list item 9: five or more in a generation must fit a 375px phone.
function oneGeneration(n: number): TreeLayout {
  return {
    nodes: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, row: 0, col: i, rowSize: n })),
    edges: [],
    rowCount: 1,
    maxRowSize: n,
  } as unknown as TreeLayout;
}

describe('tree canvas placement', () => {
  it('a 375px phone (about 343px of canvas) fits three across', () => {
    expect(columnsFor(343)).toBe(3);
    expect(columnsFor(50)).toBe(1);
  });

  it('five in a generation wrap onto two lines that fit the screen', () => {
    const { positions, width } = placeNodes(oneGeneration(5), columnsFor(343));
    expect(width).toBeLessThanOrEqual(343);
    const ys = new Set([...positions.values()].map((p) => p.cy));
    expect(ys.size).toBe(2);
    for (const p of positions.values()) expect(p.cx).toBeLessThanOrEqual(width);
  });

  it('a generation that fits stays on one line, centred, and nobody overlaps', () => {
    const { positions, width } = placeNodes(oneGeneration(2), 3);
    const xs = [...positions.values()].map((p) => p.cx).sort((a, b) => a - b);
    expect(new Set([...positions.values()].map((p) => p.cy)).size).toBe(1);
    expect(xs[1]! - xs[0]!).toBe(COL_GAP);
    expect((xs[0]! + xs[1]!) / 2).toBeCloseTo(width / 2);
  });

  it('generations keep their order top to bottom when one wraps', () => {
    const layout = {
      nodes: [
        ...Array.from({ length: 4 }, (_, i) => ({ id: `g${i}`, row: 0, col: i, rowSize: 4 })),
        { id: 'me', row: 1, col: 0, rowSize: 1 },
      ],
      edges: [],
      rowCount: 2,
      maxRowSize: 4,
    } as unknown as TreeLayout;
    const { positions } = placeNodes(layout, 3);
    const oldest = Math.max(...['g0', 'g1', 'g2', 'g3'].map((id) => positions.get(id)!.cy));
    expect(positions.get('me')!.cy).toBeGreaterThan(oldest);
  });
});
