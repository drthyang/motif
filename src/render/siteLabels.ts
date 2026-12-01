// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

/**
 * Where the site labels go (the user's choices, 2026-12-01: tidy up). An atom mostly behind others gets none. Every
 * other label takes the first free spot round its own atom, atoms nearest the viewer first. A spot is free when the
 * label is inside the structure's space, overlaps no other label and no other atom that can be seen, and is nearer to
 * its own atom than to any other, so it cannot be read as another atom's. A label with no free spot is left out.
 */

/** An atom as drawn: centre and radius in px, depth larger towards the viewer, and its label (absent: none wanted). */
export interface LabelAtom {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly depth: number;
  readonly tag?: string;
}

export interface LabelBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A label drawn: its atom (an index), left end and baseline in px, and the box it fills. */
export interface PlacedLabel {
  readonly atom: number;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly box: LabelBox;
}

export interface LabelPlan {
  readonly placed: readonly PlacedLabel[];
  /** Labels left out because their atom is mostly behind others. */
  readonly covered: number;
  /** Labels left out because there is no free spot. */
  readonly crowded: number;
}

/** An atom counts as covered when less than this share of its disc can be seen. */
export const SEEN_SHARE = 0.25;
/** Height of a capital, as a share of the text size. */
const CAP = 0.72;

/** Squares of the canvas, each with the things that touch it, so that only near things are compared. */
class Grid {
  private readonly cells = new Map<string, number[]>();
  constructor(private readonly side: number) {}
  add(index: number, b: LabelBox): void {
    for (let i = Math.floor(b.x0 / this.side); i <= Math.floor(b.x1 / this.side); i++)
      for (let j = Math.floor(b.y0 / this.side); j <= Math.floor(b.y1 / this.side); j++) {
        const key = `${i},${j}`;
        const cell = this.cells.get(key);
        if (cell) cell.push(index);
        else this.cells.set(key, [index]);
      }
  }
  /** Whether `test` holds for something near the box. */
  some(b: LabelBox, test: (index: number) => boolean): boolean {
    for (let i = Math.floor(b.x0 / this.side); i <= Math.floor(b.x1 / this.side); i++)
      for (let j = Math.floor(b.y0 / this.side); j <= Math.floor(b.y1 / this.side); j++) if (this.cells.get(`${i},${j}`)?.some(test)) return true;
    return false;
  }
}

const discBox = (a: LabelAtom): LabelBox => ({ x0: a.x - a.r, y0: a.y - a.r, x1: a.x + a.r, y1: a.y + a.r });

/** Distance from a box to a disc's edge, px; below 0 where they overlap. */
export function gap(b: LabelBox, a: LabelAtom): number {
  const dx = Math.max(b.x0 - a.x, 0, a.x - b.x1);
  const dy = Math.max(b.y0 - a.y, 0, a.y - b.y1);
  return Math.sqrt(dx * dx + dy * dy) - a.r;
}

/** Depth in thousandths of an angstrom, so atoms of one layer count as equally near whatever the last digits are. */
const nearness = (a: LabelAtom): number => Math.round(a.depth * 1000);

/** Which atoms are mostly behind others: each disc is looked at in 49 evenly spaced points. */
export function coveredAtoms(atoms: readonly LabelAtom[]): boolean[] {
  const grid = new Grid(2 * atoms.reduce((m, a) => Math.max(m, a.r), 1));
  atoms.forEach((a, i) => grid.add(i, discBox(a)));
  return atoms.map((a, i) => {
    let seen = 0;
    let points = 0;
    for (let u = -4; u <= 4; u++)
      for (let v = -4; v <= 4; v++) {
        if (u * u + v * v > 16) continue;
        points++;
        const x = a.x + (u / 4.5) * a.r;
        const y = a.y + (v / 4.5) * a.r;
        const behind = grid.some({ x0: x, y0: y, x1: x, y1: y }, (j) => {
          const b = atoms[j]!;
          return j !== i && nearness(b) > nearness(a) && (x - b.x) * (x - b.x) + (y - b.y) * (y - b.y) <= b.r * b.r;
        });
        if (!behind) seen++;
      }
    return seen < SEEN_SHARE * points;
  });
}

/** Places the labels in a space `width` by `height` px. `taken` are the places of other text (the angle labels). */
export function planSiteLabels(
  atoms: readonly LabelAtom[],
  size: number,
  width: number,
  height: number,
  textWidth: (text: string, size: number) => number,
  taken: readonly LabelBox[] = [],
): LabelPlan {
  const covered = coveredAtoms(atoms);
  const seen = new Grid(2 * atoms.reduce((m, a) => Math.max(m, a.r), 1));
  atoms.forEach((a, i) => {
    if (!covered[i]) seen.add(i, discBox(a));
  });
  const boxes: LabelBox[] = [...taken];
  const used = new Grid(Math.max(2 * size, 1));
  boxes.forEach((b, i) => used.add(i, b));
  const order = atoms
    .map((_, i) => i)
    .filter((i) => atoms[i]!.tag)
    .sort((p, q) => nearness(atoms[q]!) - nearness(atoms[p]!) || p - q);
  const placed: PlacedLabel[] = [];
  let behind = 0;
  let crowded = 0;
  const pad = 0.08 * size;
  for (const i of order) {
    const a = atoms[i]!;
    // Zoomed or moved out of the space: nothing to label.
    if (a.x < 0 || a.x > width || a.y < 0 || a.y > height) continue;
    if (covered[i]) {
      behind++;
      continue;
    }
    const text = a.tag!;
    const w = textWidth(text, size);
    const h = CAP * size;
    const k = Math.SQRT1_2 * a.r;
    const [right, left] = [a.x + k + 0.15 * size, a.x - k - 0.15 * size - w];
    const [above, below] = [a.y - k + 0.2 * size, a.y + k - 0.2 * size + h];
    const out = a.r + 0.2 * size;
    // Left end and baseline of each spot, in the order tried: the corners (upper right first), the sides, over, under.
    const spots: readonly (readonly [number, number])[] = [
      [right, above],
      [left, above],
      [right, below],
      [left, below],
      [a.x + out, a.y + h / 2],
      [a.x - out - w, a.y + h / 2],
      [a.x - w / 2, a.y - out],
      [a.x - w / 2, a.y + out + h],
    ];
    const boxAt = ([x, y]: readonly [number, number]): LabelBox => ({ x0: x, y0: y - h, x1: x + w, y1: y });
    const spot = spots.find((s) => {
      const b = boxAt(s);
      if (b.x0 < 0 || b.y0 < 0 || b.x1 > width || b.y1 > height) return false;
      const wide: LabelBox = { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad };
      const meets = (j: number): boolean => boxes[j]!.x0 < wide.x1 && boxes[j]!.x1 > wide.x0 && boxes[j]!.y0 < wide.y1 && boxes[j]!.y1 > wide.y0;
      if (used.some(wide, meets)) return false;
      const own = Math.max(gap(b, a), 0);
      const round: LabelBox = { x0: b.x0 - own - 1, y0: b.y0 - own - 1, x1: b.x1 + own + 1, y1: b.y1 + own + 1 };
      return !seen.some(round, (j) => j !== i && gap(b, atoms[j]!) <= own);
    });
    if (!spot) {
      crowded++;
      continue;
    }
    const box = boxAt(spot);
    used.add(boxes.length, box);
    boxes.push(box);
    placed.push({ atom: i, text, x: spot[0], y: spot[1], box });
  }
  return { placed, covered: behind, crowded };
}
