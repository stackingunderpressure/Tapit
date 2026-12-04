import type { TreeLayout } from './treeLayout.ts';

// Where each node of the tree canvas sits, wrapped to the screen (fix list
// item 9, 2026-11-29). Each generation used to be one row, so five people
// in a generation drew about 568px wide and scrolled sideways on a 375px
// phone. A generation wider than the screen now wraps onto more lines of at
// most `maxCols`, each line centred; the lines of one generation stay
// together, top to bottom, oldest generation first. Pure, so it is tested
// without a browser.

export const NODE_W = 92;
export const NODE_H = 78;
export const COL_GAP = 104;
export const ROW_GAP = 116;
export const PAD_X = 12;
export const PAD_Y = 24;

/** How many people fit across a canvas this wide (always at least one). */
export function columnsFor(widthPx: number): number {
  return Math.max(1, Math.floor((widthPx - PAD_X * 2) / COL_GAP));
}

export function placeNodes(
  layout: TreeLayout,
  maxCols: number,
): { positions: Map<string, { cx: number; cy: number }>; width: number; height: number } {
  const cols = Math.max(1, Math.min(maxCols, Math.max(1, layout.maxRowSize)));
  // Lines each generation row needs, and the first line of each row.
  const linesOf = new Map<number, number>();
  for (const n of layout.nodes) linesOf.set(n.row, Math.max(1, Math.ceil(n.rowSize / cols)));
  const firstLine = new Map<number, number>();
  let line = 0;
  for (let r = 0; r < layout.rowCount; r++) {
    firstLine.set(r, line);
    line += linesOf.get(r) ?? 1;
  }
  const totalLines = Math.max(1, line);
  const innerW = cols * COL_GAP;
  const positions = new Map<string, { cx: number; cy: number }>();
  for (const n of layout.nodes) {
    const sub = Math.floor(n.col / cols);
    const inLine = n.col % cols;
    const lineSize = Math.min(cols, n.rowSize - sub * cols);
    const lineLeft = PAD_X + (innerW - lineSize * COL_GAP) / 2;
    const y = (firstLine.get(n.row) ?? 0) + sub;
    positions.set(n.id, {
      cx: lineLeft + inLine * COL_GAP + COL_GAP / 2,
      cy: PAD_Y + y * ROW_GAP + ROW_GAP / 2,
    });
  }
  return { positions, width: innerW + PAD_X * 2, height: totalLines * ROW_GAP + PAD_Y * 2 };
}
