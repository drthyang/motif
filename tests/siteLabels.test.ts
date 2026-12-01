// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

// Site labels and sites with their own legend entry (the user's choices, 2026-12-01). The placement is checked by a
// plain comparison of every label with every other label and every atom, which shares no code with the placement.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { layoutAll, renderSvg, siteLabelPlan, DEFAULT_CANVAS, type DrawnSphere } from "../src/render/svg";
import { planSiteLabels, type LabelAtom } from "../src/render/siteLabels";
import { DEFAULT_VIEW } from "../src/render/view";
import { directAxes, directionVector, viewAlong } from "../src/render/camera";
import { buildScene, DEFAULT_SPEC, siteKey, type Look, type SceneSpec } from "../src/scene/scene";
import { suggestBonds } from "../src/scene/autoBonds";
import { withHandMoments } from "../src/structure/handMoments";
import { readCif } from "../src/structure/readCif";
import type { Structure } from "../src/structure/types";

const file = (name: string): Structure => readCif(readFileSync(`examples/${name}`, "utf8"));
const olivine = file("olivine-FeMg_COD-1541262.cif");
const LaMnO3 = file("LaMnO3-orbital-order_COD-1006141.cif");
const scene = (s: Structure, looks: Record<string, Look> = {}, more: Partial<SceneSpec> = {}) => buildScene(s, { ...DEFAULT_SPEC, looks, siteLabelPt: 7, ...more });
const downC = (s: Structure) => viewAlong(directionVector(s.cell, { kind: "uvw", indices: [0, 0, 1] }), directAxes(s.cell)[1]!)!;
const spheresOf = (drawn: readonly { kind: string }[]): DrawnSphere[] => drawn.filter((d): d is DrawnSphere => d.kind === "sphere");
const W = (t: string, size: number): number => 0.6 * size * t.length;

describe("placement", () => {
  for (const [name, s] of [["olivine", olivine], ["LaMnO3", LaMnO3], ["quartz", file("quartz_COD-9009666.cif")], ["NaCl", file("halite-NaCl_COD-9008678.cif")]] as const) {
    for (const down of [false, true]) {
      test(`${name}${down ? " down c" : ""}: no label meets another label or another atom, each is nearest its own atom`, () => {
        const sc = scene(s, {}, { bonds: suggestBonds(s) });
        const view = down ? downC(s) : DEFAULT_VIEW;
        const drawn = layoutAll(sc, view, DEFAULT_CANVAS);
        const atoms = spheresOf(drawn);
        const { placed, covered, crowded } = siteLabelPlan(sc, DEFAULT_CANVAS, drawn)!;
        expect(placed.length).toBeGreaterThan(5);
        expect(placed.length + covered + crowded).toBe(atoms.length);
        placed.forEach((p, i) => {
          expect(p.text).toBe(atoms[p.atom]!.label);
          const far = (a: { x: number; y: number; r: number }): number => Math.hypot(Math.max(p.box.x0 - a.x, 0, a.x - p.box.x1), Math.max(p.box.y0 - a.y, 0, a.y - p.box.y1)) - a.r;
          placed.slice(i + 1).forEach((q) => expect(p.box.x1 <= q.box.x0 || q.box.x1 <= p.box.x0 || p.box.y1 <= q.box.y0 || q.box.y1 <= p.box.y0).toBe(true));
          const own = Math.max(far(atoms[p.atom]!), 0);
          // Any atom as near as its own lies under atoms in front (at most a quarter of it can be seen).
          atoms.forEach((a, j) => {
            if (j === p.atom || far(a) > own) return;
            const fronts = atoms.filter((b) => b.depth > a.depth + 0.0005);
            let seen = 0;
            let n = 0;
            for (let u = -0.95; u <= 0.95; u += 0.1) for (let v = -0.95; v <= 0.95; v += 0.1) if (u * u + v * v <= 0.9) {
              n++;
              if (!fronts.some((b) => Math.hypot(a.x + u * a.r - b.x, a.y + v * a.r - b.y) <= b.r)) seen++;
            }
            expect(seen / n).toBeLessThan(0.32);
          });
        });
      });
    }
  }

  test("an atom straight behind a larger one gets no label; the one in front does", () => {
    const atoms: LabelAtom[] = [{ x: 200, y: 200, r: 20, depth: 0, tag: "A1" }, { x: 200, y: 200, r: 30, depth: 2, tag: "B1" }];
    const plan = planSiteLabels(atoms, 20, 400, 400, W);
    expect(plan.placed.map((p) => p.text)).toEqual(["B1"]);
    expect([plan.covered, plan.crowded]).toEqual([1, 0]);
  });

  test("the upper right is taken when free; a neighbour there moves the label to the upper left", () => {
    const one: LabelAtom = { x: 200, y: 200, r: 20, depth: 1, tag: "A1" };
    expect(planSiteLabels([one], 20, 400, 400, W).placed[0]!.x).toBeGreaterThan(200);
    const other: LabelAtom = { x: 232, y: 180, r: 15, depth: 1 };
    expect(planSiteLabels([one, other], 20, 400, 400, W).placed[0]!.box.x1).toBeLessThan(200);
  });

  test("with no free spot the label is left out and counted, never drawn over another", () => {
    const ring: LabelAtom[] = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ x: 200 + 40 * Math.cos((k * Math.PI) / 4), y: 200 + 40 * Math.sin((k * Math.PI) / 4), r: 18, depth: 1 }));
    const plan = planSiteLabels([{ x: 200, y: 200, r: 15, depth: 1, tag: "A1" }, ...ring], 20, 400, 400, W);
    expect([plan.placed.length, plan.covered, plan.crowded]).toEqual([0, 0, 1]);
  });

  test("two labels that would meet: the second takes a spot clear of the first, also clear of other text", () => {
    // B's label has no room on its right (the edge), and its upper left is where A's label is.
    const [A, B]: LabelAtom[] = [{ x: 100, y: 200, r: 10, depth: 1, tag: "ABCDEFGHIJ" }, { x: 310, y: 200, r: 10, depth: 1, tag: "KLMNOPQRST" }];
    const meet = (p: { x0: number; x1: number; y0: number; y1: number }, q: typeof p) => p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1;
    const [a, b] = planSiteLabels([A!, B!], 20, 320, 400, W).placed.map((p) => p.box);
    expect(meet(a!, b!)).toBe(false);
    expect(a!.x0).toBeGreaterThan(100);
    const angle = { x0: 105, x1: 180, y0: 175, y1: 200 };
    expect(meet(planSiteLabels([A!], 20, 320, 400, W, [angle]).placed[0]!.box, angle)).toBe(false);
  });

  test("a label never runs past the edge of the structure's space", () => {
    const plan = planSiteLabels([{ x: 390, y: 10, r: 8, depth: 0, tag: "Fe1/Mg1" }], 20, 400, 400, W);
    const b = plan.placed[0]!.box;
    expect(b.x1).toBeLessThanOrEqual(400);
    expect(b.y0).toBeGreaterThanOrEqual(0);
  });

  test("labels turned off for a site: its atoms get none, the others keep theirs", () => {
    const texts = new Set(siteLabelPlan(scene(olivine, { [siteKey("O1")]: { tagged: false } }), DEFAULT_CANVAS, layoutAll(scene(olivine, { [siteKey("O1")]: { tagged: false } }), DEFAULT_VIEW, DEFAULT_CANVAS))!.placed.map((p) => p.text));
    expect(texts.has("O1")).toBe(false);
    expect(texts.has("O2")).toBe(true);
  });
});

describe("a site with its own legend entry", () => {
  const look = { own: true, name: "O apical", colour: "#2e8b57", radius: 0.4 };

  test("only that site's atoms change: LaMnO3's O1 (y ≠ 0 plane z = 1/4, 3/4), by their coordinates", () => {
    const sc = scene(LaMnO3, { [siteKey("O1")]: look });
    for (const s of sc.spheres) {
      const style = sc.styles[s.style]!;
      const isO1 = s.species === "O" && Math.abs((((s.frac![2]! % 1) + 1) % 1) - 0.25) % 0.5 < 1e-6;
      expect([s.label, style.colour === "#2e8b57", style.radius === 0.4, s.tag === "O apical"]).toEqual([isO1 ? "O1" : s.label, isO1, isO1, isO1]);
      expect(s.label === "O1").toBe(isO1);
    }
  });

  test("the legend lists it on its own, with its name and look; the other oxygens keep theirs", () => {
    const sc = scene(LaMnO3, { [siteKey("O1")]: look });
    expect(sc.legend.map((e) => e.name)).toEqual(["La", "Mn", "O apical", "O"]);
    expect(sc.styles[sc.legend[2]!.style]!.colour).toBe("#2e8b57");
    expect(renderSvg(sc, DEFAULT_VIEW)).toMatch(/<text class="legend"[^>]*>O apical</);
  });

  test("unchanged, it has its element's colour and size and the file's label as its name", () => {
    const plain = scene(LaMnO3);
    const sc = scene(LaMnO3, { [siteKey("O1")]: { own: true } });
    const [o, o1] = [plain.styles["O"]!, sc.styles[siteKey("O1")]!];
    expect([o1.colour, o1.radius, o1.name]).toEqual([o.colour, o.radius, "O1"]);
  });

  test("switched off again, its look is kept but not used: the figure is the plain one", () => {
    expect(renderSvg(scene(LaMnO3, { [siteKey("O1")]: { ...look, own: false } }), DEFAULT_VIEW)).toBe(renderSvg(scene(LaMnO3), DEFAULT_VIEW));
  });

  test("two sites given one name share an entry only when they look the same", () => {
    const named = (a: string, b: string) => scene(LaMnO3, { [siteKey("O1")]: { own: true, name: "Ox", colour: a }, [siteKey("O2")]: { own: true, name: "Ox", colour: b } }).legend.map((e) => e.name);
    expect(named("#ff0000", "#ff0000")).toEqual(["La", "Mn", "Ox"]);
    expect(named("#ff0000", "#0000ff")).toEqual(["La", "Mn", "Ox", "Ox"]);
  });

  test("a site renamed to its element's name, looking the same, joins the element's entry", () => {
    expect(scene(LaMnO3, { [siteKey("O1")]: { own: true, name: "O" } }).legend.map((e) => e.name)).toEqual(["La", "Mn", "O"]);
  });

  test("a shared site keeps its elements' colours and its wedges; its name and size are its own", () => {
    const sc = scene(olivine, { [siteKey("Fe1/Mg1")]: { own: true, name: "M1", colour: "#000000", radius: 0.5 } });
    const plain = scene(olivine);
    const m1 = sc.spheres.find((s) => s.label === "Fe1/Mg1")!;
    const was = plain.spheres.find((s) => s.label === "Fe1/Mg1")!;
    expect(sc.styles[m1.style]!.wedges).toEqual(plain.styles[was.style]!.wedges);
    expect([sc.styles[m1.style]!.name, sc.styles[m1.style]!.radius, m1.tag]).toEqual(["M1", 0.5, "M1"]);
    expect(sc.legend.map((e) => e.name)).toContain("M1");
    expect(sc.legend.map((e) => e.name)).toContain("Fe/Mg");
  });

  test("a site's polyhedra take its colour", () => {
    const bonds = [{ centre: "Mn", neighbour: "O", max: 2.4, complete: false, polyhedra: true }];
    const sc = scene(LaMnO3, { [siteKey("Mn1")]: { own: true, colour: "#123456" } }, { bonds });
    expect(sc.polyhedra!.length).toBeGreaterThan(0);
    expect(new Set(sc.polyhedra!.map((p) => p.colour))).toEqual(new Set(["#123456"]));
  });

  test("a shared site keeps its label when moments are added by hand", () => {
    const withMoments = withHandMoments(olivine, [{ element: "Fe", size: 2, along: [0, 0, 1] }]).structure;
    expect(new Set(scene(withMoments).spheres.map((s) => s.label))).toEqual(new Set(scene(olivine).spheres.map((s) => s.label)));
  });
});
