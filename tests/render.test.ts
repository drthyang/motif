// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_CANVAS, MAX_SCALE, fitView, layout, pxPerAngstrom, renderSvg } from "../src/render/svg";
import { DEFAULT_TILT, DEFAULT_TURN, DEFAULT_VIEW, determinant, dragView, viewFromAngles, viewWithAxisUp, type View } from "../src/render/view";
import { buildScene, DEFAULT_SPEC, type Scene } from "../src/scene/scene";
import { mulVec, orthogonalizationMatrix } from "../src/structure/cell";
import { readCif } from "../src/structure/readCif";
import type { Vec3 } from "../src/structure/types";

// The structure alone: no legend, no axes (those are tested in tests/legend.test.ts).
const scene = (name: string): Scene =>
  buildScene(readCif(readFileSync(`examples/${name}.cif`, "utf8")), { ...DEFAULT_SPEC, showLegend: false, showAxes: false });
const IDENTITY: View = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A small repeatable random number generator. */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe("view", () => {
  it("opening view: c up, a towards the viewer and to the left, b to the right, all three well in view", () => {
    const [a, b, c] = [mulVec(DEFAULT_VIEW, [1, 0, 0]), mulVec(DEFAULT_VIEW, [0, 1, 0]), mulVec(DEFAULT_VIEW, [0, 0, 1])];
    expect(c[1]).toBeGreaterThan(0.9); // c up the screen
    expect(c[0]).toBeCloseTo(0, 12);
    expect(a[0]).toBeLessThan(-0.3); // a to the left ...
    expect(a[2]).toBeGreaterThan(0.5); // ... and towards the viewer
    expect(a[1]).toBeLessThan(0); // seen from above, so it also points down the screen
    expect(b[0]).toBeGreaterThan(0.8); // b to the right
    expect(b[2]).toBeGreaterThan(0); // and a little towards the viewer
    // None of the three is drawn shorter than about half its length (cubic cell).
    for (const v of [a, b, c]) expect(Math.hypot(v[0], v[1])).toBeGreaterThan(0.5);
  });

  it("the plain angles: at turn 18, tilt 12, a points right, c* up and b away from the viewer", () => {
    const view = viewFromAngles(18, 12);
    const [a, b, c] = [mulVec(view, [1, 0, 0]), mulVec(view, [0, 1, 0]), mulVec(view, [0, 0, 1])];
    expect(a[0]).toBeGreaterThan(0.9); // screen x
    expect(c[1]).toBeGreaterThan(0.9); // screen y (up)
    expect(b[2]).toBeLessThan(-0.9); // depth: negative = into the page
  });

  it("is a proper rotation, and stays one over 2000 drags", () => {
    const random = rng(7);
    let view = DEFAULT_VIEW;
    expect(determinant(view)).toBeCloseTo(1, 12);
    for (let i = 0; i < 2000; i++) view = dragView(view, random() - 0.5, random() - 0.5);
    expect(determinant(view)).toBeCloseTo(1, 12);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(dot(view[i]!, view[j]!)).toBeCloseTo(i === j ? 1 : 0, 12);
  });

  it("never mirrors: a, b, c stay right-handed on screen for an oblique cell", () => {
    const m = orthogonalizationMatrix(readCif(readFileSync("examples/quartz_COD-9009666.cif", "utf8")).cell);
    const axis = (i: number): Vec3 => [m[0][i]!, m[1][i]!, m[2][i]!];
    expect(dot(cross(axis(0), axis(1)), axis(2))).toBeGreaterThan(0); // right-handed in cartesian space
    const random = rng(11);
    let view = DEFAULT_VIEW;
    for (let n = 0; n < 200; n++) {
      view = dragView(view, 3 * (random() - 0.5), 3 * (random() - 0.5));
      // Screen frame: x right, y up, z towards the viewer (itself right-handed).
      const [a, b, c] = [mulVec(view, axis(0)), mulVec(view, axis(1)), mulVec(view, axis(2))];
      expect(dot(cross(a, b), c)).toBeGreaterThan(0);
    }
  });

  it("dragging right brings the front to the right; dragging down brings it down", () => {
    const front: Vec3 = [0, 0, 1];
    expect(mulVec(dragView(IDENTITY, 0.3, 0), front)[0]).toBeGreaterThan(0);
    expect(mulVec(dragView(IDENTITY, 0, 0.3), front)[1]).toBeLessThan(0); // screen y is up, so down is negative
  });

  it("a chosen cell axis can point up: it is vertical on screen, the view stays a proper rotation, and c up is the default", () => {
    const m = orthogonalizationMatrix(readCif(readFileSync("examples/quartz_COD-9009666.cif", "utf8")).cell);
    const unit = (i: number): Vec3 => {
      const v: Vec3 = [m[0][i]!, m[1][i]!, m[2][i]!];
      const n = Math.hypot(...v);
      return [v[0] / n, v[1] / n, v[2] / n];
    };
    const axes: [Vec3, Vec3, Vec3] = [unit(0), unit(1), unit(2)];
    for (const up of [0, 1, 2] as const) {
      const flat = viewWithAxisUp(axes, up, 37, 0);
      const drawn = mulVec(flat, axes[up]);
      expect(drawn[0]).toBeCloseTo(0, 12);
      expect(drawn[1]).toBeCloseTo(1, 12); // straight up
      expect(determinant(flat)).toBeCloseTo(1, 12);
      // At az = 0 the next axis in the cycle points right (its part perpendicular to the up axis).
      expect(mulVec(viewWithAxisUp(axes, up, 0, 0), axes[(up + 1) % 3]!)[0]).toBeGreaterThan(0);
      expect(mulVec(viewWithAxisUp(axes, up, 0, 0), axes[(up + 1) % 3]!)[2]).toBeCloseTo(0, 12);
    }
    const same = viewWithAxisUp(axes, 2, DEFAULT_TURN, DEFAULT_TILT);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(same[i]![j]).toBeCloseTo(DEFAULT_VIEW[i]![j]!, 12);
  });

  it("azimuth and elevation: positive elevation looks from above", () => {
    // From above, a point higher along z appears higher on screen and a point nearer the viewer appears lower.
    const view = viewFromAngles(0, 30);
    expect(mulVec(view, [0, 0, 1])[1]).toBeGreaterThan(0);
    expect(mulVec(view, [0, -1, 0])[2]).toBeGreaterThan(0); // -y is towards the viewer
    expect(mulVec(view, [0, -1, 0])[1]).toBeLessThan(0);
  });
});

describe("drawing", () => {
  it("draws one circle per atom, back to front", () => {
    const s = scene("perovskite-SrTiO3_COD-9006864");
    const drawn = layout(s, DEFAULT_VIEW, DEFAULT_CANVAS);
    expect(drawn.length).toBe(21);
    for (let i = 1; i < drawn.length; i++) expect(drawn[i]!.depth).toBeGreaterThanOrEqual(drawn[i - 1]!.depth);
    expect(renderSvg(s, DEFAULT_VIEW).match(/<circle /g)?.length).toBe(21);
  });

  it("puts up on screen at the top of the SVG, and right at the right", () => {
    // Two spheres: one at the origin, one displaced along +x and +z (cartesian).
    const s: Scene = {
      spheres: [{ style: "X", label: "o", centre: [0, 0, 0] }, { style: "X", label: "p", centre: [1, 0, 2] }],
      sticks: [],
      cellEdges: [],
      stickStyles: [],
      ruleInfo: [],
      bands: [],
      polygons: [],
      sectors: [],
      angleKinds: [],
      styles: { X: { colour: "#808080", radius: 0.3 } },
      centre: [0, 0, 0],
      extent: 4,
      arrows: [],
      arrowColour: "#000000",
      letterWeight: 800,
      legend: [],
      axes: [],
      warnings: [],
    };
    const drawn = layout(s, viewFromAngles(0, 0), DEFAULT_CANVAS);
    const o = drawn.find((d) => d.label === "o")!;
    const p = drawn.find((d) => d.label === "p")!;
    expect(p.x).toBeGreaterThan(o.x);
    expect(p.y).toBeLessThan(o.y); // SVG y grows downwards
    expect((o.y - p.y) / (p.x - o.x)).toBeCloseTo(2, 9); // same scale in both directions
  });

  it("fits the structure to the canvas at any orientation: inside the margins, touching them on one pair of sides", () => {
    // Atoms only: with the cell outline shown, the outline would set the size.
    const s = buildScene(readCif(readFileSync("examples/quartz_COD-9009666.cif", "utf8")), { ...DEFAULT_SPEC, showCell: false, showLegend: false, showAxes: false });
    const random = rng(3);
    let view = DEFAULT_VIEW;
    const { width, height, margin } = DEFAULT_CANVAS;
    for (let n = 0; n < 100; n++) {
      view = dragView(view, 3 * (random() - 0.5), 3 * (random() - 0.5));
      const drawn = layout(s, view, DEFAULT_CANVAS);
      const [x0, x1] = [Math.min(...drawn.map((d) => d.x - d.r)), Math.max(...drawn.map((d) => d.x + d.r))];
      const [y0, y1] = [Math.min(...drawn.map((d) => d.y - d.r)), Math.max(...drawn.map((d) => d.y + d.r))];
      expect(x0).toBeGreaterThanOrEqual(margin - 1e-6);
      expect(x1).toBeLessThanOrEqual(width - margin + 1e-6);
      expect(y0).toBeGreaterThanOrEqual(margin - 1e-6);
      expect(y1).toBeLessThanOrEqual(height - margin + 1e-6);
      const touches = Math.abs(x0 - margin) < 1e-6 || Math.abs(y0 - margin) < 1e-6;
      // ... unless the structure is so small in this view that the largest allowed scale is reached first.
      expect(touches || pxPerAngstrom(s, view, DEFAULT_CANVAS) === MAX_SCALE).toBe(true);
      expect((x0 + x1) / 2).toBeCloseTo(width / 2, 6); // centred
      expect((y0 + y1) / 2).toBeCloseTo(height / 2, 6);
    }
  });

  it("with a placement held fixed (as during a drag), turning changes neither the scale nor the centre", () => {
    const s = scene("quartz_COD-9009666");
    const fit = fitView(s, DEFAULT_VIEW, DEFAULT_CANVAS);
    const before = layout(s, DEFAULT_VIEW, DEFAULT_CANVAS, fit).find((d) => d.style === "Si")!.r;
    const turned = dragView(DEFAULT_VIEW, 1.1, -0.7);
    expect(layout(s, turned, DEFAULT_CANVAS, fit).find((d) => d.style === "Si")!.r).toBeCloseTo(before, 12);
    expect(pxPerAngstrom(s, turned, DEFAULT_CANVAS, fit)).toBe(fit.scale);
  });

  it("has a background only when asked for one", () => {
    const s = scene("silicon_COD-9008565");
    expect(renderSvg(s, DEFAULT_VIEW)).not.toContain("<rect");
    expect(renderSvg(s, DEFAULT_VIEW, { ...DEFAULT_CANVAS, background: "#ffffff" })).toContain('<rect width="1440" height="1100" fill="#ffffff"/>');
  });

  it("an axis pointing exactly at the viewer, even a hair past it in floating point, draws without NaN", () => {
    const scene = buildScene(readCif(readFileSync("examples/quartz_COD-9009666.cif", "utf8")));
    // Looking down c, with the view matrix's last row a hair longer than 1 (as a turn's last step can leave it).
    const along: View = [[1, 0, 0], [0, 1, 0], [0, 0, 1 + 4e-16]] as unknown as View;
    for (const axesKeepReadable of [true, false]) {
      const svg = renderSvg({ ...scene, axesKeepReadable }, along, DEFAULT_CANVAS);
      expect(svg).not.toContain("NaN");
    }
  });

  it("site labels, when asked for: the site labels from the file, at most one per atom, escaped, at the size in pt", async () => {
    const { readFileSync } = await import("node:fs");
    const { readCif } = await import("../src/structure/readCif");
    const { buildScene, DEFAULT_SPEC } = await import("../src/scene/scene");
    const { renderSvg, DEFAULT_CANVAS, ptPerUnit, layoutAll } = await import("../src/render/svg");
    const { DEFAULT_VIEW } = await import("../src/render/view");
    const s = readCif(readFileSync("examples/olivine-FeMg_COD-1541262.cif", "utf8"));
    const off = renderSvg(buildScene(s, DEFAULT_SPEC), DEFAULT_VIEW);
    expect(off).not.toContain('class="site-label"');
    const scene = buildScene(s, { ...DEFAULT_SPEC, siteLabelPt: 7 });
    const svg = renderSvg(scene, DEFAULT_VIEW);
    const labels = [...svg.matchAll(/<text class="site-label"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)<\/text>/g)];
    // Crowded and covered labels are left out (tests/siteLabels.test.ts).
    expect(labels.length).toBeGreaterThan(20);
    expect(labels.length).toBeLessThanOrEqual(layoutAll(scene, DEFAULT_VIEW, DEFAULT_CANVAS).filter((d) => d.kind === "sphere").length);
    // Shared sites carry their joined label (Fe1/Mg1), as the page names them.
    expect(new Set(labels.map((m) => m[2]))).toEqual(new Set(["Si1", "O1", "O2", "O3", "Fe1/Mg1", "Fe2/Mg2"]));
    expect(Number(labels[0]![1]) * ptPerUnit(DEFAULT_CANVAS)).toBeCloseTo(7, 1);
    const odd = { ...s, sites: s.sites.map((x, k) => (k === 0 ? { ...x, label: "Si<1>&" } : x)) };
    expect(renderSvg(buildScene(odd, { ...DEFAULT_SPEC, siteLabelPt: 7 }), DEFAULT_VIEW)).toContain(">Si&lt;1&gt;&amp;</text>");
  });
});
