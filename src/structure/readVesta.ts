// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

/**
 * VESTA's own files (.vesta) -> Structure, and the look VESTA kept for them (the user's choice, 2026-11-30:
 * structure, look and vectors).
 *
 * The structure: GROUP (number, setting, symbol), SYMOP (every operation as a translation, the rotation's rows and,
 * in a magnetic file, the time reversal; VESTA writes the centring translations out), CELLP (a, b, c, alpha, beta,
 * gamma), STRUC (index, element, label, occupancy, x, y, z, ...; a second line of uncertainties). The operations are
 * checked as a CIF's are (readCif.ts, checkedGroup).
 *
 * Vectors (VECTR: a vector's three components and a flag, then the sites it is attached to), the user's choice of
 * 2026-11-30: in a file VESTA marks MAGNETIC_CRYSTAL each vector is a magnetic moment, its components along the unit
 * vectors of a, b and c in Bohr magnetons, as MOTIF reads an mCIF; it is carried to symmetry-equivalent atoms with
 * the file's operations and time reversal, m' = (time reversal) x det(R) x R m (expand.ts). A vector with a flag
 * other than 0, or attached other than to a whole site, is not read, and the page says so. In a plain CRYSTAL file
 * vectors are not drawn (they may be moments or displacements); the page says so.
 *
 * The look (scene/vestaLook.ts): each element's colour as VESTA had it (ATOMT); radii in proportion to VESTA's, scaled so the
 * atoms keep MOTIF's usual overall size (VESTA's radii are atomic radii, drawn scaled by its own settings); bond rules
 * from SBOND (pair and longest distance; VESTA's shortest distance is not kept). Nothing else of VESTA's drawing
 * (view, polyhedra, bond colours, labels) is read.
 *
 * A .vesta that only points to another file (IMPORT_STRUCTURE) is refused, naming the file to open instead.
 */

import { elementFromLetters } from "./elements";
import { checkedGroup } from "./readCif";
import { formatOperationXyz } from "./symmetry";
import type { Mat3, Site, Structure, SymmetryOperation, Vec3 } from "./types";

export function isVesta(fileName: string): boolean {
  return /\.vesta$/i.test(fileName);
}

/** The file's lines, and the line index of each section name (a line that starts with capitals). */
export function sections(text: string): { lines: string[]; at: (name: string) => number } {
  const lines = text.split(/\r?\n/);
  const index = new Map<string, number>();
  lines.forEach((l, i) => {
    const m = /^([A-Z][A-Z0-9_]+)\b/.exec(l);
    if (m && !index.has(m[1]!)) index.set(m[1]!, i);
  });
  return { lines, at: (name) => index.get(name) ?? -1 };
}

export const numbers = (line: string): number[] => line.trim().split(/\s+/).filter(Boolean).map(Number);

/** The structure in a .vesta file, and notes the page shows (vectors not read, and why). */
export function readVesta(text: string, fileName: string): Structure {
  const { lines, at } = sections(text);
  if (text.trim() === "") throw new Error("This file is empty.");
  if (!/^#VESTA_FORMAT_VERSION/.test(lines[0] ?? "")) throw new Error("This is not a VESTA file (it does not start with #VESTA_FORMAT_VERSION).");
  const imported = at("IMPORT_STRUCTURE");
  if (imported >= 0) {
    const name = (lines[imported + 1] ?? "").trim();
    throw new Error(`This VESTA file does not hold the structure: it points to ${name || "another file"}. Open that file instead.`);
  }
  // An older layout (format version 2, as the Bilbao server writes it) has no CRYSTAL line: a crystal all the same.
  const magnetic = at("MAGNETIC_CRYSTAL") >= 0;
  if (!magnetic && at("CRYSTAL") < 0 && at("STRUC") < 0) throw new Error("This VESTA file holds no crystal (no CRYSTAL, MAGNETIC_CRYSTAL or STRUC section).");
  const notes: string[] = [];
  if (at("ARROW") >= 0) notes.push("This VESTA file's ARROW section (vectors in an older VESTA format) is not read.");

  const titleAt = at("TITLE");
  const title = titleAt >= 0 ? (lines.slice(titleAt + 1).find((l) => l.trim() !== "") ?? "").trim() : "";

  const groupAt = at("GROUP");
  const groupLine = groupAt >= 0 ? (lines[groupAt + 1] ?? "").trim() : "";
  const spaceGroupName = groupLine.split(/\s+/).slice(2).join(" ") || undefined;

  // SYMOP: translation (3), rotation rows (9), time reversal or 1; ends at "-1.0 -1.0 -1.0 ...".
  const symAt = at("SYMOP");
  if (symAt < 0) throw new Error("This VESTA file lists no symmetry operations (SYMOP).");
  const operations: SymmetryOperation[] = [];
  for (let i = symAt + 1; i < lines.length; i++) {
    const v = numbers(lines[i]!);
    if (v.length >= 3 && v[0] === -1 && v[1] === -1 && v[2] === -1) break;
    if (v.length < 12 || v.some((x) => !Number.isFinite(x))) throw new Error(`SYMOP, line ${i + 1}: a symmetry operation needs a translation and a 3 x 3 rotation.`);
    const translation: Vec3 = [v[0]!, v[1]!, v[2]!];
    const rotation: Mat3 = [
      [v[3]!, v[4]!, v[5]!],
      [v[6]!, v[7]!, v[8]!],
      [v[9]!, v[10]!, v[11]!],
    ];
    const reversal = v[12] === -1 ? -1 : 1;
    operations.push({ rotation, translation, xyz: formatOperationXyz(rotation, translation), ...(magnetic ? { timeReversal: reversal as 1 | -1 } : {}) });
  }
  if (operations.length === 0) throw new Error("This VESTA file lists no symmetry operations (SYMOP).");

  const cellAt = at("CELLP");
  const c = cellAt >= 0 ? numbers(lines[cellAt + 1] ?? "") : [];
  if (c.length < 6 || c.slice(0, 6).some((x) => !(x > 0))) throw new Error("This VESTA file has no usable cell (CELLP: a, b, c, alpha, beta, gamma).");
  const cell = { a: c[0]!, b: c[1]!, c: c[2]!, alpha: c[3]!, beta: c[4]!, gamma: c[5]! };

  // STRUC: "index element label occupancy x y z [wyckoff [symmetry]]", then a line of uncertainties; ends at "0 0 0 ...".
  const strucAt = at("STRUC");
  if (strucAt < 0) throw new Error("This VESTA file lists no atoms (STRUC).");
  const sites: (Site & { index: number })[] = [];
  for (let i = strucAt + 1; i < lines.length; i++) {
    const t = lines[i]!.trim().split(/\s+/);
    if (t[0] === "0") break;
    if (t[1] === "Va" || t.length < 7 || !/^\d+$/.test(t[0]!)) continue; // a vacancy, or the uncertainties' line
    const element = elementFromLetters(t[1]!);
    if (!element) throw new Error(`STRUC, site ${t[0]}: "${t[1]}" is not an element.`);
    const occupancy = Number(t[3]);
    const frac: Vec3 = [Number(t[4]), Number(t[5]), Number(t[6])];
    // The occupancy as written, as a CIF's is taken (a refined one can be a little over 1).
    if (!(occupancy > 0) || !Number.isFinite(occupancy) || frac.some((x) => !Number.isFinite(x))) throw new Error(`STRUC, site ${t[0]} (${t[2]}): its occupancy or coordinates cannot be read.`);
    sites.push({ index: Number(t[0]), label: t[2]!, element, frac, occupancy });
  }
  if (sites.length === 0) throw new Error("This VESTA file lists no atoms (STRUC).");

  // VECTR: "id u v w flag", then attachment lines "site 0 0 0 0" until "0 0 0 0 0"; the section ends with another.
  const vectAt = at("VECTR");
  const moments = new Map<number, Vec3>();
  let vectors = 0;
  const skipped: string[] = [];
  if (vectAt >= 0) {
    let i = vectAt + 1;
    while (i < lines.length) {
      const head = numbers(lines[i]!);
      if (head.length === 0 || head[0] === 0) break;
      vectors++;
      const [id, u, v, w, flag] = head as [number, number, number, number, number?];
      const attached: number[][] = [];
      for (i++; i < lines.length; i++) {
        const a = numbers(lines[i]!);
        if (a.length === 0 || a.every((x) => x === 0)) break;
        attached.push(a);
      }
      i++;
      if (!magnetic) continue;
      // A zero vector is no moment (VESTA files list one for non-magnetic sites), not an arrow of no length.
      if (u === 0 && v === 0 && w === 0) continue;
      if ((flag ?? 0) !== 0) {
        skipped.push(`vector ${id} (flag ${flag})`);
        continue;
      }
      for (const a of attached) {
        const site = a[0]!;
        if (site <= 0 || a.slice(1).some((x) => x !== 0) || !sites.some((s) => s.index === site)) {
          skipped.push(`vector ${id} on ${a.join(" ")}`);
          continue;
        }
        if (moments.has(site)) {
          skipped.push(`vector ${id} on site ${site}, which already has one`);
          continue;
        }
        moments.set(site, [u, v, w]);
      }
    }
  }
  if (!magnetic && vectors > 0) notes.push(`This VESTA file is not magnetic (CRYSTAL): its ${vectors} vector${vectors === 1 ? " is" : "s are"} not drawn, as they may be moments or displacements.`);
  if (skipped.length) notes.push(`Not read from VESTA's vectors: ${skipped.slice(0, 6).join("; ")}${skipped.length > 6 ? `; and ${skipped.length - 6} more` : ""}.`);

  return {
    name: title || fileName.replace(/\.vesta$/i, ""),
    cell,
    ...(spaceGroupName ? { spaceGroupName } : {}),
    // VESTA writes every operation, centring included, and its GROUP symbol may be in another setting than the
    // operations (a C2'/m' group written in an I-centred cell): the list is checked, not the symbol's letter.
    operations: checkedGroup(operations),
    sites: sites.map(({ index, ...s }) => (moments.has(index) ? { ...s, moment: moments.get(index)! } : s)),
    magnetic,
    format: "VESTA",
    ...(notes.length ? { notes } : {}),
  };
}
