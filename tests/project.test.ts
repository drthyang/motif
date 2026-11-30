// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

// MOTIF projects (.motif, src/ui/project.ts): written and read back unchanged, other files refused plainly. That a
// project reopens to the same figure, byte for byte, is checked in the browser (scripts/browser_check.cjs).

import { describe, expect, it } from "vitest";
import { isProject, projectFileName, projectText, readProject, type Project } from "../src/ui/project";

const project: Project = {
  file: { name: "olivine.cif", text: "data_olivine\n_cell_length_a 4.8\n" },
  fold: false,
  state: {
    settings: { atomMaterial: "glass", showWholeCell: true, canvasSize: ["8.6", "6.45"] },
    looks: { Fe: { colour: "#112233" } },
    bondRules: [{ centre: "Si", neighbour: "O", max: 1.7, maxText: "1.7", complete: false }],
    angleRules: [],
    orbitalRules: [],
    momentRules: null,
    showMoments: true,
    showDisplacements: true,
    modesOn: [],
    arrowStyleChoice: null,
    rangeText: ["0", "0", "-0.06", "2", "2", "0.06"],
    view: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    upAxis: 2,
    zoom: { factor: 1.5, x: 10, y: -4 },
    journalChoice: "aps-1",
    journalPart: "1",
  },
};

describe("a MOTIF project", () => {
  it("is written and read back unchanged", () => {
    const text = projectText(project);
    expect(JSON.parse(text)).toMatchObject({ motif: "project", version: 1 });
    expect(readProject(text)).toEqual(project);
    expect(isProject("anything.motif", "")).toBe(true);
    expect(isProject("renamed.txt", text)).toBe(true);
    expect(isProject("olivine.cif", "data_olivine")).toBe(false);
    expect(projectFileName("olivine-FeMg_COD-1541262.cif")).toBe("olivine-FeMg_COD-1541262.motif");
  });

  it("other files, newer versions and empty projects are refused in plain words", () => {
    expect(() => readProject("data_x")).toThrow(/not JSON/);
    expect(() => readProject('{"motif":"settings"}')).toThrow(/not a MOTIF project/);
    expect(() => readProject(projectText(project).replace('"version":1', '"version":9'))).toThrow(/newer MOTIF \(format 9\)/);
    expect(() => readProject(JSON.stringify({ motif: "project", version: 1, file: { name: "x.cif", text: "" }, state: {} }))).toThrow(/no structure file/);
  });

  it("missing or malformed parts fall back to the defaults rather than break the page", () => {
    const p = readProject(JSON.stringify({ motif: "project", version: 1, file: { name: "x.cif", text: "data_x" }, state: { view: [[1, 2]], zoom: { factor: -1 }, rangeText: [1, 2], upAxis: 7 } }));
    expect([p.state.view, p.state.zoom, p.state.rangeText, p.state.upAxis]).toEqual([[], { factor: 1, x: 0, y: 0 }, ["0", "0", "0", "1", "1", "1"], 2]);
  });
});
