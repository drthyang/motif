// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

/**
 * The look VESTA kept for a .vesta file's atoms and bonds (the user's choice, 2026-11-30): each element's colour as
 * VESTA had it (ATOMT); radii in proportion to VESTA's, scaled so the atoms keep MOTIF's usual overall size (VESTA's
 * radii are atomic radii, drawn scaled by its own settings); bond rules from SBOND (pair and longest distance; VESTA's
 * shortest distance is not kept). Nothing else of VESTA's drawing is read. The structure: structure/readVesta.ts.
 */

import { elementFromLetters } from "../structure/elements";
import { sections } from "../structure/readVesta";
import type { Structure } from "../structure/types";
import type { BondRule } from "./bonds";
import { defaultRadius } from "./elementStyle";

export interface VestaLook {
  /** Element -> colour "#rrggbb". */
  readonly colours: Readonly<Record<string, string>>;
  /** Element -> radius in angstrom, in proportion to VESTA's, at MOTIF's overall size. */
  readonly radii: Readonly<Record<string, number>>;
  /** VESTA's bond rules (pair and longest distance); empty when it kept none. */
  readonly bonds: readonly BondRule[];
}

export function vestaLook(text: string, structure: Structure): VestaLook {
  const { lines, at } = sections(text);
  const elements = new Set(structure.sites.map((s) => s.element));
  const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("")}`;
  // ATOMT: "index element radius r g b r g b alpha"; ends at "0 0 0 ...".
  const vesta = new Map<string, { radius: number; colour: string }>();
  const atomAt = at("ATOMT");
  if (atomAt >= 0) {
    for (let i = atomAt + 1; i < lines.length; i++) {
      const t = lines[i]!.trim().split(/\s+/);
      if (t[0] === "0" || t.length < 6) break;
      const element = elementFromLetters(t[1]!);
      const [radius, r, g, b] = [Number(t[2]), Number(t[3]), Number(t[4]), Number(t[5])];
      if (element && elements.has(element) && radius > 0 && [r, g, b].every(Number.isFinite)) vesta.set(element, { radius, colour: hex(r, g, b) });
    }
  }
  const colours: Record<string, string> = {};
  const radii: Record<string, number> = {};
  if (vesta.size > 0) {
    // One scale for all, so VESTA's proportions stay: the mean of MOTIF's default over VESTA's, element by element.
    const k = [...vesta].reduce((sum, [el, v]) => sum + defaultRadius(el) / v.radius, 0) / vesta.size;
    for (const [el, v] of vesta) {
      colours[el] = v.colour;
      radii[el] = Math.round(v.radius * k * 100) / 100;
    }
  }
  // SBOND: "index A B min max ..."; ends at "0 0 0 0". A and B are elements (VESTA can also name sites; those are skipped).
  const bonds: BondRule[] = [];
  const bondAt = at("SBOND");
  if (bondAt >= 0) {
    for (let i = bondAt + 1; i < lines.length; i++) {
      const t = lines[i]!.trim().split(/\s+/);
      if (t[0] === "0" || t.length < 5) break;
      const [a, b, max] = [t[1]!, t[2]!, Number(t[4])];
      if (elements.has(a) && elements.has(b) && max > 0.1 && max <= 10 && !bonds.some((x) => (x.centre === a && x.neighbour === b) || (x.centre === b && x.neighbour === a))) {
        bonds.push({ centre: a, neighbour: b, max, complete: true });
      }
    }
  }
  return { colours, radii, bonds };
}

/** What opening a file starts from: VESTA's look for a .vesta file, else nothing (the page's own defaults). */
export function startingLook(text: string, fileName: string, structure: Structure): { looks: Record<string, { colour?: string; radiusText?: string }>; bonds: BondRule[] | null } | null {
  if (!/\.vesta$/i.test(fileName) || structure.format !== "VESTA") return null;
  const look = vestaLook(text, structure);
  const looks: Record<string, { colour?: string; radiusText?: string }> = {};
  for (const [el, colour] of Object.entries(look.colours)) looks[el] = { ...looks[el], colour };
  for (const [el, radius] of Object.entries(look.radii)) looks[el] = { ...looks[el], radiusText: String(radius) };
  return { looks, bonds: look.bonds.length ? [...look.bonds] : null };
}
