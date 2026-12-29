// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

// VESTA files (.vesta): the structure as its CIF or mCIF gives it, moments read as the user chose (2026-11-30), and
// VESTA's look (src/structure/readVesta.ts, src/scene/vestaLook.ts). The fixtures are written for MOTIF in VESTA's
// own layout from the published or hand-written files in examples/. The reader was also run, locally only, on the
// user's own VESTA files (never in the repo): every file that holds a structure read, and those with a CIF beside
// them gave the same atoms.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expandToUnitCell } from "../src/structure/expand";
import { FILE_TYPES, readStructure } from "../src/structure/readStructure";
import { readVesta } from "../src/structure/readVesta";
import { momentToCartesian } from "../src/scene/scene";
import { vestaLook } from "../src/scene/vestaLook";
import { defaultRadius } from "../src/scene/elementStyle";
import type { Structure } from "../src/structure/types";

const read = (path: string) => readFileSync(path, "utf8");
const wrap = (x: number) => ((x % 1) + 1) % 1;
const near = (p: readonly number[], q: readonly number[]) => p.every((x, i) => Math.min(Math.abs(wrap(x) - wrap(q[i]!)), 1 - Math.abs(wrap(x) - wrap(q[i]!))) < 1e-4);

/** Every atom of the unit cell of `a` is in `b`, with the same species and (if any) the same moment in angstrom axes. */
function sameCell(a: Structure, b: Structure): { atoms: number; moments: number } {
  const [ca, cb] = [expandToUnitCell(a).atoms, expandToUnitCell(b).atoms];
  expect(ca.length).toBe(cb.length);
  let moments = 0;
  for (const x of ca) {
    const y = cb.find((z) => z.species === x.species && near(z.frac, x.frac));
    expect(y, `${x.label} at ${x.frac.join(" ")}`).toBeDefined();
    if (x.moment || y!.moment) {
      const [mx, my] = [momentToCartesian(a, x.moment!), momentToCartesian(b, y!.moment!)];
      mx.forEach((v, i) => expect(v).toBeCloseTo(my[i]!, 9));
      moments++;
    }
  }
  return { atoms: ca.length, moments };
}

describe("VESTA files", () => {
  it("are offered by Open file", () => {
    expect(FILE_TYPES.split(",")).toContain(".vesta");
  });

  it("a magnetic one gives the atoms and moments its mCIF gives: components along a, b, c in μB, carried with time reversal", () => {
    const vesta = readStructure(read("tests/fixtures/vesta/MnF2-magnetic.vesta"), "MnF2-magnetic.vesta");
    const mcif = readStructure(read("examples/MnF2-antiferromagnet_handwritten.mcif"), "MnF2.mcif");
    expect([vesta.format, vesta.magnetic, vesta.operations.length, vesta.spaceGroupName]).toEqual(["VESTA", true, 16, "P4_2'/mnm'"]);
    expect(sameCell(vesta, mcif)).toEqual({ atoms: 6, moments: 2 });
    // The two Mn of the cell carry opposite moments along c (the antiferromagnet).
    const mn = expandToUnitCell(vesta).atoms.filter((x) => x.species === "Mn").map((x) => x.moment![2]);
    expect(mn.sort()).toEqual([-5, 5]);
  });

  it("a plain one gives the atoms its CIF gives; its vectors are not drawn, and the page says so", () => {
    const vesta = readStructure(read("tests/fixtures/vesta/olivine-crystal.vesta"), "olivine-crystal.vesta");
    const cif = readStructure(read("examples/olivine-FeMg_COD-1541262.cif"), "olivine.cif");
    expect(vesta.magnetic).toBe(false);
    expect(sameCell(vesta, cif).moments).toBe(0);
    expect(vesta.notes).toEqual(["This VESTA file is not magnetic (CRYSTAL): its 1 vector is not drawn, as they may be moments or displacements."]);
  });

  it("its look: VESTA's colours, its radii in proportion at MOTIF's size, its bond rules", () => {
    const text = read("tests/fixtures/vesta/olivine-crystal.vesta");
    const look = vestaLook(text, readVesta(text, "olivine-crystal.vesta"));
    expect(look.colours).toEqual({ Fe: "#b57100", Mg: "#fb7b15", Si: "#0000ff", O: "#ff0303" });
    // One scale for all: VESTA's proportions kept (to the rounding), the mean of MOTIF's sizes kept.
    expect(look.radii.Mg! / look.radii.Si!).toBeCloseTo(1.6 / 1.18, 1);
    const k = ["Fe", "Mg", "Si", "O"].reduce((s, el, i) => s + defaultRadius(el) / [1.26, 1.6, 1.18, 0.74][i]!, 0) / 4;
    expect(look.radii.O).toBeCloseTo(0.74 * k, 2);
    expect(look.bonds).toEqual([{ centre: "Si", neighbour: "O", max: 1.7, complete: true }]);
  });

  it("a file that only points to another is refused, naming it; an empty file says so", () => {
    expect(() => readStructure("#VESTA_FORMAT_VERSION 3.1.9\n\nCRYSTAL\nTITLE\nx\n\nIMPORT_STRUCTURE\nmodel_1.mcif\n", "x.vesta")).toThrow(/points to model_1\.mcif\. Open that file instead/);
    expect(() => readStructure("", "x.vesta")).toThrow(/empty/);
  });

  const small = (kind: string, symop: string, extra = "", occupancy = "1.0000") => `#VESTA_FORMAT_VERSION 3.5.4

${kind}
TITLE
t
GROUP
1 1 P 1
SYMOP
${symop}
 -1.0 -1.0 -1.0  0 0 0  0 0 0  0 0 0
CELLP
  4.000000   4.000000   4.000000  90.000000  90.000000  90.000000
  0 0 0 0 0 0
STRUC
  1 Fe        Fe1  ${occupancy}   0.000000   0.000000   0.000000    1a       1
                            0.000000   0.000000   0.000000  0.00
  0 0 0 0 0 0 0
${extra}`;
  const identity = " 0.000000  0.000000  0.000000  1  0  0   0  1  0   0  0  1   1";

  it("vectors with another flag, or not on a whole site, are not read, and the page says which", () => {
    const flagged = readVesta(small("MAGNETIC_CRYSTAL", identity, "VECTR\n   1   1.0 0.0 0.0 1\n    1   0    0    0    0\n 0 0 0 0 0\n 0 0 0 0 0\n"), "x.vesta");
    expect(flagged.sites[0]!.moment).toBeUndefined();
    expect(flagged.notes![0]).toMatch(/vector 1 \(flag 1\)/);
    const partial = readVesta(small("MAGNETIC_CRYSTAL", identity, "VECTR\n   1   1.0 0.0 0.0 0\n    1   1    0    0    0\n 0 0 0 0 0\n 0 0 0 0 0\n"), "x.vesta");
    expect(partial.sites[0]!.moment).toBeUndefined();
    expect(partial.notes![0]).toMatch(/vector 1 on 1 1 0 0 0/);
    const whole = readVesta(small("MAGNETIC_CRYSTAL", identity, "VECTR\n   1   1.5 0.0 0.0 0\n    1   0    0    0    0\n 0 0 0 0 0\n 0 0 0 0 0\n"), "x.vesta");
    expect(whole.sites[0]!.moment).toEqual([1.5, 0, 0]);
    const zero = readVesta(small("MAGNETIC_CRYSTAL", identity, "VECTR\n   1   0.0 0.0 0.0 0\n    1   0    0    0    0\n 0 0 0 0 0\n 0 0 0 0 0\n"), "x.vesta");
    expect([zero.sites[0]!.moment, zero.notes]).toEqual([undefined, undefined]);
  });

  it("the older layout (format 2, no CRYSTAL line, 12 numbers an operation) reads, its ARROW section noted", () => {
    const old = readVesta(small("", " 0.000000  0.000000  0.000000  1  0  0   0  1  0   0  0  1", "ARROW\n 1 0 0 1\n").replace("3.5.4", "2"), "x.vesta");
    expect([old.magnetic, old.operations.length]).toEqual([false, 1]);
    expect(old.notes).toEqual(["This VESTA file's ARROW section (vectors in an older VESTA format) is not read."]);
  });

  it("leaves out a vacancy (Va), which is not vanadium", () => {
    const mixed = small("CRYSTAL", identity, "", "0.5500").replace("  0 0 0 0 0 0 0\n", "  2 Va        Va1  0.4500   0.000000   0.000000   0.000000    1a       1\n                            0.000000   0.000000   0.000000  0.00\n  0 0 0 0 0 0 0\n");
    expect(readVesta(mixed, "x.vesta").sites.map((s) => [s.element, s.occupancy])).toEqual([["Fe", 0.55]]);
  });

  it("takes an occupancy as written, and the listed operations over the symbol's setting", () => {
    expect(readVesta(small("CRYSTAL", identity, "", "1.0250"), "x.vesta").sites[0]!.occupancy).toBe(1.025);
    // A C-centred symbol over operations written in an I-centred cell (as VESTA writes some magnetic groups).
    const ops = `${identity}\n 0.500000  0.500000  0.500000  1  0  0   0  1  0   0  0  1   1`;
    expect(readVesta(small("CRYSTAL", ops).replace("1 1 P 1", "12 62 C2'/m'"), "x.vesta").operations.length).toBe(2);
    // An incomplete group is still refused.
    expect(() => readVesta(small("CRYSTAL", `${identity}\n 0.000000  0.000000  0.000000  0 -1  0   1 -1  0   0  0  1   1`), "x.vesta")).toThrow(/not a complete group/);
  });
});
