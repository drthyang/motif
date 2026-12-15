# MOTIF handoff (2026-12-01, end of day)

For the next session, on any computer. Read `CLAUDE.md` first: it has the working rules and the decisions
already taken by the user. This note is the state of play. docs/CONVENTIONS.md lists every convention.

## Start

```sh
git clone git@github.com:drthyang/motif.git && cd motif   # or: git pull
npm ci
npm run dev -- --port 5183      # http://localhost:5183/
npx tsc -b && npx vitest run    # 471 tests, under ten seconds
```

Browser check (Playwright; needs a `playwright-core` from any local project, no browser download):

```sh
PLAYWRIGHT=/path/to/node_modules/playwright-core node scripts/browser_check.cjs
```

It must end with `all browser checks passed` (CI runs it in Firefox; green on 2026-11-30, at 871c06f). It relies on the
`data-testid`s, `.figure-wrap`, `[data-testid=layer-structure]`, `[data-testid=layer-band]` and the tabs
`tab-info|structure|visual|layout|assistant`. It opens olivine through the file input, and since 2026-11-24 also
opens every feature example, turns and zooms it, and fails on any console error.

The assistant's trial on a local model (no paid API; Ollama or LM Studio must be running):

```sh
PLAYWRIGHT=/path/to/playwright-core node scripts/assistant_trial.cjs gemma4:26b
TRANSPORT=lmstudio PLAYWRIGHT=... node scripts/assistant_trial.cjs google/gemma-4-26b-a4b-qat   # LM Studio: lms server start --cors
ONLY=5 CASE_S=300 ...   # one request, a longer limit
SET=round2 | SET=answers | SET=angles ...   # the other case sets (see the script's header)
```

Do not edit the page's code while a trial runs: the dev server reloads the page under test and spoils the request.

## What MOTIF is now

A browser-only tool for vector figures of crystal structures. The user said on 2026-11-23 that the app is
in good shape. Every step of the table in docs/CONVENTIONS.md is done.

- Reads CIF, magnetic CIF, ISODISTORT CIFs (distortion modes) and RMCProfile `.rmc6f` configurations
  (whole supercell as P1, or folded into one cell with each site the plain average of its copies).
- Orbitals (s, p, d, f) on the atoms of a chosen species, as smooth see-through isosurfaces. Since commit
  9e32821 orbitals and atoms cut through one another as true 3D solids: where a lobe passes in front of an
  atom's surface, the edge is traced from the exact orbital (not its mesh) and drawn as a smooth curve. Since
  1cd3e18 the page draws the structure without its orbitals while the view moves (atoms, bonds and cell in
  place); they come back once the view is still and are in every saved figure. The coarse-grid draft is no
  longer used by the page, and orbitals no longer count towards the GPU preview. Since f239ef1 an orbital's local z can come from each atom's own bonds
  ("longest bond to" a species, or "line through two" atoms of it), so an orbital order shows. Details and
  checks in docs/CONVENTIONS.md, "Orbitals".
- Coordination polyhedra (e016d7f, docs/CONVENTIONS.md "Coordination polyhedra"), the user's choices of
  2026-11-24: from a bond rule ("Polyhedra round X"); glass by default, solid or line art; each drawn as one unit
  at its centre's depth (exact clipping through atoms other than its corners may come later); a shared site coloured by its elements mixed by
  occupancy. Since acb71ee a corner atom is cut exactly where it meets the faces (drawn whole before its
  polyhedra, then again after them, cut to the part in front), checked by ray casting. Checked against gemmi
  counts and distances (`tests/polyhedra.test.ts`). The GPU preview leaves them
  out while the view moves.
- SVG is the source of truth; PNG is drawn from the same SVG. Three parts: `src/structure` (file to
  atoms), `src/scene` (what is shown, plain data), `src/render` (scene + view to SVG), plus `src/preview`
  (GPU drawing while a large structure moves) and `src/ui`.
- The page: header with the name MOTIF and the page-colour dot; five tabs: Info, Structure (what is drawn), Visual (how it
  looks), Layout (canvas, view, saved settings), Assistant; one text scale (12/13/14/15 px); labels in one column.
- Formats (2026-11-23/24): CIF, mCIF, ISODISTORT, RMCProfile, VASP POSCAR/CONTCAR, XYZ and extended XYZ, SHELX
  .res/.ins, PDB, Quantum ESPRESSO input (ibrav 0), CASTEP .cell, FHI-aims geometry.in, XSF; each checked against
  the CIF reading of the same crystal (`tests/formats.test.ts`). The format shows over the figure, top left; an
  RMC file opens as its supercell with a Supercell | Fold switch there. Since 2026-11-30 also VESTA's `.vesta`
  (e344c0b) and MOTIF's own projects, `.motif` (959f82d); see "State on 2026-12-01".
- Assistant (2026-11-24, docs/CONVENTIONS.md "Assistant"): look and layout only; Claude, OpenAI or Gemini with
  the user's key, or a local model. Tried on the user's seven local models: the six of 25B and more pass 10 of 10;
  a 4B model 7 of 10. gemma4:26b (Ollama) and gemma-4-26b-a4b-qat (LM Studio) are accurate and take seconds.
  Since 661f335 it is talked to in a drawer at the foot of the side panel (under every tab but Assistant; shut,
  a one-line bar) as well as in the Assistant tab, which keeps the setup; both show one conversation
  (`src/ui/useAssistant.ts`). Nothing is drawn over the figure: the chatbox over its lower right corner (f8b5708)
  was removed because it covered the figure, and the user settled on drawer plus tab. OpenAI and Gemini go through one Chat Completions translation
  (`src/agent/openaiCompatible.ts`, Gemini at its OpenAI-compatible address); checked with unit tests and a
  stand-in Gemini server in the page, not yet against the real services.
- Also since 2026-11-23: rulers beside the figure (cm/in switch where they meet), journal templates chosen as
  publisher › journal › column › width (full, 1/2, 1/3, 1/4), phone and tablet gestures, default colours Se
  orange and Ga mauve.
- Defaults (the user's): a Nature single column, 89 mm, 4:3; Open Sans; text 7 pt, with the legend and
  axes in proportion to it; displacement arrows green, 1.5 A; moment arrows with the tail 80 % of the head
  side; up to 100,000 atoms (500,000 in an RMCProfile configuration).
- Journal templates (Layout tab, Canvas): widths and text sizes for Nature, Science, Physical Review and ACS
  (commit 83550d6), and Nature Communications, Nature Materials, RSC, Elsevier, J. Phys.: Condens. Matter and
  American Mineralogist (ef9dde5), and the IUCr journals (45579c5, one column, capitals 2 mm), each from the
  publisher's own page; sources in `src/ui/journals.ts`. Since 2026-11-28 the whole Science family, Science Advances
  included (76a039e), and every Physical Review journal, with a column of 8.6 cm (ea08e5e), each on the rules the
  user provided. Wiley's journals are not included: their pages refuse automated access.
- After a turn by dragging the figure keeps its scale (664d6e8).
- Tab icon (bf6bd71, the user's choice from four M+T monograms): an M and a T sharing a stem, slanted 12°, a
  heavy fused grotesque drawn from scratch; ink on a light tab bar, white on a dark one. `public/favicon.svg`,
  with PNG, ICO and Apple touch icon copies on a white tile for Safari (e084351).
  MTF as a name or monogram was considered and dropped (it reads as "male-to-female", and in imaging as
  "modulation transfer function").
- Page colour: a small dot at the right of the header, left of Open file…, opens six accents (Lemon, the default,
  Marigold, Apricot, Mint, Sky, Lilac), for the page only, never the figures; kept in this browser
  (`src/ui/ThemeCue.tsx`, `src/ui/theme.ts`). It was a Layout section (1c365d6) until the user said it is not about
  the figure's layout, then a dot beside the word mark (cb9f2f4), then at the right (83562f4). The user had found Lemon
  close to the MFA Boston website's yellow (#ffff5a); after mock views of the six they kept Lemon as the default
  and asked for a choice. The assistant drawer's header bar takes the accent; its conversation and input are plain
  white (06915a4, after a pale-yellow tint in 7bfc9ae and an all-yellow drawer in 4927e65).
- Opening any file blanked the page in newer browsers, fixed in 1cd3e18: the Assistant tab's scroll effect
  returned the promise that `scrollIntoView` now gives, and React took it for a clean-up; it now returns nothing.

## Documentation

- `README.md` is short (commit f50385c): what MOTIF does, a link to the app, figures in `docs/media/` (a screenshot of the whole app on top (the coordination-polyhedra example, since 2026-11-26), a gallery of six in two columns (orbital order, magnetic, distortion, RMC, quartz in metal and in glass), a screenshot of the journal panel (MnF₂, since 2026-11-26; the orbital example is shown once, in the gallery, the user's wish);
  MOTIF's own output), status and licence. No installation section, by the user's wish.
- `docs/CONVENTIONS.md` holds what the long README used to: every convention with its date, grouped by topic,
  how each part is checked, the table of steps, and how to build and test. Record a new convention there.
- Since 2026-11-23 writing and building are done by separate sessions: the writing session owns `README.md`,
  `docs/CONVENTIONS.md`, `docs/HANDOFF.md` and `examples/README.md`; the building session owns the code and
  the example data, and may add a line to `docs/CONVENTIONS.md` when it records a convention.
- The app is live at `https://drthyang.github.io/motif/` since 2026-11-26: the repo was made public, GitHub Pages
  deploys from main (`.github/workflows/pages.yml`), the README badge says "app: live". v0.1.0 is tagged.
- Five feature examples (commits 6547441, 2329288, f239ef1 and e016d7f): coordination polyhedra, magnetic
  structure, distortion mode, orbital order and an RMC configuration (opened as its supercell), listed in `examples/features.json` and described in
  `examples/README.md`; the format is in docs/CONVENTIONS.md. The first is one MnO2 layer of LaMnO3 (COD 1006141)
  seen down c with its MnO6 octahedra, tilted and stretched by Jahn–Teller: the user's choice (8ed3cbd) after cubic
  SrTiO3 (e016d7f) had replaced quartz ("atomic structure") the same day, 2026-11-24. The distortion mode is SrTiO3 I4/mcm (COD 2310687,
  the octahedra turned about c, the user's choice), seen down c. The orbital order is LaMnO3 (COD 1006141): Mn
  dz² along each Mn's long bond, O pz along each Mn–O–Mn line (the user's choice). The RMC file
  `examples/SrTiO3-supercell_generated.rmc6f` is generated for MOTIF by `scripts/make_rmc_example.py`, not a
  fit to data. Since ed88c53 the page offers only these five (numbered cards on the
  start page, and the Examples menu); the other files in `examples/` stay because the tests use them. A Close
  button returns to the start page.

## State on 2026-12-01

main is 7714a3b (PRs #1 to #3 of 2026-12-01 merged on top of the site labels and canvas edge). MOTIF's CI runs only
on a push to main, so a PR is checked locally (tsc, vitest, `scripts/browser_check.cjs`) and the checks are stated in
it; look at main's latest run.

- **The user's answers of 2026-12-01** to the six open questions, all closed:
  - footer: "AGPL-3.0 or later" (PR #1);
  - Reviews of Modern Physics: in the APS template, with the APS column widths; "RMP" finds it (PR #1);
  - GitHub Release for v0.1.0: published by the hub (notes only);
  - assistant width drift: enforced in code (PR #2). The page assistant's use_journal keeps the figure's own share of
    the column (full, or one asked for earlier) unless the person's message asks for a share; a share the model picks
    unasked is set back and the model is told. The MCP server has no user message and is unchanged;
  - a CIF whose space-group letter disagrees with the centring in its listed operations: read with the listed
    operations and one line on the page naming the mismatch, both ways; R is not compared (PR #3; it was refused
    before);
  - a .vesta that only points to a separate CIF or mCIF (IMPORT_STRUCTURE): **dropped**; the refusal that names the
    file to open stays. Such files are written by VESTA's "Link" import or by another program; the user's own are all
    format 3.1.9 and carry no atoms, no vectors and no colours, only bond rules, beside the CIF or mCIF they name. A
    .vesta with moments embeds STRUC and VECTR and was already read (2026-11-30).

- **The history was rewritten** on 2026-11-26 (below). A clone made before then shares no commit with `origin/main`:
  do not merge or push from it, which would bring the old history back. Fetch, check that it holds nothing of its
  own, and, with the user's word, `git reset --keep origin/main`. Commit hashes in this note from before the rewrite
  are the old ones and are not on `main`; find those commits by their subject.
- **Done since 2026-11-26**, each with its checks in docs/CONVENTIONS.md unless said otherwise:
  - citation metadata, `CITATION.cff` (cf79700; not in CONVENTIONS);
  - journal templates: the Science family (76a039e) and every Physical Review journal (ea08e5e);
  - VESTA files (e344c0b): the structure, VESTA's look, and vectors as moments in magnetic files only; a file that
    only points to a CIF or mCIF is refused, naming it;
  - unit cell: the box also round a slab or part of a cell (be0a81c), on by default since 077c35d; not for molecules;
  - zoom: the percentage in the zoom bar can be typed (9016929);
  - projects (959f82d): Save project writes one self-contained `.motif` file, opened with Open file to the same
    figure byte for byte; the MCP server opens and saves them too (871c06f, `save_project`);
  - site labels (e00b45e), finished 2026-12-01: see below;
  - white figure background by default, Transparent an option (2d4f2ae);
  - restore after leaving the page by accident (be355f6): the open figure is kept in this browser's IndexedDB, and an
    empty page offers Restore or Discard.
- **Site labels** (2026-11-30, e00b45e) **finished 2026-12-01**, the user's choices: labels are tidied (none on atoms
  mostly behind others, none overlapping another label or another atom, left out where there is no room and counted in
  the panel); each site can be turned off; and a site can be an atom of its own in the legend, with its own name, colour
  and radius (Visual › Atoms). Moving a label by hand: "not now" (the user). Conventions, limits and checks are in
  docs/CONVENTIONS.md, "Tidy labels" and "Sites as atoms of their own". Fixed with it: a shared site's label after
  moments were added by hand.
- **Canvas edge** (2026-12-01, the user's request): a thin line round the canvas on the page. The earlier line inside
  the canvas, and the keyboard focus ring, had been covered by the white background since 2d4f2ae.

### From 2026-11-26

- **Public and live** since 2026-11-26: https://drthyang.github.io/motif/ (GitHub Pages, deployed from main by
  `.github/workflows/pages.yml`, so the live footer shows main's version, now 0.1.1-dev.0). **v0.1.0** is tagged
  (annotated) on 87f4e21, the first published commit. History was rewritten on 2026-11-26 to drop old co-author
  lines (backup bundle in ~/.local/share/motif-backup/2026-11-26/); CI now fails on any `Co-Authored-By:` or
  "Generated with" line.
- **Done on 2026-11-26**, each with its checks (docs/CONVENTIONS.md has every one):
  - camera defaults recorded as the user's decision; MCP server (`src/mcp/`, 21 tools with `save_project` since 2026-11-30, page-vs-server SVG parity);
    the page's stale-canvas fit fixed;
  - copyright review: third-party licences shipped (`public/third-party-licenses.txt`, footer "Licences"),
    citations and a not-affiliated line in the README;
  - orbitals: outline option; lobes drawn as the true isosurface (no cone to the nucleus); smooth borders where
    lobes meet atoms; quick drawing while the isovalue slider moves, "Rendering…" while the exact one is drawn;
  - assistant: the chat only in the drawer, the Assistant tab for the connection; Auto | Ask and the context meter
    at the drawer's foot; set_orbitals / remove_orbitals, atom positions and pair directions in describe_figure;
    fixes from six local trial rounds (the trial driver and the user's structure are in `local/trials/`,
    git-ignored, never named in the repo);
  - nothing contacted on page load (a local model server only once the person turns to the assistant);
  - browser check in Chromium, WebKit and Firefox (Firefox in CI; Playwright's Firefox does not start on the
    user's macOS);
  - README: lead on vector, pt text, journal sizes; screenshots retaken; the orbital example shown once; the
    gallery's captions balanced and its cells top-aligned;
  - phones and tablets: device layout pass (CONVENTIONS "Phones and tablets");
  - receiver for MATERIA's "Open in MOTIF" (`src/ui/fromMateria.ts`, CONVENTIONS "From MATERIA"); MATERIA's sender
    is still to come, so the receiver is dormant until then.

## Open items (none started; ask or wait for the Session monitor)

- **Hub registration**: MOTIF is public now, so a separate agent may register it in scattering-agent-tools from
  docs/HUB-REGISTRATION.md (21 tools; `min_version` 0.1.0 can be added). MOTIF does not edit that repo.
- **cross-spawn advisory**: `npm audit` reports one critical issue (GHSA-ghv9-86vm-4v8m, Windows only) in cross-spawn
  7.0.6, a dev dependency through `@modelcontextprotocol/sdk`; MOTIF's source does not import it. The user said "not
  now" to fixing it (2026-12-01).
- **Stray file**: `restore-offer.png` at the root of the repo came in with be355f6 and nothing refers to it; whether
  to remove it.
- Not tried: the assistant with Claude, OpenAI or Gemini (no paid calls); the MCP server from Claude Desktop or a
  Claude Code session.

## Open questions for the user (none blocking)

- Version: answered 2026-11-26. 0.1.0 for the first public release, `package.json` the one source (`src/version.ts`,
  shown in the footer and reported by the MCP server); tag v0.1.0 on the published commit; later work on `main`
  is 0.1.1-dev.
- A subtitle for the header was tried and removed; "Science, with an eye for design" and similar were
  offered. The browser tab still says "MOTIF · Crystal Structure Visualizer".
- Proposed, not started: click an atom or bond in the figure to edit it; undo/redo; symmetrize a folded RMC
  cell with a space group (RMCProfile Workbench has the method).
- Assistant can add moments by hand and save structures (2026-11-24, the user's rules in CLAUDE.md); twenty more
  rounds in `scripts/assistant_trial.cjs` (SET=round2), all four large local models 20/20 after fixes.
- Assistant (in the page) since 2026-11-24 also: answers from a map of the page (`src/agent/pageMap.ts`), replies as
  paragraphs and lists (`src/agent/reply.ts`), a context meter in the drawer and the Assistant tab, mark_angles and
  clear_angles; polyhedra through change_bonds. The user has not yet tried it with Claude
  (with their key); it was built and tried on local models only. OpenAI and Gemini (f8b5708) likewise have not
  been tried against the real services.
- Answered 2026-11-26 ("A"): OpenAI and Gemini stay offered beside Claude and local models, recorded in `CLAUDE.md`
  ("Decided by the user"); untried against the real services until the user tests them with their own keys.
- Filled triangles: should they get a contrasting colour by default (not the pale tint of their atoms)? The user
  chose a contrasting blue by hand for a cluster figure; asked, not answered.
- Blank canvas while moving ("simplified while moving" with nothing drawn): found and fixed in 1cd3e18. Close
  took the preview's canvas off the page while its worker went on drawing into the old one, so any large
  structure opened after a Close (the RMC supercell, for one) showed an empty frame while moving; a new canvas
  now gets a new worker (`src/preview/usePreview.ts`). Earlier guards stay: the preview checks that its first
  frame painted (bdbf658), and an endless update loop that could blank the figure was fixed (399e17c). Ask the
  user whether it still happens.
- Firefox: tested in CI (Linux) since 2026-11-26, not by hand.

## Rules that are easy to break

- Data rule (strict): the user's unpublished structures, their RMC configurations and the reference slide
  figures stay on the user's computer only (`local/`, git-ignored). Never copy them in, never commit them,
  never name those compounds in the repo, commit messages included.
- No mCIF from MAGNDATA or any database in the repo before the user agrees the licence.
- Commit and push to `main` (repo is private); no tags or releases; no paid API calls; do not edit other repos.
- The user is the only author of every commit: no `Co-Authored-By` trailer and no "Generated with" line
  (the user's rule in `~/Research/GitHub/CLAUDE.md`; older commits carry one, history is left as is). No model
  names in the repo.
- New source files start with `// SPDX-License-Identifier: AGPL-3.0-or-later` and
  `// Copyright (C) 2026 Tsung-Han Yang`.
- Others also push to `main`: `git pull --rebase` before pushing.
- Architecture or physics questions go to the user as an explicit question with a recommendation.
- The user gives short visual feedback, often with a screenshot. Check each change in a screenshot
  before reporting it, at more than one window width.
