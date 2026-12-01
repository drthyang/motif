// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

// Checks of the GPU preview that need a real browser (the unit tests cannot run WebGL).
// Not part of `npm test`. Needs the dev server (`npm run dev -- --port 5183`) and Playwright:
//   PLAYWRIGHT=/path/to/node_modules/playwright-core node scripts/browser_check.cjs
// It checks that
//   1. the saved SVG is byte for byte the same with the preview on, off, and while the preview is showing;
//   2. the preview and the vector figure of one view cover the same pixels in nearly the same colours;
//   3. without worker drawing (no OffscreenCanvas) the page still works, on SVG alone, and says so;
//   5. the MCP server (dist-mcp/mcp-server.mjs, built here) saves the same SVG as the page, byte for byte, for
//      olivine and every feature example, and the orbital example with its outline on (src/mcp/figure.ts mirrors the
//      page's state: the user's choice, 2026-11-25);
//   6. a structure sent by MATERIA opens as the same file does (2 MB magnetic CIF), and only once;
//   7. a project (.motif) saved and opened again gives the same figure.
const playwright = require(process.env.PLAYWRIGHT || "playwright-core");
// BROWSER=firefox or webkit runs the same checks there (default chromium); WebKit stands in for Safari.
const BROWSER = process.env.BROWSER || "chromium";
const fs = require("fs");
const os = require("os");
const path = require("path");
const URL_BASE = process.env.MOTIF_URL || "http://localhost:5183/";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "motif-check-"));
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  (" + detail + ")" : ""}`);
  if (!ok) failures++;
};

async function setUp(page, query) {
  await page.goto(URL_BASE + query);
  await page.setInputFiles("[data-testid=file]", path.join(__dirname, "..", "examples", "olivine-FeMg_COD-1541262.cif"));
  // The bonds (Fe/Mg-O and Si-O) are added by the page when the file opens.
  await page.click("[data-testid=tab-layout]");
  await page.fill("[data-testid=view-az]", "40");
  await page.fill("[data-testid=view-el]", "25");
}
async function saveSvg(page, name) {
  const [d] = await Promise.all([page.waitForEvent("download"), page.click("[data-testid=export-svg]")]);
  const file = path.join(tmp, name);
  await d.saveAs(file);
  return fs.readFileSync(file, "utf8");
}
const live = (page) => page.getAttribute("[data-testid=preview]", "data-live");

let gpu = true;
(async () => {
  const browser = await playwright[BROWSER].launch(BROWSER === "chromium" ? { args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] } : {});
  console.log(`browser: ${BROWSER} ${browser.version()}`);

  // 1. Saved figure: preview off, preview on (settled), and while the preview is showing.
  {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
    await setUp(page, "?preview=all&settle=4000");
    await page.waitForFunction(() => document.querySelector("[data-testid=preview]").dataset.live === "no", null, { timeout: 15000 });
    const on = await saveSvg(page, "on.svg");
    await page.click("[data-testid=zoom-in]");
    // A browser with no GPU drawing here (a CI runner has no graphics card) never shows the preview: the page then
    // draws with SVG alone (part 3 checks that), and the checks that compare against the preview are skipped, said so.
    gpu = await page.waitForFunction(() => document.querySelector("[data-testid=preview]").dataset.live === "yes", null, { timeout: 8000 }).then(() => true, () => false);
    if (!gpu) console.log(`skip the preview was not drawn in ${BROWSER} here (no GPU drawing; page says: ${(await page.locator("[data-testid=preview-failed]").count()) ? "preview unavailable" : `live=${await live(page)}`}); checks against it skipped`);
    const during = await saveSvg(page, "during.svg");
    if (gpu) check("the preview was showing while that figure was saved", (await live(page)) === "yes");
    await page.waitForFunction(() => document.querySelector("[data-testid=preview]").dataset.live === "no", null, { timeout: 15000 });
    const after = await saveSvg(page, "after.svg");
    if (gpu) check("saved SVG while the preview shows = saved SVG after it settles", during === after, `${during.length} bytes`);
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true))); // unfold "Large structures"
    await page.uncheck("[data-testid=smooth]");
    const off = await saveSvg(page, "off.svg");
    check("saved SVG with the preview switched off = with it on (same zoomed view)", off === after);
    await page.click("[data-testid=zoom-reset]");
    await page.waitForTimeout(300);
    check("saved SVG, fitted view: preview off = preview on", (await saveSvg(page, "off-fit.svg")) === on);
    check("the saved figure holds the structure (not the empty stand-in)", (on.match(/<circle /g) || []).length > 40);
    await page.close();
  }

  // 2. The two pictures of one view (only where the preview can be drawn).
  if (gpu) {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
    await setUp(page, "?preview=all&settle=2500");
    await page.uncheck("label.check input"); // white background
    await page.click("[data-testid=tab-visual]");
    await page.uncheck("[data-testid=show-cell]");
    await page.waitForTimeout(3000);
    const box = await page.locator(".figure-wrap").boundingBox();
    const clip = { x: box.x + 40, y: box.y + 40, width: box.width - 80, height: box.height * 0.74 };
    await page.click("[data-testid=zoom-out]");
    await page.waitForFunction(() => document.querySelector("[data-testid=preview]").dataset.live === "yes", null, { timeout: 5000 });
    await page.waitForTimeout(300);
    const gpu = (await page.screenshot({ clip })).toString("base64");
    await page.waitForFunction(() => document.querySelector("[data-testid=preview]").dataset.live === "no", null, { timeout: 8000 });
    await page.waitForTimeout(200);
    const svg = (await page.screenshot({ clip })).toString("base64");
    fs.writeFileSync(path.join(tmp, "preview.png"), Buffer.from(gpu, "base64"));
    fs.writeFileSync(path.join(tmp, "vector.png"), Buffer.from(svg, "base64"));
    console.log(`     pictures kept in ${tmp}`);
    const cmp = await page.evaluate(async ([a, c]) => {
      const load = (b64) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = "data:image/png;base64," + b64; });
      const px = (img) => { const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height; const x = cv.getContext("2d"); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height).data; };
      const [da, dc] = [px(await load(a)), px(await load(c))];
      let both = 0, either = 0, colour = 0;
      for (let i = 0; i < da.length; i += 4) {
        const fa = da[i] + da[i + 1] + da[i + 2] < 735, fc = dc[i] + dc[i + 1] + dc[i + 2] < 735;
        if (fa || fc) either++;
        if (fa && fc) { both++; colour += (Math.abs(da[i] - dc[i]) + Math.abs(da[i + 1] - dc[i + 1]) + Math.abs(da[i + 2] - dc[i + 2])) / 3; }
      }
      return { overlap: both / either, colour: colour / both };
    }, [gpu, svg]);
    check("preview and vector figure cover the same pixels", cmp.overlap > 0.9, `overlap ${(cmp.overlap * 100).toFixed(1)} %`);
    // The difference left is at edges (the two are anti-aliased differently) and at bond ends (round in the SVG).
    // (The preview draws bonds as plain strokes, the figure as shaded, outlined rods: with many bonds that is most of the difference.)
    check("in nearly the same colours", cmp.colour < 22, `mean difference ${cmp.colour.toFixed(1)} of 255 over the shared pixels`);
    await page.close();
  }

  // 3. A browser that cannot draw in a worker.
  {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript(() => { delete HTMLCanvasElement.prototype.transferControlToOffscreen; });
    await setUp(page, "?preview=all");
    const before = await page.innerHTML("[data-testid=layer-structure]");
    const fig = await page.locator("[data-testid=figure]").boundingBox();
    await page.mouse.move(fig.x + 300, fig.y + 300);
    await page.mouse.down();
    await page.mouse.move(fig.x + 380, fig.y + 330, { steps: 4 });
    const midDrag = await page.innerHTML("[data-testid=layer-structure]");
    await page.mouse.up();
    check("no worker drawing: the figure still turns, redrawn as SVG during the drag", midDrag !== before);
    check("no worker drawing: the page says so", (await page.locator("[data-testid=preview-failed]").count()) === 1);
    check("no worker drawing: no page error", errors.length === 0, errors.join("; "));
    check("no worker drawing: Save still works", (await saveSvg(page, "nogpu.svg")).includes("<circle"));
    await page.close();
  }

  // 4. No endless update loop: each feature example opens, turns and zooms with no error in the console
  //    (a size-on-paper object rebuilt on every render once made React re-render until it gave up).
  {
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
    // Nothing on the visitor's own computer is contacted until they turn to the assistant (the user's choice, 2026-11-26).
    const local = [];
    page.on("request", (r) => { if (/^https?:\/\/(localhost|127\.0\.0\.1):(11434|1234)\//.test(r.url())) local.push(r.url()); });
    await page.goto(URL_BASE);
    const names = await page.evaluate(() => [...document.querySelectorAll("[data-testid^=feature-]")].map((e) => e.dataset.testid));
    for (const id of names) {
      await page.goto(URL_BASE);
      await page.click(`[data-testid="${id}"]`);
      await page.waitForTimeout(1200);
      const fig = await page.locator("[data-testid=figure]").boundingBox();
      await page.mouse.move(fig.x + fig.width / 2, fig.y + fig.height / 2);
      await page.mouse.down();
      await page.mouse.move(fig.x + fig.width / 2 + 60, fig.y + fig.height / 2 + 20, { steps: 5 });
      await page.mouse.up();
      await page.keyboard.press("+");
      await page.waitForTimeout(400);
    }
    // The zoom typed as a percentage (the user's request, 2026-11-30): taken, clamped, or put back.
    await page.goto(URL_BASE);
    await page.click(`[data-testid="${names[0]}"]`);
    await page.waitForTimeout(800);
    const field = page.locator("[data-testid=zoom-value]");
    const typed = async (t, key = "Enter") => { await field.click(); await field.fill(t); await field.press(key); await page.waitForTimeout(150); return field.inputValue(); };
    const zoomTyped = [await typed("150"), await typed("5000%"), await typed("abc"), await typed("80", "Escape")];
    check("zoom typed: 150 taken, 5000% clamped to 3000%, abc and Escape put back", JSON.stringify(zoomTyped) === JSON.stringify(["150%", "3000%", "3000%", "3000%"]), zoomTyped.join(", "));
    check(`feature examples (${names.length}) open, turn and zoom with no console error`, names.length >= 5 && errors.length === 0, [...new Set(errors)].join("; "));
    check("no local model server contacted while the examples were opened", local.length === 0, local.slice(0, 2).join(", "));
    // A figure with orbitals: drawn exactly after the page has painted, "Rendering…" over it meanwhile (2026-11-26).
    await page.goto(URL_BASE);
    await page.click('[data-testid="feature-Orbital order"]');
    const shown = await page.waitForSelector("[data-testid=rendering]", { timeout: 3000 }).then(() => true, () => false);
    const cleared = await page.waitForSelector("[data-testid=rendering]", { state: "detached", timeout: 15000 }).then(() => true, () => false);
    check("a figure with orbitals: \"Rendering…\" shown, then cleared once drawn", shown && cleared);
    await page.click("[data-testid=drawer-text]");
    await page.waitForTimeout(1500);
    check("clicking into the assistant's box contacts the local server (Ollama by default)", local.length > 0, `${local.length} request(s)`);
    await page.close();
  }

  // 5. Parity: the SVG the page saves = the SVG the MCP server saves, for olivine and each feature example.
  {
    const root = path.join(__dirname, "..");
    require("child_process").execFileSync("node", [path.join(root, "scripts", "build-mcp.mjs")], { stdio: "inherit" });
    const sdk = path.join(root, "node_modules", "@modelcontextprotocol", "sdk", "dist", "esm");
    const { Client } = await import(path.join(sdk, "client", "index.js"));
    const { StdioClientTransport } = await import(path.join(sdk, "client", "stdio.js"));
    const out = fs.mkdtempSync(path.join(tmp, "mcp-"));
    const transport = new StdioClientTransport({ command: "node", args: [path.join(root, "dist-mcp", "mcp-server.mjs")], env: { ...process.env, MOTIF_ROOTS: [path.join(root, "examples"), path.join(root, "tests", "fixtures"), out].join(path.delimiter) }, stderr: "ignore" });
    const client = new Client({ name: "browser-check", version: "0" });
    await client.connect(transport);
    const call = async (name, args) => {
      const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 60000 });
      if (r.isError) throw new Error(`${name}: ${r.content[0].text}`);
      return r.content[0].text;
    };
    // Byte for byte in Chromium, whose JavaScript engine is the server's (V8). Another engine may round a maths function
    // differently in the last bit, which can swap two items of nearly equal depth: there the same items are required,
    // and a different order is only reported.
    const same = (a, b) => {
      if (a === b) return true;
      if (BROWSER === "chromium") return false;
      const items = (x) => x.split(/(?=<)/).sort().join("");
      const ok = items(a) === items(b);
      if (ok) console.log(`     (${BROWSER}: same items, some in a different order)`);
      return ok;
    };
    const serverSvg = async (open, name) => {
      await open();
      await call("save_figure", { folder: out, file_name: name, overwrite: true });
      return fs.readFileSync(path.join(out, `${name}.svg`), "utf8");
    };
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
    await page.goto(URL_BASE);
    await page.setInputFiles("[data-testid=file]", path.join(root, "examples", "olivine-FeMg_COD-1541262.cif"));
    await page.waitForTimeout(800);
    const pageOlivine = await saveSvg(page, "page-olivine.svg");
    const mcpOlivine = await serverSvg(() => call("open_file", { path: "olivine-FeMg_COD-1541262.cif" }), "olivine");
    check("MCP server SVG = page SVG: olivine", same(pageOlivine, mcpOlivine), `${pageOlivine.length} and ${mcpOlivine.length} bytes`);
    const features = JSON.parse(fs.readFileSync(path.join(root, "examples", "features.json"), "utf8")).examples;
    for (const [i, f] of features.entries()) {
      await page.goto(URL_BASE);
      await page.click(`[data-testid="feature-${f.title}"]`);
      await page.waitForTimeout(1500);
      const fromPage = await saveSvg(page, `page-feature-${i + 1}.svg`);
      const fromServer = await serverSvg(() => call("open_example", { number: i + 1 }), `feature-${i + 1}`);
      check(`MCP server SVG = page SVG: example ${i + 1}, ${f.title}`, same(fromPage, fromServer), `${fromPage.length} and ${fromServer.length} bytes`);
    }
    // A VESTA file (its own colours, radii and bond rules): the page and the server open it alike.
    {
      const file = path.join(root, "tests", "fixtures", "vesta", "olivine-crystal.vesta");
      await page.goto(URL_BASE);
      await page.setInputFiles("[data-testid=file]", file);
      await page.waitForTimeout(1200);
      const fromPage = await saveSvg(page, "page-vesta.svg");
      const fromServer = await serverSvg(() => call("open_file", { path: file }), "vesta");
      check("MCP server SVG = page SVG: a VESTA file with its own look", same(fromPage, fromServer) && fromPage.includes("#0000ff"), `${fromPage.length} and ${fromServer.length} bytes`);
    }
    // Site labels (Visual › Lettering), page and server alike.
    {
      await page.goto(URL_BASE);
      await page.setInputFiles("[data-testid=file]", path.join(root, "examples", "olivine-FeMg_COD-1541262.cif"));
      await page.waitForTimeout(1000);
      await page.click("[data-testid=tab-visual]");
      await page.check("[data-testid=site-labels]");
      await page.waitForTimeout(600);
      const fromPage = await saveSvg(page, "page-labels.svg");
      const fromServer = await serverSvg(async () => {
        await call("open_file", { path: "olivine-FeMg_COD-1541262.cif" });
        await call("change_settings", { changes: { siteLabels: true } });
      }, "labels");
      await call("change_settings", { changes: { siteLabels: false } });
      check("MCP server SVG = page SVG: site labels", same(fromPage, fromServer) && fromPage.includes('class="site-label"'), `${fromPage.length} and ${fromServer.length} bytes`);
      // A site as an atom of its own (name, colour, size), and one whose labels are off: saved as a project and opened by the server.
      await page.check("[data-testid=own-O1]");
      await page.fill("[data-testid=own-name-O1]", "O apical");
      await page.fill("[data-testid=own-colour-O1]", "#2e8b57");
      await page.fill("[data-testid=own-radius-O1]", "0.4");
      await page.uncheck("[data-testid=tag-O2]");
      await page.waitForTimeout(600);
      const ownPage = await saveSvg(page, "page-own-site.svg");
      const [projectDownload] = await Promise.all([page.waitForEvent("download"), page.click("[data-testid=save-project]")]);
      const projectFile = path.join(out, "own-site.motif");
      await projectDownload.saveAs(projectFile);
      const ownServer = await serverSvg(() => call("open_file", { path: projectFile }), "own-site");
      // The server keeps settings between calls: back to the defaults for the next comparison.
      await call("change_settings", { changes: { siteLabels: false } });
      const texts = (svg, kind) => [...new Set([...svg.matchAll(new RegExp(`<text class="${kind}"[^>]*>([^<]*)<`, "g"))].map((m) => m[1]))];
      check(
        "a site with its own legend entry, and one without labels, through a project",
        same(ownPage, ownServer) && texts(ownPage, "legend").includes("O apical") && texts(ownPage, "site-label").includes("O apical") && !texts(ownPage, "site-label").includes("O2"),
        `${ownPage.length} and ${ownServer.length} bytes; legend ${texts(ownPage, "legend").join(", ")}; labels ${texts(ownPage, "site-label").join(", ")}`,
      );
    }
    // A slab without its cell box (Visual › Unit cell, "Also when the range is smaller than a cell", on by default
    // since 2026-11-30: here switched off).
    {
      await page.goto(URL_BASE);
      await page.click(`[data-testid="feature-${features[0].title}"]`);
      await page.waitForTimeout(1200);
      await page.click("[data-testid=tab-visual]");
      await page.uncheck("[data-testid=show-whole-cell]");
      await page.waitForTimeout(600);
      const fromPage = await saveSvg(page, "page-wholecell.svg");
      const fromServer = await serverSvg(async () => {
        await call("open_example", { number: 1 });
        await call("change_settings", { changes: { showWholeCell: false } });
      }, "wholecell");
      check("MCP server SVG = page SVG: a slab without its cell box", same(fromPage, fromServer), `${fromPage.length} and ${fromServer.length} bytes`);
      // The server keeps its settings between calls (the page is reloaded for each case): put this one back.
      await call("change_settings", { changes: { showWholeCell: true } });
    }
    // And one with the orbital outline on (Visual › Orbitals), on the orbital-order example.
    const orbital = features.findIndex((f) => f.orbitals);
    await page.goto(URL_BASE);
    await page.click(`[data-testid="feature-${features[orbital].title}"]`);
    await page.waitForTimeout(1500);
    await page.click("[data-testid=tab-visual]");
    await page.check("[data-testid=orbital-outline]");
    await page.waitForTimeout(800);
    const outlinedPage = await saveSvg(page, "page-outlined.svg");
    const outlinedServer = await serverSvg(async () => {
      await call("open_example", { number: orbital + 1 });
      await call("change_settings", { changes: { orbitalOutline: true } });
    }, "outlined");
    check(`MCP server SVG = page SVG: example ${orbital + 1} with the orbital outline on`, same(outlinedPage, outlinedServer) && outlinedPage.includes('class="orbital-outline"'), `${outlinedPage.length} and ${outlinedServer.length} bytes`);
    // A project saved by the page (.motif), opened by the server: the same figure. Zoomed, with site labels, the
    // orbital outline and no cell box round the slab, so that settings, rules, view and zoom all travel.
    {
      await page.goto(URL_BASE);
      await page.click(`[data-testid="feature-${features[orbital].title}"]`);
      await page.waitForTimeout(1500);
      await page.click("[data-testid=tab-visual]");
      await page.check("[data-testid=orbital-outline]");
      await page.check("[data-testid=site-labels]");
      await page.uncheck("[data-testid=show-whole-cell]");
      const zoomField = page.locator("[data-testid=zoom-value]");
      await zoomField.click();
      await zoomField.fill("140");
      await zoomField.press("Enter");
      await page.waitForTimeout(1500);
      const fromPage = await saveSvg(page, "page-project.svg");
      const [d] = await Promise.all([page.waitForEvent("download"), page.click("[data-testid=save-project]")]);
      const projectFile = path.join(out, d.suggestedFilename());
      await d.saveAs(projectFile);
      const fromServer = await serverSvg(() => call("open_file", { path: projectFile }), "project");
      check(`MCP server SVG = page SVG: a project saved by the page (${d.suggestedFilename()}) opened by the server`, same(fromPage, fromServer) && fromPage.includes('class="site-label"'), `${fromPage.length} and ${fromServer.length} bytes`);
      // And back: the server saves it as a project (save_project), the page opens that file.
      await call("save_project", { folder: out, file_name: "from-server", overwrite: true });
      await page.goto(URL_BASE);
      await page.setInputFiles("[data-testid=file]", path.join(out, "from-server.motif"));
      await page.waitForTimeout(2500);
      const reopened = await saveSvg(page, "page-from-server.svg");
      check("page SVG = page SVG: a project saved by the server (save_project) opened by the page", same(fromPage, reopened), `${fromPage.length} and ${reopened.length} bytes`);
    }
    await client.close();
    await page.close();
  }

  // 6. A structure sent by MATERIA (?from=materia, src/ui/fromMateria.ts): a page on a MATERIA origin opens MOTIF,
  //    waits for "motif-ready", posts a magnetic CIF over 2 MB, then a second one that must be ignored. The figure
  //    must equal opening the same file by hand, byte for byte.
  {
    const http = require("http");
    const root = path.join(__dirname, "..");
    const base = fs.readFileSync(path.join(root, "examples", "MnF2-antiferromagnet_handwritten.mcif"), "utf8");
    const pad = "# padding to test a large file sent between tabs\n".repeat(Math.ceil(2.1e6 / 49));
    const big = base + pad;
    const server = http.createServer((req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<button id="go">open</button><script>
        let w;
        document.getElementById("go").onclick = () => { w = window.open(${JSON.stringify(URL_BASE + "?from=materia")}, "_blank"); };
        window.addEventListener("message", (e) => {
          if (e.source !== w || !e.data || e.data.type !== "motif-ready") return;
          const to = new URL(${JSON.stringify(URL_BASE)}).origin;
          w.postMessage({ type: "structure", v: 1, name: "MnF2-big.mcif", text: window.BIG, format: "mcif" }, to);
          w.postMessage({ type: "structure", v: 1, name: "second.cif", text: "data_second", format: "cif" }, to);
        });
      </script>`);
    });
    await new Promise((r) => server.listen(4173, "127.0.0.1", r));
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
    const opener = await context.newPage();
    await opener.goto("http://127.0.0.1:4173/");
    await opener.evaluate((t) => (window.BIG = t), big);
    const [motif] = await Promise.all([context.waitForEvent("page"), opener.click("#go")]);
    const label = await motif.waitForSelector("[data-testid=file-name]", { timeout: 30000 }).then((h) => h.textContent());
    await motif.waitForTimeout(1500);
    check("from MATERIA: the file opened and said so", label === "Opened from MATERIA: MnF2-big.mcif", label);
    const [d1] = await Promise.all([motif.waitForEvent("download"), motif.click("[data-testid=export-svg]")]);
    const sent = fs.readFileSync(await d1.path(), "utf8");
    const byHand = await context.newPage();
    await byHand.goto(URL_BASE);
    await byHand.setInputFiles("[data-testid=file]", { name: "MnF2-big.mcif", mimeType: "text/plain", buffer: Buffer.from(big) });
    await byHand.waitForTimeout(1500);
    const [d2] = await Promise.all([byHand.waitForEvent("download"), byHand.click("[data-testid=export-svg]")]);
    const opened = fs.readFileSync(await d2.path(), "utf8");
    check(`from MATERIA: ${(big.length / 1e6).toFixed(1)} MB mCIF, the figure = opening the file by hand`, sent === opened && sent.includes("<circle"), `${sent.length} and ${opened.length} bytes`);
    check("from MATERIA: the second structure was ignored", (await motif.textContent("[data-testid=file-name]")) === label);
    await context.close();
    server.close();
  }

  // 7. A project (.motif): saved, then opened in a new page, it gives the same figure, byte for byte.
  {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
    const page = await context.newPage();
    await page.goto(URL_BASE);
    await page.click('[data-testid="feature-Orbital order"]');
    await page.waitForTimeout(1500);
    await page.click("[data-testid=tab-visual]");
    await page.check("[data-testid=show-whole-cell]");
    await page.check("[data-testid=orbital-outline]");
    const field = page.locator("[data-testid=zoom-value]");
    await field.click();
    await field.fill("140");
    await field.press("Enter");
    await page.waitForTimeout(1500);
    const before = await saveSvg(page, "project-before.svg");
    const [d] = await Promise.all([page.waitForEvent("download"), page.click("[data-testid=save-project]")]);
    const projectFile = path.join(tmp, d.suggestedFilename());
    await d.saveAs(projectFile);
    const again = await context.newPage();
    await again.goto(URL_BASE);
    await again.setInputFiles("[data-testid=file]", projectFile);
    await again.waitForTimeout(2500);
    const after = await saveSvg(again, "project-after.svg");
    const name = await again.textContent("[data-testid=file-name]");
    check(`project: ${d.suggestedFilename()} reopens to the same figure`, before === after && before.includes("orbital-outline"), `${before.length} and ${after.length} bytes; ${name}`);
    await context.close();
  }

  // 8. Left by accident (draft.ts): the page is left and opened again; it offers the figure back, and restoring it
  // gives the same figure, byte for byte. Discard forgets it; Close forgets it.
  {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1500, height: 1000 } });
    const page = await context.newPage();
    await page.goto(URL_BASE);
    check("restore: nothing offered on a first visit", (await page.locator("[data-testid=draft-offer]").count()) === 0);
    await page.click('[data-testid="feature-Orbital order"]');
    await page.waitForTimeout(1500);
    await page.click("[data-testid=tab-visual]");
    await page.check("[data-testid=site-labels]");
    await page.check("[data-testid=orbital-outline]");
    await page.waitForTimeout(1800);
    const before = await saveSvg(page, "draft-before.svg");
    await page.goto("about:blank");
    await page.goBack();
    await page.waitForSelector("[data-testid=draft-offer]", { timeout: 5000 }).catch(() => null);
    const offered = await page.locator("[data-testid=draft-offer]").textContent().catch(() => "");
    check("restore: coming back offers the figure", /Restore the figure/.test(offered ?? ""), offered ?? "");
    await page.click("[data-testid=draft-restore]");
    await page.waitForTimeout(2500);
    const after = await saveSvg(page, "draft-after.svg");
    check("restore: the restored figure is the same", before === after && before.includes("site-label"), `${before.length} and ${after.length} bytes`);
    await page.reload();
    await page.waitForSelector("[data-testid=draft-discard]", { timeout: 5000 });
    await page.click("[data-testid=draft-discard]");
    await page.waitForTimeout(500); // the browser's storage is written a moment later
    await page.reload();
    await page.waitForTimeout(1200);
    check("restore: Discard forgets it", (await page.locator("[data-testid=draft-offer]").count()) === 0);
    await page.click('[data-testid="feature-Orbital order"]');
    await page.waitForTimeout(2500);
    await page.click("[data-testid=close]");
    await page.waitForTimeout(500);
    await page.reload();
    await page.waitForTimeout(1200);
    check("restore: Close forgets it", (await page.locator("[data-testid=draft-offer]").count()) === 0);
    await context.close();
  }

  await browser.close();
  console.log(failures === 0 ? "all browser checks passed" : `${failures} browser check(s) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})();
