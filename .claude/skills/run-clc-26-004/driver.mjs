#!/usr/bin/env node
// Driver for Chess 321 (formerly x3d-chess and clc-26-004, the "5x5x8 Cube"
// isometric SVG visualization): starts the Vite dev server, drives the app with
// Playwright/Chromium, takes screenshots, exercises the cell indicator cube, diagonal
// toggle, view-option and view mode picker widgets, and reports console errors.
//
// Usage:
//   node .claude/skills/run-clc-26-004/driver.mjs [outDir]
//
// outDir defaults to this skill directory. Writes screenshot.png there.
// Exits non-zero (and prints why) if the page throws a console error or any
// widget interaction doesn't have its expected effect.

import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../.."); // .claude/skills/run-clc-26-004 -> repo root
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : __dirname;
const PORT = 8123;
const BASE_URL = `http://localhost:${PORT}/`;

const waitForServer = async (url, timeoutMs = 15000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`server did not come up at ${url} within ${timeoutMs}ms`);
};

// Run the repo's own vite binary directly (not via npx/npm) so that
// server.kill() reaches the server process itself.
const server = spawn(path.join(repoRoot, "node_modules/.bin/vite"), ["--port", String(PORT), "--strictPort"], {
  cwd: repoRoot,
  stdio: "ignore",
});

const cleanup = () => server.kill();
process.on("exit", cleanup);
process.on("SIGINT", () => { cleanup(); process.exit(1); });

let exitCode = 0;

try {
  await waitForServer(BASE_URL);

  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const consoleErrors = [];
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));

  // The union of the client rects of every element matching sel (a slice
  // view draws each slice in its own group).
  await page.addInitScript(() => {
    window.unionBox = (sel) => {
      const rs = [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.width || r.height);
      return { left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)),
        top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) };
    };
  });
  await page.goto(BASE_URL);
  await page.waitForSelector("#checkers polygon");

  await page.screenshot({ path: path.join(outDir, "screenshot.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot.png")}`);

  // The cell indicator cube (see buildCellIndicatorCube in src/display/widgets/cellIndicatorCube.ts)
  // has one hit target per numeral, the only elements with a `cursor:
  // pointer` style in its #cell-indicator-cube-<field> group, in drawn order: level
  // 5..1, rank 8..1, file 1..5. pick(field, value) clicks one; shownValue
  // reads which numeral is highlighted (shown at full opacity).
  const PICKER_ORDER = { level: [5, 4, 3, 2, 1], rank: [8, 7, 6, 5, 4, 3, 2, 1], file: [1, 2, 3, 4, 5] };
  const pick = (field, value) =>
    page.locator(`#cell-indicator-cube-${field} rect[style*="cursor: pointer"]`).nth(PICKER_ORDER[field].indexOf(value)).click();
  const shownValue = (field) => page.evaluate((field) =>
    [...document.querySelectorAll(`#cell-indicator-cube-${field} text`)]
      .filter((t) => t.getAttribute("opacity") === "1").map((t) => t.textContent).join(","), field);

  // Representative interaction: click the indicator cube's level 2 and confirm the
  // highlighted LEVEL numeral moves (1 -> 2).
  const before = await shownValue("level");
  await pick("level", 2);
  const after = await shownValue("level");
  console.log(`focus level: ${before} -> ${after}`);
  if (before !== "1" || after !== "2") {
    console.error("FAIL: clicking level 2 in the cell indicator cube did not move the LEVEL highlight from 1 to 2");
    exitCode = 1;
  }

  // The indicator cube draws the selected level's squares in green, the
  // selected rank's in red and the selected file's in blue, squares on two
  // of them in a mix and the selected cell (when on the surface) in orange.
  // Counts per class (L, R, F, LR, LF, RF, LRF) over the 105 face squares,
  // counted by hand: the top face is all level 5, the front all rank 1 and
  // the left all file 1.
  const HIGHLIGHT_FILLS = {
    L: ["#339933", "#336633"], R: ["#993333", "#663333"], F: ["#333399", "#333366"],
    LR: ["#999933"], LF: ["#339999"], RF: ["#993399"], LRF: ["#ff8000"],
  };
  const indicatorHighlights = () => page.evaluate((classes) => {
    const fills = [...document.querySelectorAll("#cell-indicator-cube-faces polygon")].map((p) => p.getAttribute("fill"));
    return Object.entries(classes)
      .map(([name, colors]) => `${name} ${fills.filter((f) => colors.includes(f)).length}`).join(", ");
  }, HIGHLIGHT_FILLS);
  const HIGHLIGHT_CHECKS = [
    { cell: "2,4,1", picks: [], expected: "L 4, R 4, F 39, LR 0, LF 8, RF 5, LRF 1" },
    { cell: "5,4,1", picks: [["level", 5]], expected: "L 32, R 0, F 32, LR 4, LF 15, RF 4, LRF 2" },
    { cell: "2,4,2", picks: [["level", 2], ["file", 2]], expected: "L 11, R 8, F 11, LR 1, LF 1, RF 1, LRF 0" },
  ];
  for (const { cell, picks, expected } of HIGHLIGHT_CHECKS) {
    for (const [field, value] of picks) await pick(field, value);
    const got = await indicatorHighlights();
    console.log(`indicator cube highlights at ${cell}: ${got}`);
    if (got !== expected) {
      console.error(`FAIL: expected indicator cube highlights at ${cell}: ${expected}`);
      exitCode = 1;
    }
  }
  await pick("file", 1);

  await page.screenshot({ path: path.join(outDir, "screenshot-level2.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot-level2.png")}`);

  // The diag-square overlay defaults to on; confirm that, then toggle it off
  // and back on via the diag-toggle widget's single click target (see
  // buildDiagToggle in src/display/widgets/diagToggle.ts).
  const sampleDiagColors = () => page.$$eval("#diag-squares polygon", (els) => {
    const set = new Set();
    for (const el of els) {
      const stroke = el.getAttribute("stroke");
      if (stroke) set.add(stroke);
    }
    return [...set];
  });

  const diagToggleTarget = page.locator('#diag-toggle rect[style*="cursor: pointer"]');
  const diagDisplayBefore = await page.locator("#diag-squares").getAttribute("display");
  console.log(`diag overlay display (default): ${diagDisplayBefore}`);
  if (diagDisplayBefore !== "inline") {
    console.error("FAIL: diag overlay should default to shown (display=inline)");
    exitCode = 1;
  }

  await diagToggleTarget.click();
  const diagDisplayOff = await page.locator("#diag-squares").getAttribute("display");
  console.log(`diag overlay display (after toggle): ${diagDisplayOff}`);
  if (diagDisplayOff !== "none") {
    console.error("FAIL: clicking the diag toggle did not hide diag squares");
    exitCode = 1;
  }

  await diagToggleTarget.click();
  const diagDisplayAfter = await page.locator("#diag-squares").getAttribute("display");
  const diagColors = await sampleDiagColors();
  console.log(`diag overlay display (after second toggle): ${diagDisplayAfter}`);
  console.log("diag square colors (hex):", diagColors.join(" | ") || "(none)");
  if (diagDisplayAfter !== "inline" || diagColors.length === 0) {
    console.error("FAIL: clicking the diag toggle again did not re-show diag squares");
    exitCode = 1;
  }

  await page.screenshot({ path: path.join(outDir, "screenshot-diag-on.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot-diag-on.png")}`);

  // The view-option widget has one click target per row, in order Cube,
  // Front, Top, Top View Slant, Side (see buildViewOption in
  // src/display/widgets/viewOption.ts). Front, Top, Top View Slant and Side
  // are slice views (one slice of the cube seen straight
  // on — see SLICE_VIEWS in src/display/drawSlice/drawSlice.ts). Picking one
  // should show only that view's group, keep the selected cell but reset
  // the other displayState fields to the view's initial state
  // (initDisplayStates in src/display/displayState.ts; checked through the
  // cell indicator cube and diag toggle), and move no widget. Its piece icons must be the same size as
  // the cube's, and the diag toggle must show its own overlay in the cube
  // overlay's colors.
  const viewRows = page.locator('#view-option rect[style*="cursor: pointer"]');
  const diagButton = page.locator('#diag-toggle rect[style*="cursor: pointer"]');
  const sceneDisplay = () => page.evaluate(() => Object.fromEntries(
    ["cube", "front-view", "side-view", "top-view", "top-slant-view", "not-implemented"].map((id) =>
      [id, document.getElementById(id).getAttribute("display")])));
  const showsOnly = (display, id) =>
    Object.entries(display).every(([k, v]) => v === (k === id ? "inline" : "none"));
  const widgetBoxes = () => page.evaluate(() =>
    ["cell-indicator-cube", "diag-toggle", "view-option", "view-mode-picker"].map((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      // Position only: sizes can change with content, which isn't a move.
      return `${id}:${r.x.toFixed(1)},${r.y.toFixed(1)}`;
    }).join(" "));
  // On-screen size of the first piece icon in a view's group.
  const iconSize = (sel) => page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return `${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
  }, sel);
  const diagLabel = page.locator('#diag-toggle text[dominant-baseline="central"]');
  // Iso-X: Front View and Top View Slant animate in a loop (data-iso-x-phase
  // and data-iso-x-explode on #<prefix>-view): hold the solid block (800 ms;
  // explode 0, each slab's face one cell along the axis from the one
  // behind it), expand easing in and out (1200 ms), hold fully exploded
  // (5000 ms; exactly Iso's row), contract (300 ms), then again. Each
  // slab's group is moved by a translate, keeping the row centered on
  // Iso's; partway, neighboring faces are cell + f * (full - cell)
  // apart. The selected rank's halo (#<prefix>-halo-slab) fades in at the
  // end of the expansion and out over the contraction; the flat
  // slice's halo always shows. The title, plane picker and flat slice
  // never move. Iso doesn't animate, and returning to Iso-X restarts at
  // the block.
  const checkIsoXAnimation = async (prefix, { label, slabs: slabCount, squares: squareCount, edges: edgeCount }) => {
  const rowInfo = () => page.evaluate(({ prefix, slabCount }) => {
    const parse = (p) => p.getAttribute("points").split(" ").map((q) => q.split(",").map(Number));
    const groups = [...document.querySelectorAll(`#${prefix}-slices > .slice`)].sort((a, b) => a.hasAttribute("data-flat") - b.hasAttribute("data-flat") || Number(b.dataset.plane) - Number(a.dataset.plane));
    const shift = (g) => {
      const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(g.getAttribute("transform") ?? "");
      return m ? [Number(m[1]), Number(m[2])] : [0, 0];
    };
    const moved = (g, sel) => {
      const [dx, dy] = shift(g);
      return [...g.querySelectorAll(sel)].map(parse).map((pts) => pts.map(([x, y]) => [x + dx, y + dy]));
    };
    const slabs = groups.slice(0, slabCount);
    const faces = slabs.map((g) => {
      const all = moved(g, ".checkers polygon").flat();
      return { x: all.reduce((t, q) => t + q[0], 0) / all.length, y: all.reduce((t, q) => t + q[1], 0) / all.length };
    });
    const rowPts = slabs.flatMap((g) => [...moved(g, ".checkers polygon"), ...moved(g, ".edges polygon")].flat());
    const xs = rowPts.map((q) => q[0]), ys = rowPts.map((q) => q[1]);
    const first = parse(slabs[0].querySelector(".checkers polygon"));
    const title = document.getElementById(`${prefix}-title`);
    const view = document.getElementById(`${prefix}-view`);
    const slabHalo = document.getElementById(`${prefix}-halo-slab`);
    return {
      phase: view.getAttribute("data-iso-x-phase"), f: Number(view.getAttribute("data-iso-x-explode")),
      haloOpacity: slabHalo ? Number(slabHalo.getAttribute("opacity") ?? 1) : null,
      flatHalo: Boolean(document.getElementById(`${prefix}-halo-flat`)?.childElementCount),
      squares: document.querySelectorAll(`#${prefix}-slices .checkers polygon`).length,
      edges: document.querySelectorAll(`#${prefix}-slices .edges polygon`).length,
      faces, cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2,
      cell: Math.hypot(first[1][0] - first[0][0], first[1][1] - first[0][1]),
      fixed: [title.getAttribute("x"), title.getAttribute("y"),
        document.getElementById(`${prefix}-plane-picker`).getAttribute("transform"),
        groups[slabCount] ? [...groups[slabCount].querySelectorAll(".checkers polygon")].map((p) => p.getAttribute("points")).join(" ") : "",
        groups[slabCount]?.getAttribute("transform") ?? ""].join(" | "),
    };
  }, { prefix, slabCount });
  const phaseAttr = () => page.evaluate((prefix) => document.getElementById(`${prefix}-view`).getAttribute("data-iso-x-phase"), prefix);
  const isoRow = await rowInfo();
  const tClick = Date.now();
  await page.locator('#view-mode-picker [data-value="isoX"]').click();
  const at = {};
  const waitPhase = async (ph, timeout) => {
    await page.waitForFunction(({ prefix, ph }) => document.getElementById(`${prefix}-view`).getAttribute("data-iso-x-phase") === ph,
      { prefix, ph }, { timeout, polling: 10 });
    at[ph] = Date.now() - tClick;
  };
  const spacing = (r) => r.faces.slice(1).map((q, i) => Math.hypot(q.x - r.faces[i].x, q.y - r.faces[i].y));
  const shot = async (name) => {
    await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-isox-${name}.png`) });
    console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-isox-${name}.png`)}`);
  };
  await waitPhase("block", 500);
  const block = await rowInfo();
  await shot("block");
  await waitPhase("expand", 3000);
  // Sample about halfway through the expansion.
  await page.waitForTimeout(500);
  const mid = await rowInfo();
  await shot("expanding");
  await waitPhase("expanded", 3000);
  const expanded = await rowInfo();
  await shot("expanded");
  await waitPhase("contract", 7000);
  await waitPhase("block", 2000);
  const again = await rowInfo();
  const full = spacing(isoRow), sBlock = spacing(block), sMid = spacing(mid), sExp = spacing(expanded);
  const near = (a, b, tol) => Math.abs(a - b) < tol;
  const checks = {
    block: block.phase === "block" && block.f === 0 && sBlock.every((d) => near(d, block.cell, 0.5)),
    midway: mid.phase === "expand" && mid.f > 0 && mid.f < 1
      && sMid.every((d, i) => near(d, block.cell + mid.f * (full[i] - block.cell), 0.5)),
    expanded: expanded.phase === "expanded" && expanded.f === 1
      && expanded.faces.every((q, i) => near(q.x, isoRow.faces[i].x, 0.05) && near(q.y, isoRow.faces[i].y, 0.05)),
    againBlock: again.f === 0 && spacing(again).every((d) => near(d, block.cell, 0.5)),
    centered: [block, mid, expanded, again].every((r) => near(r.cx, isoRow.cx, 1) && near(r.cy, isoRow.cy, 1)),
    fixed: [block, mid, expanded, again].every((r) => r.fixed === isoRow.fixed),
    complete: [block, mid, expanded, again].every((r) => r.squares === squareCount && r.edges === edgeCount && r.flatHalo),
    halo: block.haloOpacity === 0 && again.haloOpacity === 0 && expanded.haloOpacity === 1 && isoRow.haloOpacity === 1,
    // From the click: expand at ~800 ms, expanded at ~2000, contract at
    // ~7000, block again at ~7300 (polling and screenshots run late).
    timing: at.expand > 700 && at.expand < 1200 && at.expanded > 1900 && at.expanded < 2400
      && at.contract > 6900 && at.contract < 7500 && at.block > 7200 && at.block < 7800,
  };
  console.log(`${prefix} iso-x animation: spacing block ${sBlock[0].toFixed(1)} (cell ${block.cell.toFixed(1)}), at f ${mid.f} ${sMid[0].toFixed(1)}, expanded ${sExp[0].toFixed(1)} (iso ${full[0].toFixed(1)}); halo opacity ${block.haloOpacity}/${mid.haloOpacity}/${expanded.haloOpacity}/${again.haloOpacity}; phases at expand ${at.expand}, expanded ${at.expanded}, contract ${at.contract}, block ${at.block} ms; ${JSON.stringify(checks)}`);
  if (Object.values(checks).some((ok) => !ok)) {
    console.error(`FAIL: ${label} in Iso-X should hold the block 800 ms, expand (eased) for 1200 ms, hold Iso's exploded row 5000 ms and contract in 300 ms, centered on Iso's row, the selected rank's halo fading in at the end of the expansion and out over the contraction, with the title, plane picker and flat slice fixed`);
    exitCode = 1;
  }
  // Iso doesn't animate; Iso-X restarts at the block.
  await page.locator('#view-mode-picker [data-value="iso"]').click();
  const isoPhase = await phaseAttr();
  await page.waitForTimeout(1500);
  const isoLater = await rowInfo();
  await page.locator('#view-mode-picker [data-value="isoX"]').click();
  const restart = await phaseAttr();
  const isoStill = isoLater.phase === "static" && isoLater.f === 1 && isoLater.fixed === isoRow.fixed
    && isoLater.faces.every((q, i) => near(q.x, isoRow.faces[i].x, 0.05) && near(q.y, isoRow.faces[i].y, 0.05));
  console.log(`${prefix} iso: phase ${isoPhase}, after 1500 ms ${isoLater.phase} (still exploded ${isoStill}); back in iso-x: phase ${restart}`);
  if (isoPhase !== "static" || !isoStill || restart !== "block") {
    console.error("FAIL: Iso should show the exploded row without animating, and Iso-X should restart at the block");
    exitCode = 1;
  }
  await page.locator('#view-mode-picker [data-value="iso"]').click();
  };

  // displayState isn't shown on the page, so it's checked through the
  // widgets that show it (the cell indicator cube's highlights and the diag toggle); `view` and `perspective` in `expected` aren't
  // checked here (the view is checked by which group sceneDisplay shows).
  const checkState = async (name, expected) => {
    const shown = {
      level: await shownValue("level"), rank: await shownValue("rank"),
      file: await shownValue("file"), diag: await diagLabel.textContent(),
    };
    const wantShown = {
      level: String(expected.level), rank: String(expected.rank),
      file: String(expected.file), diag: expected.show3dDiagonals ? "ON" : "OFF",
    };
    const ok = JSON.stringify(shown) === JSON.stringify(wantShown);
    console.log(`${name}: widgets level ${shown.level}, rank ${shown.rank}, file ${shown.file}, diag ${shown.diag}`);
    if (!ok) {
      console.error(`FAIL: ${name} expected widgets ${JSON.stringify(wantShown)}`);
      exitCode = 1;
    }
  };
  const CUBE_INIT = { view: "cube-view", perspective: "all", level: 1, rank: 4, file: 1, show3dDiagonals: true };

  // The cell display (top right) shows the focus cell (level, rank, file):
  // coordinates, the piece's color, letter (colored like the piece) and
  // name, its icon or "EMPTY", and the cell's diag color when diagonals
  // are on.
  const cellInfo = () => page.evaluate(() => {
    const el = (id) => document.getElementById(`cell-display-${id}`);
    const shown = (id) => el(id).getAttribute("display") !== "none";
    return {
      coords: el("coords").textContent,
      values: ["level", "rank", "file"].map((id) => el(id).textContent).join(","),
      empty: shown("empty"),
      color: shown("color") ? el("color").textContent : null,
      letter: shown("letter") ? `${el("letter").textContent} ${el("letter").getAttribute("fill")}` : null,
      name: shown("name") ? el("name").textContent : null,
      icon: el("icon").childElementCount > 0,
      diag: shown("diag") ? el("diag").getAttribute("stroke") : null,
    };
  });
  const checkCell = async (name, expected) => {
    const info = await cellInfo();
    console.log(`cell display (${name}): ${JSON.stringify(info)}`);
    const mismatch = Object.entries(expected).filter(([k, v]) => info[k] !== v);
    if (mismatch.length) {
      console.error(`FAIL: cell display (${name}) expected ${JSON.stringify(Object.fromEntries(mismatch))}`);
      exitCode = 1;
    }
  };
  const EMPTY_CELL = { empty: true, color: null, letter: null, name: null, icon: false };
  await checkCell("rank/file before", { coords: "2, 4, 1", values: "2,4,1", ...EMPTY_CELL, diag: "#b300b3" });

  // The indicator cube's RANK and FILE numerals change only their own displayState
  // field. At this point the cube is at level 2 with diagonals on.
  await pick("rank", 5);
  await pick("file", 2);
  await checkState("rank 5, file 2", { ...CUBE_INIT, level: 2, show3dDiagonals: true, rank: 5, file: 2 });
  await pick("file", 1);
  await checkState("file 1", { ...CUBE_INIT, level: 2, show3dDiagonals: true, rank: 5, file: 1 });
  await pick("rank", 8);
  await checkCell("black Triton at 2,8,1", {
    coords: "2, 8, 1", empty: false, color: "BLACK", letter: "T #000000", name: "Triton", icon: true,
  });
  await page.screenshot({ path: path.join(outDir, "screenshot-cell-black.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot-cell-black.png")}`);

  // The widgets form one column right of the separator line, centered on
  // one vertical line: the cell display at the top, the view selector +
  // view mode picker + diag toggle row halfway down the page, the cell indicator cube at the
  // bottom. None overlap.
  const column = await page.evaluate(() => {
    const box = (id) => document.getElementById(id).getBoundingClientRect();
    const c = box("cell-display"), v = box("view-option"), d = box("diag-toggle"), m = box("view-mode-picker");
    const p = box("cell-indicator-cube");
    const ids = ["cell-display", "view-option", "diag-toggle", "view-mode-picker", "cell-indicator-cube"];
    const overlaps = ids.flatMap((a, i) => ids.slice(i + 1).filter((b) => {
      const x = box(a), y = box(b);
      return x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
    }).map((b) => `${a}/${b}`));
    return {
      cellCenter: (c.left + c.right) / 2, rowCenter: (v.left + d.right) / 2,
      indicatorCenter: (p.left + p.right) / 2,
      cellBottom: c.bottom, rowTop: Math.min(v.top, d.top, m.top), rowBottom: Math.max(v.bottom, d.bottom, m.bottom),
      indicatorTop: p.top, diagCenterY: d.y + d.height / 2, pageCenterY: window.innerHeight / 2,
      left: Math.min(c.left, v.left, p.left), overlaps,
    };
  });
  console.log(`widget column: centers cell display ${column.cellCenter.toFixed(1)}, row ${column.rowCenter.toFixed(1)}, indicator cube ${column.indicatorCenter.toFixed(1)}; diag toggle center y ${column.diagCenterY.toFixed(1)} (page ${column.pageCenterY}); overlaps ${JSON.stringify(column.overlaps)}`);
  if (Math.abs(column.cellCenter - column.indicatorCenter) > 1 || Math.abs(column.rowCenter - column.indicatorCenter) > 1
      || column.cellBottom > column.rowTop || column.rowBottom > column.indicatorTop
      || Math.abs(column.diagCenterY - column.pageCenterY) > 5 || column.overlaps.length) {
    console.error("FAIL: cell display, selector/toggle row and cell indicator cube should be stacked top to bottom on one center line, the row halfway down the page, none overlapping");
    exitCode = 1;
  }

  // The separator line, styled like the widget outlines, runs between the
  // cube and the widget column (the slice grids are checked in their views).
  const separatorInfo = () => page.evaluate(() => {
    const s = document.getElementById("widget-separator");
    const r = s.getBoundingClientRect();
    return { x: (r.left + r.right) / 2, top: r.top, bottom: r.bottom,
      stroke: s.getAttribute("stroke"), width: s.getAttribute("stroke-width"),
      cubeRight: document.getElementById("cube").getBoundingClientRect().right };
  });
  const separator = await separatorInfo();
  console.log(`separator: ${JSON.stringify(separator)}; widget column left ${column.left.toFixed(1)}`);
  if (separator.stroke !== "rgba(255,255,255,0.25)" || separator.width !== "1"
      || !(separator.x > separator.cubeRight) || !(separator.x < column.left)
      || !(separator.bottom - separator.top > 500)) {
    console.error("FAIL: separator should be a full-height panel-outline line between the cube and the widget column");
    exitCode = 1;
  }

  // The view selector sits just left of the view mode picker, centered on
  // the same height as the diag toggle.
  const viewPlacement = await page.evaluate(() => {
    const v = document.getElementById("view-option").getBoundingClientRect();
    const m = document.getElementById("view-mode-picker").getBoundingClientRect();
    const d = document.getElementById("diag-toggle").getBoundingClientRect();
    return { gap: m.left - v.right, centerY: v.y + v.height / 2, diagCenterY: d.y + d.height / 2 };
  });
  console.log(`view option: gap to view mode picker ${viewPlacement.gap.toFixed(1)}, center y ${viewPlacement.centerY.toFixed(1)} (diag toggle ${viewPlacement.diagCenterY.toFixed(1)})`);
  if (viewPlacement.gap <= 0 || viewPlacement.gap > 30
      || Math.abs(viewPlacement.centerY - viewPlacement.diagCenterY) > 5) {
    console.error("FAIL: view option should sit just left of the view mode picker, centered on the diag toggle's height");
    exitCode = 1;
  }

  // The view mode picker sits just left of the diag toggle, centered on the
  // same height, captioned "View Mode", offering Basic, Iso and Iso-X with
  // Basic selected. Picking Iso highlights it
  // without changing the view shown or moving any widget (Iso draws the
  // same as Basic for now) and keeps it across view changes; picking Basic
  // puts it back.
  const modeInfo = () => page.evaluate(() => {
    const g = document.getElementById("view-mode-picker");
    const r = g.getBoundingClientRect();
    const d = document.getElementById("diag-toggle").getBoundingClientRect();
    const texts = [...g.querySelectorAll("text")];
    const options = texts.slice(1);
    return {
      caption: texts[0].textContent, options: options.map((t) => t.textContent).join(","),
      selected: options.filter((t) => t.getAttribute("opacity") === "1").map((t) => t.textContent).join(","),
      gap: d.left - r.right, centerY: r.y + r.height / 2, diagCenterY: d.y + d.height / 2,
    };
  });
  const mode = await modeInfo();
  console.log(`view mode picker: ${JSON.stringify(mode)}`);
  if (mode.caption !== "View Mode" || mode.options !== "Basic,Iso,Iso-X" || mode.selected !== "Basic"
      || mode.gap <= 0 || mode.gap > 30 || Math.abs(mode.centerY - mode.diagCenterY) > 5) {
    console.error("FAIL: view mode picker should be captioned View Mode, offer Basic,Iso,Iso-X with Basic selected, and sit just left of the diag toggle at the same height");
    exitCode = 1;
  }
  const modeBoxesBefore = await widgetBoxes();
  await page.locator('#view-mode-picker [data-value="iso"]').click();
  const isoSelected = (await modeInfo()).selected;
  const isoShowsCube = showsOnly(await sceneDisplay(), "cube");
  const isoBoxes = await widgetBoxes();
  console.log(`view mode iso: selected ${isoSelected}; cube shown ${isoShowsCube}; widgets unmoved ${isoBoxes === modeBoxesBefore}`);
  if (isoSelected !== "Iso" || !isoShowsCube || isoBoxes !== modeBoxesBefore) {
    console.error("FAIL: picking Iso should highlight it, keep the cube view shown and move no widget");
    exitCode = 1;
  }
  await page.screenshot({ path: path.join(outDir, "screenshot-view-mode-iso.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot-view-mode-iso.png")}`);
  // The view mode carries over on a view change (see changeView): still
  // Iso in Front View and back in Cube View.
  await viewRows.nth(1).click();
  const modeInFront = (await modeInfo()).selected;
  await viewRows.nth(0).click();
  const modeBackInCube = (await modeInfo()).selected;
  console.log(`view mode after view changes: front ${modeInFront}, cube ${modeBackInCube}`);
  if (modeInFront !== "Iso" || modeBackInCube !== "Iso") {
    console.error("FAIL: the view mode should stay Iso across view changes");
    exitCode = 1;
  }
  await page.locator('#view-mode-picker [data-value="basic"]').click();
  if ((await modeInfo()).selected !== "Basic") {
    console.error("FAIL: picking Basic should highlight it again");
    exitCode = 1;
  }
  // The cell picked above (the black Triton at 2,8,1) carries into every
  // view; it differs from each view's preset cell (front 3,1,3, top 5,4,3,
  // side 3,4,1, cube 1,4,1), so a reset would show. Diagonals are on going
  // into Front, and carry over (stay on) through every view. Piece counts are for the carried
  // planes: rank 8, level 2, file 1.
  const CARRIED = { level: 2, rank: 8, file: 1 };
  // `clickAt` is a grid square (col, row; 1,1 at the bottom left) and the
  // cell clicking it must select; `carriedAt` is the square of the CARRIED
  // cell, clicked afterwards to put the selection back.
  const SLICE_CHECKS = [
    { row: 1, label: "Front View", prefix: "front", cells: 25, pieces: 25, field: "rank", cols: 5,
      clickAt: { col: 4, row: 3, cell: { level: 3, rank: 8, file: 4 } }, carriedAt: { col: 1, row: 2 },
      expected: { view: "front-white", perspective: "white", ...CARRIED, show3dDiagonals: true } },
    { row: 2, label: "Top View", prefix: "top", cells: 40, pieces: 20, field: "level", cols: 5,
      clickAt: { col: 2, row: 7, cell: { level: 2, rank: 7, file: 2 } }, carriedAt: { col: 1, row: 8 },
      expected: { view: "top-view", perspective: "all", ...CARRIED, show3dDiagonals: true } },
    { row: 3, label: "Top View Slant", prefix: "top-slant", cells: 40, pieces: 20, field: "level", cols: 5,
      clickAt: { col: 2, row: 7, cell: { level: 2, rank: 7, file: 2 } }, carriedAt: { col: 1, row: 8 },
      expected: { view: "top-slant", perspective: "all", ...CARRIED, show3dDiagonals: true } },
    { row: 4, label: "Side View", prefix: "side", cells: 40, pieces: 20, field: "file", cols: 8,
      clickAt: { col: 3, row: 4, cell: { level: 4, rank: 6, file: 1 } }, carriedAt: { col: 1, row: 2 },
      expected: { view: "side-white", perspective: "white", ...CARRIED, show3dDiagonals: true } },
  ];
  // The view titles currently shown, and where the shown one sits relative
  // to the top of its view's drawing (the slice grid, or the cube).
  const shownTitles = () => page.evaluate(() => {
    const titles = ["cube-title", "front-title", "top-title", "top-slant-title", "side-title"]
      .map((id) => document.getElementById(id))
      .filter((el) => el.getBoundingClientRect().width > 0);
    const t = titles[0];
    const gridTop = t && (t.id === "cube-title" ? document.getElementById("cube").getBoundingClientRect().top
      : unionBox(`#${t.id.replace("-title", "-slices")} .checkers`).top);
    return { shown: titles.map((el) => el.textContent),
      bottom: t?.getBoundingClientRect().bottom, gridTop };
  });
  // Clicks the center of a slice view's square with the mouse, so a piece
  // icon drawn over it must let the click through to the square.
  const clickSquare = async (prefix, cols, col, row) => {
    const center = await page.evaluate(({ prefix, i }) => {
      const r = document.querySelectorAll(`#${prefix}-slices .checkers polygon`)[i].getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, { prefix, i: (row - 1) * cols + (col - 1) });
    await page.mouse.click(center.x, center.y);
  };

  const cubeIconSize = await iconSize("#cube > g[transform]");
  let flatIconSize = null;
  const boxesBefore = await widgetBoxes();
  for (const { row, label, prefix, cells, pieces, field, cols, clickAt, carriedAt, expected } of SLICE_CHECKS) {
    await viewRows.nth(row).click();
    const display = await sceneDisplay();
    console.log(`${prefix}: display ${JSON.stringify(display)}`);
    if (!showsOnly(display, `${prefix}-view`)) {
      console.error(`FAIL: selecting ${label} did not show only #${prefix}-view`);
      exitCode = 1;
    }
    const boxes = await widgetBoxes();
    if (boxes !== boxesBefore) {
      console.error(`FAIL: widgets moved in ${label}\n  before: ${boxesBefore}\n  after:  ${boxes}`);
      exitCode = 1;
    }
    // The separator stays right of the slice grid and its plane picker.
    const gridRight = await page.evaluate((prefix) => Math.max(
      unionBox(`#${prefix}-slices .checkers`).right,
      document.getElementById(`${prefix}-plane-picker`).getBoundingClientRect().right), prefix);
    const sepX = (await separatorInfo()).x;
    console.log(`${prefix}: separator x ${sepX.toFixed(1)}, grid/plane picker right ${gridRight.toFixed(1)}`);
    if (!(sepX > gridRight)) {
      console.error(`FAIL: ${label} grid and plane picker should be left of the separator`);
      exitCode = 1;
    }
    const counts = await page.evaluate((prefix) => ({
      cells: document.querySelectorAll(`#${prefix}-slices .checkers polygon`).length,
      pieces: document.querySelectorAll(`#${prefix}-slices .pieces > g`).length,
    }), prefix);
    const size = await iconSize(`#${prefix}-slices .pieces > g`);
    flatIconSize ??= size;
    console.log(`${prefix}: ${counts.cells} cells, ${counts.pieces} pieces; icon size cube ${cubeIconSize}, ${prefix} ${size}; widgets unmoved: ${boxes === boxesBefore}`);
    if (counts.cells !== cells || counts.pieces !== pieces) {
      console.error(`FAIL: ${label} should show ${cells} cells and ${pieces} pieces`);
      exitCode = 1;
    }
    // The flat views' icons all match, and the cube's are no larger. Top
    // View Slant's are shrunk with its grid (to fit beside its picker).
    const slant = prefix === "top-slant";
    if (slant ? !(parseFloat(size) < parseFloat(flatIconSize) && parseFloat(size) > 0.8 * parseFloat(flatIconSize))
        : size !== flatIconSize) {
      console.error(`FAIL: ${label} icons are not the same size as the other flat views' icons`);
      exitCode = 1;
    }
    if (prefix === "front") {
      const ratio = parseFloat(cubeIconSize) / parseFloat(size);
      console.log(`cube/flat icon size ratio: ${ratio.toFixed(3)}`);
      if (ratio > 1.001) {
        console.error("FAIL: cube icons should be no larger than the flat views' icons");
        exitCode = 1;
      }
      await checkCell("front: black Triton at 2,8,1, carried", {
        coords: "2, 8, 1", values: "2,8,1", empty: false, color: "BLACK", letter: "T #000000", name: "Triton", icon: true, diag: "#b300b3",
      });
    }
    await checkState(`${prefix} after switching`, expected);
    await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-view.png`) });
    console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-view.png`)}`);

    // The view shows the plane at its own field (front: rank, top: level,
    // side: file). Moving it by one flips every square's checker parity, so
    // the first square's fill must change; moving back restores it. In
    // Front, rank 3 is empty, so its pieces must be redrawn as none.
    const planeInfo = () => page.evaluate((prefix) => ({
      fill: document.querySelector(`#${prefix}-slices .checkers polygon`).getAttribute("fill"),
      pieces: document.querySelectorAll(`#${prefix}-slices .pieces > g`).length,
    }), prefix);
    const start = expected[field];
    const atStart = await planeInfo();
    await pick(field, start + (start < PICKER_ORDER[field].length ? 1 : -1));
    const moved = await planeInfo();
    let emptyPieces = null;
    if (prefix === "front") {
      await pick("rank", 3);
      emptyPieces = (await planeInfo()).pieces;
      await page.screenshot({ path: path.join(outDir, "screenshot-front-rank3.png") });
      console.log(`screenshot: ${path.join(outDir, "screenshot-front-rank3.png")}`);
    }
    await pick(field, start);
    const back = await planeInfo();
    console.log(`${prefix} plane (${field}): fill ${atStart.fill} -> ${moved.fill} -> ${back.fill}; pieces ${atStart.pieces} -> ${moved.pieces}${emptyPieces === null ? "" : ` (rank 3: ${emptyPieces})`} -> ${back.pieces}`);
    if (moved.fill === atStart.fill || back.fill !== atStart.fill || back.pieces !== pieces
        || (emptyPieces !== null && emptyPieces !== 0)) {
      console.error(`FAIL: ${label} did not redraw for the ${field} picked`);
      exitCode = 1;
    }

    // Diagonals carried in on, so the overlay is already shown; toggle it
    // off and back on, leaving it on so the state checks are unaffected.
    const viewDiag = () => page.evaluate((prefix) => {
      const gs = [...document.querySelectorAll(`#${prefix}-slices .diag-squares`)];
      const rects = gs.flatMap((g) => [...g.querySelectorAll("polygon")]);
      return { display: [...new Set(gs.map((g) => g.getAttribute("display")))].join(","), count: rects.length,
        colors: [...new Set(rects.map((r) => r.getAttribute("stroke")))] };
    }, prefix);
    const diagOn = await viewDiag();
    if (prefix === "front") await checkCell("front, diagonals on", { diag: "#b300b3" });
    await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-diag-on.png`) });
    console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-diag-on.png`)}`);
    await diagButton.click();
    const diagOff = await viewDiag();
    await diagButton.click();
    const diagBack = await viewDiag();
    console.log(`${prefix} diag overlay: ${diagOn.display} -> ${diagOff.display} -> ${diagBack.display}; ${diagOn.count} squares; colors ${diagOn.colors.join(" | ")}`);
    if (diagOn.display !== "inline" || diagOff.display !== "none" || diagBack.display !== "inline"
        || diagOn.count !== cells
        || JSON.stringify([...diagOn.colors].sort()) !== JSON.stringify([...diagColors].sort())) {
      console.error(`FAIL: ${label} should show its carried-over diag squares in the cube's colors, and the toggle should hide and re-show them`);
      exitCode = 1;
    }

    // Clicking a square selects its cell (all three fields) without moving
    // the plane shown; clicking the carried cell's square (a piece, so the
    // click must pass through its icon) puts the selection back.
    const { level, rank, file } = clickAt.cell;
    await clickSquare(prefix, cols, clickAt.col, clickAt.row);
    await checkState(`${prefix} after clicking square ${clickAt.col},${clickAt.row}`, { ...expected, ...clickAt.cell });
    await checkCell(`${prefix} clicked`, { coords: `${level}, ${rank}, ${file}`, values: `${level},${rank},${file}` });
    if (!showsOnly(await sceneDisplay(), `${prefix}-view`)) {
      console.error(`FAIL: clicking a square in ${label} changed the view`);
      exitCode = 1;
    }
    await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-clicked.png`) });
    console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-clicked.png`)}`);
    await clickSquare(prefix, cols, carriedAt.col, carriedAt.row);
    await checkState(`${prefix} after clicking the carried cell`, expected);

    // The view's title sits above its grid, and is the only title shown.
    const title = await shownTitles();
    console.log(`${prefix}: titles shown ${JSON.stringify(title.shown)}; title bottom ${title.bottom?.toFixed(1)}, grid top ${title.gridTop?.toFixed(1)}`);
    if (JSON.stringify(title.shown) !== JSON.stringify([label]) || !(title.bottom <= title.gridTop)) {
      console.error(`FAIL: ${label} should show only its title, above its grid`);
      exitCode = 1;
    }

    // Under the title, the subtitle names the plane shown ("Rank 1", ...),
    // above the grid, and follows the plane picker (checked below).
    const planeName = field[0].toUpperCase() + field.slice(1);
    const subtitleInfo = () => page.evaluate(({ prefix }) => {
      const el = document.getElementById(`${prefix}-subtitle`);
      const r = el.getBoundingClientRect();
      return { text: el.textContent, top: r.top, bottom: r.bottom,
        titleBottom: document.getElementById(`${prefix}-title`).getBoundingClientRect().bottom,
        gridTop: unionBox(`#${prefix}-slices .checkers`).top };
    }, { prefix });
    const sub = await subtitleInfo();
    console.log(`${prefix} subtitle: ${JSON.stringify(sub)}`);
    if (sub.text !== `${planeName} ${start}` || !(sub.top >= sub.titleBottom - 1) || !(sub.bottom <= sub.gridTop)) {
      console.error(`FAIL: ${label} subtitle should read "${planeName} ${start}", between its title and grid`);
      exitCode = 1;
    }

    // The plane picker (right of the grid) shows the view's field max..1
    // and highlights the current one; its up arrow moves the plane one up
    // (or, at the top, does nothing), and clicking a numeral jumps to it.
    const pickerSel = `#${prefix}-plane-picker`;
    const pickerInfo = () => page.evaluate(({ pickerSel, gridSel }) => {
      const g = document.querySelector(pickerSel);
      const nums = [...g.querySelectorAll("text")].filter((t) => /^\d$/.test(t.textContent));
      const lit = [...g.querySelectorAll("rect")].filter((r) => r.getAttribute("rx") && r.getAttribute("display") !== "none");
      const caption = [...g.querySelectorAll("text")].find((t) => !/^\d$/.test(t.textContent));
      return {
        numerals: nums.map((t) => t.textContent).join(""),
        selected: nums.filter((t) => t.getAttribute("opacity") === "1").map((t) => t.textContent).join(""),
        highlights: lit.length,
        caption: caption.textContent, captionRotate: caption.getAttribute("transform").startsWith("rotate(90 "),
        rightOfGrid: g.getBoundingClientRect().left > unionBox(gridSel).right,
      };
    }, { pickerSel, gridSel: `#${prefix}-slices .checkers` });
    const max = PICKER_ORDER[field].length;
    const wantNumerals = Array.from({ length: max }, (_, i) => String(max - i)).join("");
    const info = await pickerInfo();
    console.log(`${prefix} plane picker: ${JSON.stringify(info)}`);
    if (info.numerals !== wantNumerals || info.selected !== String(start) || info.highlights !== 1
        || info.caption !== field.toUpperCase() || !info.captionRotate || !info.rightOfGrid) {
      console.error(`FAIL: ${label} plane picker should show ${wantNumerals} with ${start} highlighted and a rotated ${field.toUpperCase()} caption, right of the grid`);
      exitCode = 1;
    }
    const upTo = Math.min(start + 1, max);
    await page.locator(`${pickerSel} [data-arrow="up"]`).click();
    await checkState(`${prefix} after plane picker up`, { ...expected, [field]: upTo });
    await page.locator(`${pickerSel} [data-arrow="down"]`).click();
    await checkState(`${prefix} after plane picker down`, { ...expected, [field]: upTo - 1 });
    await page.locator(`${pickerSel} [data-value="1"]`).click();
    await checkState(`${prefix} after plane picker numeral 1`, { ...expected, [field]: 1 });
    if ((await pickerInfo()).selected !== "1") {
      console.error(`FAIL: ${label} plane picker should highlight 1 after clicking it`);
      exitCode = 1;
    }
    if ((await subtitleInfo()).text !== `${planeName} 1`) {
      console.error(`FAIL: ${label} subtitle should read "${planeName} 1" after picking plane 1`);
      exitCode = 1;
    }
    await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-plane-1.png`) });
    console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-plane-1.png`)}`);
    await page.locator(`${pickerSel} [data-value="${start}"]`).click();
    await checkState(`${prefix} after plane picker back to ${start}`, expected);

    // In Iso view mode, Side's row lines tilt TILT_DEGREES (20) down to the
    // right (clockwise), while column lines stay vertical. The title stays
    // above the grid, the plane picker right of it, the pieces all drawn,
    // and a click still selects. Front, Top and Top View Slant explode
    // (below). Basic puts the square grid back (Top View Slant: its slanted
    // grid).
    const gridShape = () => page.evaluate((prefix) => {
      const pts = document.querySelector(`#${prefix}-slices .checkers polygon`).getAttribute("points")
        .split(" ").map((p) => p.split(",").map(Number));
      const deg = ([x0, y0], [x1, y1]) => Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
      const box = (id) => document.getElementById(id).getBoundingClientRect();
      return {
        rowLine: deg(pts[0], pts[1]), colLine: deg(pts[0], pts[3]), colLineDx: pts[3][0] - pts[0][0],
        titleBottom: box(`${prefix}-subtitle`).bottom, gridTop: unionBox(`#${prefix}-slices .checkers`).top,
        gridRight: unionBox(`#${prefix}-slices .checkers`).right, pickerLeft: box(`${prefix}-plane-picker`).left,
        pieces: document.querySelectorAll(`#${prefix}-slices .pieces > g`).length,
        points: [...document.querySelectorAll(`#${prefix}-slices .checkers polygon, #${prefix}-slices .diag-squares polygon`)]
          .map((p) => p.getAttribute("points")).join(" | "),
      };
    }, prefix);
    // Top View Slant in Basic is the cube's top face: row lines (along the
    // files) at -20 deg, column lines (along the ranks) at -160 deg (up to
    // the left).
    const slantBasic = slant ? await gridShape() : null;
    if (slant) {
      console.log(`top-slant basic: row line ${slantBasic.rowLine.toFixed(2)} deg (want -20), column line ${slantBasic.colLine.toFixed(2)} deg (want -160)`);
      if (Math.abs(slantBasic.rowLine + 20) > 0.01 || Math.abs(slantBasic.colLine + 160) > 0.01) {
        console.error("FAIL: Top View Slant in Basic should draw the cube's top face (row lines at -20 deg, column lines at -160 deg)");
        exitCode = 1;
      }
    }
    await page.locator('#view-mode-picker [data-value="iso"]').click();
    const iso = await gridShape();
    if (prefix === "side") {
      console.log(`${prefix} iso: row line ${iso.rowLine.toFixed(2)} deg (want 20), column line dx ${iso.colLineDx.toFixed(2)}; subtitle bottom ${iso.titleBottom.toFixed(1)}, grid top ${iso.gridTop.toFixed(1)}; grid right ${iso.gridRight.toFixed(1)}, picker left ${iso.pickerLeft.toFixed(1)}; ${iso.pieces} pieces`);
      if (Math.abs(iso.rowLine - 20) > 0.01 || Math.abs(iso.colLineDx) > 0.01 || !(iso.titleBottom <= iso.gridTop)
          || !(iso.gridRight < iso.pickerLeft) || iso.pieces !== pieces) {
        console.error(`FAIL: ${label} in Iso should tilt its row lines 20 deg with vertical column lines, title above and plane picker right of the grid, all ${pieces} pieces drawn`);
        exitCode = 1;
      }
      await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-iso.png`) });
      console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-iso.png`)}`);
      await clickSquare(prefix, cols, clickAt.col, clickAt.row);
      await checkState(`${prefix} iso after clicking square ${clickAt.col},${clickAt.row}`, { ...expected, ...clickAt.cell });
      await clickSquare(prefix, cols, carriedAt.col, carriedAt.row);
      await checkState(`${prefix} iso after clicking the carried cell`, expected);
      const edgesBefore = await page.evaluate((prefix) => document.querySelectorAll(`#${prefix}-slices .edges polygon`).length, prefix);
      if (edgesBefore !== 0) {
        console.error(`FAIL: ${label} in Iso should draw no slab edges (found ${edgesBefore})`);
        exitCode = 1;
      }
      // Iso-X: Side draws the same as in Iso.
      await page.locator('#view-mode-picker [data-value="isoX"]').click();
      const isoX = await gridShape();
      console.log(`${prefix} iso-x: same grid as iso ${isoX.points === iso.points}; ${isoX.pieces} pieces`);
      if (isoX.points !== iso.points || isoX.pieces !== iso.pieces) {
        console.error(`FAIL: ${label} in Iso-X should draw the same as in Iso`);
        exitCode = 1;
      }
    } else if (prefix === "top" || slant) {
      // Iso: Top and Top View Slant draw all 5 level slices (40 squares
      // each, level 5 first, one `.slice` group each) and then the selected
      // level flat (a 6th group). Top: flat rectangles, left to right along
      // an axis tilted 20 degrees down to the right, no slab edges. Top View
      // Slant: slanted slabs stacked top to bottom, left-aligned, each with
      // 13 edge polygons (5 rank-1 faces, 8 file-1 faces). Slices don't
      // overlap. The selected level's slice and the flat slice have halos
      // (#<prefix>-halo-slab, #<prefix>-halo-flat). The flat slice sits at
      // the left edge, clear of every slice: Top's is 5 wide and 8 tall
      // (rank 8 at the top), Top View Slant's 8 wide and 5 tall, rank 8 at
      // the left and file 1 at the bottom. The subtitle is above everything,
      // the plane picker right of the row and left of the separator. Pieces:
      // the cube's, plus the selected level's again in the flat slice.
      // Clicking a square in another level's slice selects only that level;
      // in the selected slice or the flat slice it selects the cell. Iso-X
      // draws the same, without animating.
      const totalPieces = await page.evaluate(() => document.querySelectorAll("#cube > g[transform]").length);
      const sepX = (await separatorInfo()).x;
      const topInfo = () => page.evaluate((prefix) => {
        const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
        const groups = [...document.querySelectorAll(`#${prefix}-slices > .slice`)].sort((a, b) => a.hasAttribute("data-flat") - b.hasAttribute("data-flat") || Number(b.dataset.plane) - Number(a.dataset.plane));
        const halo = (name) => document.getElementById(`${prefix}-halo-${name}`);
        const flatPolys = groups[5] ? [...groups[5].querySelectorAll(".checkers polygon")] : [];
        return {
          groups: groups.length,
          squares: groups.map((g) => g.querySelectorAll(".checkers polygon").length),
          edges: groups.map((g) => g.querySelectorAll(".edges polygon").length),
          boxes: groups.map((g) => rect(g)),
          haloSlab: halo("slab") ? rect(halo("slab")) : null,
          haloFlat: Boolean(halo("flat")?.childElementCount),
          corner: flatPolys[35] ? rect(flatPolys[35]) : null,
          pieces: document.querySelectorAll(`#${prefix}-slices .pieces > g`).length,
          flatPieces: groups[5] ? groups[5].querySelectorAll(".pieces > g").length : -1,
          subtitleBottom: rect(document.getElementById(`${prefix}-subtitle`)).bottom,
          picker: rect(document.getElementById(`${prefix}-plane-picker`)),
          phase: document.getElementById(`${prefix}-view`).getAttribute("data-iso-x-phase"),
          points: [...document.querySelectorAll(`#${prefix}-slices .checkers polygon`)].map((p) => p.getAttribute("points")).join(" | "),
        };
      }, prefix);
      const t = await topInfo();
      const row = t.boxes.slice(0, 5), flat = t.boxes[5];
      const mid = (b) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
      const separate = row.slice(1).every((b, i) => slant
        ? b.top > row[i].bottom && Math.abs(b.left - row[i].left) < 1
        : b.left > row[i].right && mid(b).y > mid(row[i]).y);
      const axisDeg = Math.atan2(mid(row[4]).y - mid(row[0]).y, mid(row[4]).x - mid(row[0]).x) * 180 / Math.PI;
      const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const selected = row[5 - expected.level];
      const haloOnSelected = t.haloSlab && t.haloSlab.left < selected.left && t.haloSlab.right > selected.right
        && t.haloSlab.top < selected.top && t.haloSlab.bottom > selected.bottom;
      const flatShape = flat.bottom - flat.top > flat.right - flat.left;
      // The (rank 8, file 1) square: the flat slice's top left corner (Top and Top View Slant alike).
      const cell = t.corner ? t.corner.right - t.corner.left : 0;
      const cornerOk = t.corner && t.corner.left - flat.left < 2
        && t.corner.top - flat.top < 2;
      const checks = {
        squares: t.groups === 6 && t.squares.every((n) => n === 40),
        edges: t.edges.slice(0, 5).every((n) => n === (slant ? 13 : 0)) && t.edges[5] === 0,
        separate, axis: slant || Math.abs(axisDeg - 20) < 1,
        halo: Boolean(haloOnSelected) && t.haloFlat,
        flat: row.every((b) => !overlaps(b, flat)) && flat.left <= Math.min(...row.map((b) => b.left)) + 1 && flatShape && cornerOk,
        title: t.subtitleBottom <= Math.min(...t.boxes.map((b) => b.top)),
        picker: t.picker.left > Math.max(...row.map((b) => b.right)) && t.picker.right < sepX,
        pieces: t.pieces === totalPieces + t.flatPieces && t.flatPieces > 0,
      };
      console.log(`${prefix} iso: squares ${t.squares.join(",")}; edges ${t.edges.join(",")}; axis ${slant ? "vertical" : axisDeg.toFixed(2) + " deg"}; flat ${(flat.right - flat.left).toFixed(0)}x${(flat.bottom - flat.top).toFixed(0)} (cell ${cell.toFixed(1)}); ${t.pieces} pieces (cube ${totalPieces}); ${JSON.stringify(checks)}`);
      if (Object.values(checks).some((ok) => !ok)) {
        console.error(`FAIL: ${label} in Iso should draw its 5 levels exploded (${slant ? "stacked slabs" : "a row along 20 deg"}), the selected one haloed, the selected level flat at the left, title above and picker right`);
        exitCode = 1;
      }
      await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-iso.png`) });
      console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-iso.png`)}`);
      // Clicks: the slice groups are level 5..1, then the flat slice (6th).
      const clickIn = async (groupIndex, col, row) => {
        const c = await page.evaluate(({ prefix, groupIndex, i }) => {
          const r = [...document.querySelectorAll(`#${prefix}-slices > .slice`)].sort((a, b) => a.hasAttribute("data-flat") - b.hasAttribute("data-flat") || Number(b.dataset.plane) - Number(a.dataset.plane))[groupIndex]
            .querySelectorAll(".checkers polygon")[i].getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }, { prefix, groupIndex, i: (row - 1) * cols + (col - 1) });
        await page.mouse.click(c.x, c.y);
      };
      await clickIn(0, 2, 3);
      await checkState(`${prefix} iso after clicking a square in level 5's slice`, { ...expected, level: 5 });
      const moved = await topInfo();
      const haloMoved = moved.haloSlab && moved.haloSlab.top < moved.boxes[0].top && moved.haloSlab.bottom > moved.boxes[0].bottom;
      await clickIn(0, clickAt.col, clickAt.row);
      await checkState(`${prefix} iso after clicking square ${clickAt.col},${clickAt.row} in the selected slice`, { ...expected, ...clickAt.cell, level: 5 });
      await page.locator(`#${prefix}-plane-picker [data-value="${expected.level}"]`).click();
      await clickIn(5, carriedAt.col, carriedAt.row);
      await checkState(`${prefix} iso after clicking the carried cell in the flat slice`, expected);
      if (!haloMoved) {
        console.error(`FAIL: ${label} in Iso should move the halo to level 5's slice when it is picked`);
        exitCode = 1;
      }
      // Iso-X: Top View Slant animates like Front View; Top draws the
      // same as in Iso, still.
      if (slant) {
        await checkIsoXAnimation(prefix, { label, slabs: 5, squares: 240, edges: 65 });
      } else {
        const isoBefore = await topInfo();
        await page.locator('#view-mode-picker [data-value="isoX"]').click();
        await page.waitForTimeout(300);
        const isoX = await topInfo();
        console.log(`${prefix} iso-x: same as iso ${isoX.points === isoBefore.points}; phase ${isoX.phase}`);
        if (isoX.points !== isoBefore.points || isoX.phase !== "static") {
          console.error(`FAIL: ${label} in Iso-X should draw the same as in Iso, without animating`);
          exitCode = 1;
        }
      }
    } else {
      // Iso: Front draws all 8 rank
      // slices (25 squares each, rank 8 first), left to right along an axis
      // tilted 20 degrees clockwise (down to the right), not touching, each an
      // Iso slice (row lines -20 degrees, column lines vertical), all the same
      // size, the selected rank's surrounded by a halo about half a cell wide
      // (#front-halo, behind the slabs), with every rank's pieces; the
      // subtitle above them and the plane picker right of them, left of the
      // separator. Clicking a square in another slice selects only that rank
      // (the cell's level and file stay), moving the halo to its slice;
      // clicking a square in the haloed slice selects that cell. After the row
      // (squares 200..224), the selected rank is also drawn flat: a square
      // grid in the lower left corner, left-aligned with the row and below
      // every slice it shares x with, with that rank's pieces (so the view
      // draws the cube's pieces plus the selected rank's again); clicking it
      // selects a cell. Each row slice is a slab one cell thick: 10 edge
      // polygons (5 top, 5 left) per slice in #front-edges, only exploded,
      // reaching up and left of its face but not into the previous slice; the
      // flat slice is left-aligned with the first slab's back edge.
      const exploded = () => page.evaluate(() => {
        const polys = [...document.querySelectorAll("#front-slices .checkers polygon")];
        const pts = polys.map((p) => p.getAttribute("points").split(" ").map((q) => q.split(",").map(Number)));
        const deg = ([x0, y0], [x1, y1]) => Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI;
        const slices = [];
        for (let i = 0; i < Math.min(pts.length, 200); i += 25) {
          const all = pts.slice(i, i + 25).flat();
          const xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
          slices.push({
            minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys),
            cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2,
            rowLine: deg(pts[i][0], pts[i][1]), colLineDx: pts[i][3][0] - pts[i][0][0],
          });
        }
        const box = (id) => document.getElementById(id).getBoundingClientRect();
        const ctm = document.getElementById("front-slices").getScreenCTM();
        // The flat slice, and the pieces drawn inside it and inside the large
        // (row) slice, by their icons' translate.
        const flatPts = pts.slice(200);
        const fx = flatPts.flat().map((q) => q[0]), fy = flatPts.flat().map((q) => q[1]);
        const flat = flatPts.length ? {
          squares: flatPts.length,
          minX: Math.min(...fx), maxX: Math.max(...fx), minY: Math.min(...fy), maxY: Math.max(...fy),
          rowLine: deg(flatPts[0][0], flatPts[0][1]), colLineDx: flatPts[0][3][0] - flatPts[0][0][0],
        } : null;
        const iconAt = [...document.querySelectorAll("#front-slices .pieces > g")].map((g) => {
          const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(g.getAttribute("transform"));
          return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
        }).filter(Boolean);
        const inBox = (b) => iconAt.filter((q) => q.x > b.minX && q.x < b.maxX && q.y > b.minY && q.y < b.maxY).length;
        const edgePts = [...document.querySelectorAll("#front-slices .edges polygon")]
          .map((p) => p.getAttribute("points").split(" ").map((q) => q.split(",").map(Number)));
        const edgeSlabs = [];
        // Each slab's 5 top faces, then its 5 left faces.
        for (let i = 0; i < edgePts.length; i += 10) {
          const ep = edgePts.slice(i, i + 10).flat();
          const xs = ep.map((q) => q[0]);
          edgeSlabs.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ep.map((q) => q[1])) });
        }
        return {
          edges: edgePts.length, edgeSlabs,
          squares: polys.length, slices, flat,
          flatPieces: flat ? inBox(flat) : 0,
          slicePieces: slices.map(inBox),
          pieces: document.querySelectorAll("#front-slices .pieces > g").length,
          subtitleBottom: box("front-subtitle").bottom, checkersTop: unionBox("#front-slices .checkers").top,
          checkersRight: unionBox("#front-slices .checkers").right, pickerLeft: box("front-plane-picker").left,
          pickerRight: box("front-plane-picker").right, sepX: box("widget-separator").left,
          pickerTop: box("front-plane-picker").top, pickerBottom: box("front-plane-picker").bottom,
          checkersBottomRow: Math.max(...[...document.querySelectorAll("#front-slices .edges polygon"), ...polys.slice(0, 200)]
            .map((p) => p.getBoundingClientRect().bottom)),
          edgesTop: unionBox("#front-slices .edges").top,
          frontTitleY: Number(document.getElementById("front-title").getAttribute("y")),
          topTitleY: Number(document.getElementById("top-title").getAttribute("y")),
          scale: ctm.a,
          halo: (() => {
            const h = document.getElementById("front-halo-slab");
            const b = h && h.childElementCount ? h.getBBox() : null;
            return b && { minX: b.x, maxX: b.x + b.width, minY: b.y, maxY: b.y + b.height };
          })(),
          flatHalo: (() => {
            const h = document.getElementById("front-halo-flat");
            const b = h && h.childElementCount ? h.getBBox() : null;
            return b && { minX: b.x, maxX: b.x + b.width, minY: b.y, maxY: b.y + b.height };
          })(),
          cell: Math.hypot(pts[0][1][0] - pts[0][0][0], pts[0][1][1] - pts[0][0][1]),
        };
      });
      const totalPieces = await page.evaluate(() => document.querySelectorAll("#cube > g[transform]").length);
      const checkExploded = async (selectedRank, name) => {
        const x = await exploded();
        const widths = x.slices.map((sl) => sl.maxX - sl.minX);
        const selIdx = 8 - selectedRank;
        const ordered = x.slices.every((sl, i) => i === 0 || sl.minX > x.slices[i - 1].maxX);
        const axisDeg = Math.atan2(x.slices[7].cy - x.slices[0].cy, x.slices[7].cx - x.slices[0].cx) * 180 / Math.PI;
        // Points are rounded to 0.01, so the small slices' angles are only that
        // close.
        const tilts = x.slices.every((sl) => Math.abs(sl.rowLine + 20) < 0.1 && Math.abs(sl.colLineDx) < 0.02);
        const equal = widths.every((w) => Math.abs(w - widths[0]) < 0.5);
        console.log(`front iso (${name}): ${x.squares} squares in ${x.slices.length} slices; widths ${widths.map((w) => w.toFixed(1)).join(" ")} (equal ${equal}); separate ${ordered}; axis ${axisDeg.toFixed(2)} deg; slice tilts ok ${tilts}; ${x.pieces} pieces (cube ${totalPieces}); subtitle bottom ${x.subtitleBottom.toFixed(1)} vs top ${x.checkersTop.toFixed(1)}; slices right ${x.checkersRight.toFixed(1)}, picker ${x.pickerLeft.toFixed(1)}..${x.pickerRight.toFixed(1)}, separator ${x.sepX.toFixed(1)}`);
        const rankPieces = x.slicePieces[selIdx];
        if (x.squares !== 225 || x.slices.length !== 8 || !equal || !ordered
            || Math.abs(axisDeg - 20) > 1 || !tilts || x.pieces !== totalPieces + rankPieces || !(x.subtitleBottom <= x.checkersTop)
            || !(x.checkersRight < x.pickerLeft) || !(x.pickerRight < x.sepX)) {
          console.error(`FAIL: Front View in Iso (${name}) should show 8 separate Iso rank slices, rank 8 first, along a +20 degree axis, all the same size, all pieces, subtitle above, plane picker between the slices and the separator`);
          exitCode = 1;
        }
        const slabsClear = x.edgeSlabs.length === 8 && x.edgeSlabs.every((e, i) =>
          e.minX < x.slices[i].minX && (i === 0 || e.minX > x.slices[i - 1].maxX));
        console.log(`front iso (${name}) slabs: ${x.edges} edge polygons; clear of each other ${slabsClear}`);
        if (x.edges !== 80 || !slabsClear) {
          console.error(`FAIL: Front View in Iso (${name}) should draw each of the 8 slices as a slab (10 edge polygons each) not touching the previous one`);
          exitCode = 1;
        }
        // The halo surrounds the selected slab (face plus edges) by about half
        // a cell on every side.
        const slab = { ...x.edgeSlabs[selIdx], minY: Math.min(x.slices[selIdx].minY, x.edgeSlabs[selIdx].minY), maxY: x.slices[selIdx].maxY };
        const h = x.halo;
        const margins = h ? [slab.minX - h.minX, h.maxX - slab.maxX, slab.minY - h.minY, h.maxY - slab.maxY] : [];
        const haloOk = h && margins.every((m) => Math.abs(m - x.cell / 2) < 0.5);
        console.log(`front iso (${name}) halo: ${h ? `margins ${margins.map((m) => m.toFixed(2)).join(" ")} (cell ${x.cell.toFixed(2)})` : "missing"}`);
        if (!haloOk) {
          console.error(`FAIL: Front View in Iso (${name}) should surround rank ${selectedRank}'s slab with a halo half a cell wide`);
          exitCode = 1;
        }
        // The row sits high: its title level with Top View's, and the plane
        // picker centered on the row's height.
        const rowTop = Math.min(x.checkersTop, x.edgesTop);
        const pickerMid = (x.pickerTop + x.pickerBottom) / 2, rowMid = (rowTop + x.checkersBottomRow) / 2;
        console.log(`front iso (${name}) placement: title y ${x.frontTitleY.toFixed(1)} (top view ${x.topTitleY.toFixed(1)}); picker center ${pickerMid.toFixed(1)}, row ${rowTop.toFixed(1)}..${x.checkersBottomRow.toFixed(1)}`);
        if (Math.abs(x.frontTitleY - x.topTitleY) > 1 || Math.abs(pickerMid - rowMid) > 1) {
          console.error(`FAIL: Front View in Iso (${name}) should put its title level with Top View's and center the plane picker on the row's height`);
          exitCode = 1;
        }
        const f = x.flat;
        const fw = f.maxX - f.minX, fh = f.maxY - f.minY;
        // The flat slice has a halo as wide as the slab's.
        const fh2 = x.flatHalo;
        const flatMargins = fh2 ? [f.minX - fh2.minX, fh2.maxX - f.maxX, f.minY - fh2.minY, fh2.maxY - f.maxY] : [];
        console.log(`front iso (${name}) flat halo: ${fh2 ? `margins ${flatMargins.map((m) => m.toFixed(2)).join(" ")}` : "missing"}`);
        if (!fh2 || !flatMargins.every((m) => Math.abs(m - x.cell / 2) < 0.5)) {
          console.error(`FAIL: Front View in Iso (${name}) should surround the flat slice with a halo as wide as the selected slab's`);
          exitCode = 1;
        }
        const clear = x.slices.every((sl) => sl.minX >= f.maxX || sl.maxY < f.minY);
        console.log(`front iso (${name}) flat slice: ${f.squares} squares; ${fw.toFixed(1)} x ${fh.toFixed(1)}; row line ${f.rowLine.toFixed(2)} deg, column dx ${f.colLineDx.toFixed(2)}; left ${f.minX.toFixed(1)} (row ${x.edgeSlabs[0].minX.toFixed(1)}); below the row ${clear}; ${x.flatPieces} pieces (rank ${selectedRank}'s slice ${rankPieces})`);
        if (f.squares !== 25 || Math.abs(fw - fh) > 0.5 || Math.abs(f.rowLine) > 0.01 || Math.abs(f.colLineDx) > 0.01
            || Math.abs(f.minX - x.edgeSlabs[0].minX) > 0.5 || !clear || x.flatPieces !== rankPieces) {
          console.error(`FAIL: Front View in Iso (${name}) should also draw rank ${selectedRank} flat (a square grid) at 80% size, left-aligned with rank 8's slab, below the row, with its pieces`);
          exitCode = 1;
        }
      };
      await checkExploded(CARRIED.rank, `rank ${CARRIED.rank} selected`);
      await page.screenshot({ path: path.join(outDir, "screenshot-front-iso.png") });
      console.log(`screenshot: ${path.join(outDir, "screenshot-front-iso.png")}`);
      // Clicks the middle square (file 3, level 3) of the slice at index
      // `i` (rank 8 - i): square index i * 25 + 2 * 5 + 2.
      const clickMiddle = async (i) => {
        const target = await page.evaluate((i) => {
          const r = document.querySelectorAll("#front-slices .checkers polygon")[i * 25 + 12].getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }, i);
        await page.mouse.click(target.x, target.y);
      };
      await clickMiddle(3);
      await checkState("front iso after clicking rank 5's (small) slice", { ...expected, rank: 5 });
      await checkExploded(5, "rank 5 selected");
      await clickMiddle(3);
      await checkState("front iso after clicking rank 5's (haloed) slice", { ...expected, level: 3, rank: 5, file: 3 });
      // Clicking flat square (4, 2) selects file 4, level 2 of rank 5.
      {
        const target = await page.evaluate(() => {
          const r = document.querySelectorAll("#front-slices .checkers polygon")[200 + 5 + 3].getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
        await page.mouse.click(target.x, target.y);
      }
      await checkState("front iso after clicking the flat slice's square 4,2", { ...expected, level: 2, rank: 5, file: 4 });
      await page.screenshot({ path: path.join(outDir, "screenshot-front-iso-rank5.png") });
      console.log(`screenshot: ${path.join(outDir, "screenshot-front-iso-rank5.png")}`);
      await page.locator('#front-plane-picker [data-value="8"]').click();
      await clickSquare(prefix, cols, carriedAt.col, carriedAt.row);
      await checkState("front back in iso, carried cell restored", expected);
      await checkIsoXAnimation("front", { label: "Front View", slabs: 8, squares: 225, edges: 80 });
    }
    await page.locator('#view-mode-picker [data-value="basic"]').click();
    const basic = await gridShape();
    if (slant ? basic.points !== slantBasic.points : Math.abs(basic.rowLine) > 0.01 || Math.abs(basic.colLineDx) > 0.01) {
      console.error(`FAIL: ${label} back in Basic should draw ${slant ? "the same slanted grid" : "a square grid"}`);
      exitCode = 1;
    }
  }

  await viewRows.nth(0).click();
  const displayCube = await sceneDisplay();
  console.log(`display after re-selecting cube: ${JSON.stringify(displayCube)}`);
  if (!showsOnly(displayCube, "cube")) {
    console.error("FAIL: re-selecting Cube View did not restore the cube");
    exitCode = 1;
  }
  await checkState("cube after switching", { ...CUBE_INIT, ...CARRIED, show3dDiagonals: true });
  const cubeTitle = await shownTitles();
  console.log(`cube: titles shown ${JSON.stringify(cubeTitle.shown)}; title bottom ${cubeTitle.bottom?.toFixed(1)}, cube top ${cubeTitle.gridTop?.toFixed(1)}`);
  if (JSON.stringify(cubeTitle.shown) !== JSON.stringify(["Cube View"]) || !(cubeTitle.bottom <= cubeTitle.gridTop)) {
    console.error("FAIL: Cube View should show only its title, above the cube");
    exitCode = 1;
  }
  const diagDisplayCube = await page.locator("#diag-squares").getAttribute("display");
  if (diagDisplayCube !== "inline") {
    console.error("FAIL: diag overlay should stay shown after switching to cube-view");
    exitCode = 1;
  }

  if (consoleErrors.length) {
    console.error("FAIL: console errors:", JSON.stringify(consoleErrors));
    exitCode = 1;
  } else {
    console.log("no console errors");
  }

  await browser.close();
} catch (err) {
  console.error("FAIL:", err);
  exitCode = 1;
} finally {
  cleanup();
}

process.exit(exitCode);
