// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

/**
 * A MOTIF project (.motif), the user's choice of 2026-11-30: one self-contained file holding the structure file
 * itself (its name and text) and every choice made on the page for it, so it opens the same on any computer, without
 * the original file. Saved as a download, opened with Open file or by dropping it, like any structure file.
 *
 * The file is JSON: {"motif": "project", "version": 1, "file": {name, text}, "fold", "state": {...}}. The state is
 * the page's own (App.tsx): the saved settings (every Visual and Layout knob), and what belongs to this structure:
 * element looks, bond, angle and orbital rules, moments added by hand, distortion modes, cells, view, zoom, journal.
 * A file of a later version is refused rather than half read.
 */

export const PROJECT_VERSION = 1;

export interface ProjectState {
  /** The saved settings, setting name -> value, as the page keeps them (settings.ts). */
  readonly settings: Readonly<Record<string, unknown>>;
  readonly looks: Readonly<Record<string, unknown>>;
  readonly bondRules: readonly unknown[];
  readonly angleRules: readonly unknown[];
  readonly orbitalRules: readonly unknown[];
  readonly momentRules: readonly unknown[] | null;
  readonly showMoments: boolean;
  readonly showDisplacements: boolean;
  readonly modesOn: readonly boolean[];
  readonly arrowStyleChoice: string | null;
  readonly rangeText: readonly string[];
  /** The view's rotation matrix, rows. */
  readonly view: readonly (readonly number[])[];
  readonly upAxis: number;
  readonly zoom: { readonly factor: number; readonly x: number; readonly y: number };
  readonly journalChoice: string;
  readonly journalPart: string;
}

export interface Project {
  readonly file: { readonly name: string; readonly text: string };
  /** An RMC configuration folded into one cell (else opened as its supercell). */
  readonly fold: boolean;
  readonly state: ProjectState;
}

/** A project's file name for a structure file's: "olivine.cif" -> "olivine.motif". */
export function projectFileName(structureFile: string): string {
  return `${structureFile.replace(/\.[^.]+$/, "") || "motif"}.motif`;
}

export function projectText(project: Project): string {
  return `${JSON.stringify({ motif: "project", version: PROJECT_VERSION, ...project })}\n`;
}

/** Whether a file is a MOTIF project (by its name, or by its start for a file renamed). */
export function isProject(fileName: string, text: string): boolean {
  return /\.motif$/i.test(fileName) || /^\s*\{\s*"motif"\s*:\s*"project"/.test(text.slice(0, 64));
}

/** A project from the text of a file. Throws a plain-language Error when it is not one this page can open. */
export function readProject(text: string): Project {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error("This is not a MOTIF project (it is not JSON).");
  }
  if (typeof d !== "object" || d === null || d["motif"] !== "project") throw new Error("This is not a MOTIF project.");
  if (typeof d["version"] !== "number" || d["version"] > PROJECT_VERSION) throw new Error(`This project was saved by a newer MOTIF (format ${String(d["version"])}); this page reads format ${PROJECT_VERSION}.`);
  const file = d["file"] as { name?: unknown; text?: unknown } | undefined;
  if (!file || typeof file.name !== "string" || typeof file.text !== "string" || file.text === "") throw new Error("This project holds no structure file.");
  const s = d["state"] as Record<string, unknown> | undefined;
  if (typeof s !== "object" || s === null) throw new Error("This project holds no state.");
  const obj = (v: unknown) => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const view = arr(s["view"]);
  const goodView = view.length === 3 && view.every((r) => Array.isArray(r) && r.length === 3 && r.every((x) => typeof x === "number" && Number.isFinite(x)));
  const zoom = obj(s["zoom"]);
  const range = arr(s["rangeText"]);
  return {
    file: { name: file.name, text: file.text },
    fold: d["fold"] === true,
    state: {
      settings: obj(s["settings"]),
      looks: obj(s["looks"]),
      bondRules: arr(s["bondRules"]),
      angleRules: arr(s["angleRules"]),
      orbitalRules: arr(s["orbitalRules"]),
      momentRules: Array.isArray(s["momentRules"]) ? (s["momentRules"] as unknown[]) : null,
      showMoments: s["showMoments"] !== false,
      showDisplacements: s["showDisplacements"] !== false,
      modesOn: arr(s["modesOn"]).map((x) => x !== false),
      arrowStyleChoice: s["arrowStyleChoice"] === "moment" || s["arrowStyleChoice"] === "displacement" ? (s["arrowStyleChoice"] as string) : null,
      rangeText: range.length === 6 && range.every((x) => typeof x === "string") ? (range as string[]) : ["0", "0", "0", "1", "1", "1"],
      view: goodView ? (view as number[][]) : [],
      upAxis: [0, 1, 2].includes(s["upAxis"] as number) ? (s["upAxis"] as number) : 2,
      zoom: [zoom["factor"], zoom["x"], zoom["y"]].every((x) => typeof x === "number" && Number.isFinite(x)) && (zoom["factor"] as number) > 0 ? { factor: zoom["factor"] as number, x: zoom["x"] as number, y: zoom["y"] as number } : { factor: 1, x: 0, y: 0 },
      journalChoice: typeof s["journalChoice"] === "string" ? (s["journalChoice"] as string) : "",
      journalPart: typeof s["journalPart"] === "string" ? (s["journalPart"] as string) : "1",
    },
  };
}
