#!/usr/bin/env node
// Driver for Chess 321 (formerly x3d-chess and clc-26-004, the "5x5x8 Cube"
// isometric SVG visualization): starts the Vite dev server, drives the app with
// Playwright/Chromium, takes screenshots, exercises the plane picker,
// view-option and view mode picker widgets, and reports console errors.
//
// Usage:
//   node .claude/skills/run-clc-26-004/driver.mjs [outDir]
//
// outDir defaults to this skill directory. Writes screenshot.png there.
// Combo View's checks are in combo.mjs, on its own port, so the two can run at
// the same time.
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
// The checks expect the real starting position, whatever DEFAULT_LAYOUT is in
// src/gameState/gameState.ts.
const PAGE_URL = `${BASE_URL}?layout=initial`;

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
  await page.goto(PAGE_URL);
  await page.waitForSelector("#front-slices .checkers polygon");

  await page.screenshot({ path: path.join(outDir, "screenshot.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot.png")}`);

  // pick(field, value) sets one coordinate of the selected cell with a plane
  // picker: it switches to the view that has the field's picker, clicks the
  // numeral, and switches back. shownValue reads a coordinate from the plane
  // pickers.
  const FIELD_VIEWS = { rank: "front", level: "top", file: "side" };
  const FIELD_MAX = { level: 5, rank: 8, file: 5 };
  const VIEW_ROWS = ["front", "top", "side", "combo"];    // the view selector's rows
  const pick = async (field, value) => {
    const shown = await page.evaluate((views) =>
      views.find((v) => document.getElementById(`${v}-view`).getAttribute("display") === "inline"), VIEW_ROWS);
    const view = FIELD_VIEWS[field];
    const show = (v) => page.locator('#view-option rect[style*="cursor: pointer"]').nth(VIEW_ROWS.indexOf(v)).click();
    if (view !== shown) await show(view);
    await page.locator(`#${view}-plane-picker [data-value="${value}"]`).click();
    if (view !== shown) await show(shown);
  };
  // The selected cell, read from the plane pickers' highlighted numerals
  // (Front's picker shows the rank, Top's the level, Side's the file; hidden
  // views are refreshed too). The cell display no longer shows coordinates.
  const PICKER_VIEWS = { level: "top", rank: "front", file: "side" };
  const shownValue = (field) => page.evaluate((view) => {
    const hl = [...document.querySelectorAll(`#${view}-plane-picker > rect[display="inline"]`)]
      .filter((r) => r.nextElementSibling?.tagName === "text");
    return hl.length === 1 ? hl[0].nextElementSibling.textContent : `?${hl.length}`;
  }, PICKER_VIEWS[field]);

  // The cell display's coordinate readouts are disabled (SHOW_COORDINATES in
  // src/display/widgets/cellDisplay.ts), so their elements aren't built.
  if (await page.locator("#cell-display-coords, #cell-display-level, #cell-display-level-label").count() !== 0) {
    console.error("FAIL: the cell display should not show coordinates");
    exitCode = 1;
  }

  // The cell indicator cube was removed (see docs/removed-widgets.md).
  if (await page.locator("#cell-indicator-cube").count() !== 0) {
    console.error("FAIL: there should be no cell indicator cube");
    exitCode = 1;
  }

  // The app starts in Front View at its initial cell (level 3, rank 1,
  // file 3; initDisplayStates in src/display/displayState.ts).
  const startView = await page.evaluate(() => ["front-view", "top-view", "side-view", "combo-view", "not-implemented"]
    .filter((id) => document.getElementById(id).getAttribute("display") === "inline").join(","));
  const startCell = [await shownValue("level"), await shownValue("rank"), await shownValue("file")];
  console.log(`start: view ${startView}; cell ${startCell.join(",")}`);
  if (startView !== "front-view" || startCell.join(",") !== "3,1,3") {
    console.error("FAIL: the app should start in Front View at cell 3,1,3");
    exitCode = 1;
  }
  // The checks below start from cell 1,4,1.
  await pick("level", 1);
  await pick("rank", 4);
  await pick("file", 1);

  // Representative interaction: pick level 2 and confirm the cell display's
  // level changes (1 -> 2).
  const before = await shownValue("level");
  await pick("level", 2);
  const after = await shownValue("level");
  console.log(`focus level: ${before} -> ${after}`);
  if (before !== "1" || after !== "2") {
    console.error("FAIL: picking level 2 did not change the cell display's level from 1 to 2");
    exitCode = 1;
  }

  await page.screenshot({ path: path.join(outDir, "screenshot-level2.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot-level2.png")}`);

  // The diag-square overlay (Front View's, shown at startup) defaults to on;
  // confirm that, and that no widget controls it (the diag toggle was removed).
  const frontDiagDisplay = () => page.evaluate(() => [...new Set([...document.querySelectorAll("#front-slices .diag-squares")]
    .map((g) => g.getAttribute("display")))].join(","));
  const sampleDiagColors = () => page.$$eval("#front-slices .diag-squares polygon", (els) => {
    const set = new Set();
    for (const el of els) {
      const stroke = el.getAttribute("stroke");
      if (stroke) set.add(stroke);
    }
    return [...set];
  });

  const diagDisplayBefore = await frontDiagDisplay();
  console.log(`diag overlay display (default): ${diagDisplayBefore}`);
  if (diagDisplayBefore !== "inline") {
    console.error("FAIL: diag overlay should default to shown (display=inline)");
    exitCode = 1;
  }

  const diagColors = await sampleDiagColors();
  const diagToggles = await page.locator("#diag-toggle").count();
  console.log("diag square colors (hex):", diagColors.join(" | ") || "(none)");
  if (diagColors.length === 0 || diagToggles !== 0) {
    console.error("FAIL: the diag overlay should have colored squares, and there should be no diag toggle widget");
    exitCode = 1;
  }

  await page.screenshot({ path: path.join(outDir, "screenshot-diag-on.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot-diag-on.png")}`);

  // The view-option widget has one click target per row, in order Front,
  // Top, Side, Combo (see buildViewOption in src/display/widgets/viewOption.ts;
  // Combo is checked by combo.mjs). The first three are slice views (one slice of the cube seen straight
  // on — see SLICE_VIEWS in src/display/drawSlice/drawSlice.ts). Picking one
  // should show only that view's group, keep the selected cell but reset
  // the other displayState fields to the view's initial state
  // (initDisplayStates in src/display/displayState.ts; checked through the
  // cell display), and move no widget. Its piece icons must be the
  // same size as the other views', and its own diag overlay must be shown in
  // the same colors as Front's at startup.
  const viewRows = page.locator('#view-option rect[style*="cursor: pointer"]');
  const sceneDisplay = () => page.evaluate(() => Object.fromEntries(
    ["front-view", "side-view", "top-view", "combo-view", "not-implemented"].map((id) =>
      [id, document.getElementById(id).getAttribute("display")])));
  const showsOnly = (display, id) =>
    Object.entries(display).every(([k, v]) => v === (k === id ? "inline" : "none"));
  const widgetBoxes = () => page.evaluate(() =>
    ["cell-display", "view-option", "view-mode-picker"].map((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      // Position only: sizes can change with content, which isn't a move.
      return `${id}:${r.x.toFixed(1)},${r.y.toFixed(1)}`;
    }).join(" "));
  // On-screen size of the first piece icon in a view's group.
  const iconSize = (sel) => page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return `${r.width.toFixed(1)}x${r.height.toFixed(1)}`;
  }, sel);
  // The slabs' edges along the ranks run 30 degrees down to the right, those
  // along the files 30 degrees up to the right, those along the levels
  // vertical.
  const checkAngles = async (prefix, label) => {
    const angles = await page.evaluate((prefix) => {
      const parse = (p) => p.getAttribute("points").split(" ").map((q) => q.split(",").map(Number));
      // Degrees from horizontal, positive up to the right, in (-90, 90].
      const deg = (a, b) => { const d = Math.atan2(a[1] - b[1], b[0] - a[0]) * 180 / Math.PI; return d > 90.5 ? d - 180 : d < -89.5 ? d + 180 : d; };
      const slab = document.querySelector(`#${prefix}-slices > .slice[data-plane]`);
      const square = parse(slab.querySelector(".checkers polygon")), edge = parse(slab.querySelector(".edges polygon"));
      return [deg(square[0], square[1]), deg(square[0], square[3]), deg(edge[0], edge[3])];
    }, prefix);
    // The angles of the columns, the rows and the slab depth.
    const want = { front: [30, 90, -30], top: [30, -30, 90], side: [-30, 90, 30] }[prefix];
    console.log(`${prefix} open: column, row and depth angles ${angles.map((a) => a.toFixed(1)).join(",")} (want ${want.join(",")})`);
    if (!angles.every((a, i) => Math.abs(a - want[i]) < 0.1)) {
      console.error(`FAIL: ${label}'s slabs should have rank and file edges at 30 degrees`);
      exitCode = 1;
    }
  };
  // The view modes only move the slabs (data-explode-phase and
  // data-explode-fraction on #<prefix>-view). open: spread apart, static.
  // closed: one solid cube, static (fraction 0, each slab's face one cell
  // along the axis from the one behind it, the selected slab's halo hidden).
  // active loops: hold closed (800 ms), expand easing in and out (1200 ms),
  // hold open (5000 ms), contract (300 ms), then again. Each slab's group is
  // moved by a translate, keeping the row centered on open's; partway,
  // neighboring faces are cell + f * (full - cell) apart. The selected
  // slab's halo (#<prefix>-halo-slab) fades in at the end of the expansion
  // and out over the contraction; the flat slice's halo always shows. The
  // title, plane picker and flat slice never move. Returning to active
  // restarts it at closed. Starts and ends in open.
  // Each view's closed cube (see rowInfo), compared after all three ran.
  const closedCubes = {};
  const checkModes = async (prefix, { label, slabs: slabCount, squares: squareCount, edges: edgeCount, field, expected }) => {
  const rowInfo = () => page.evaluate(({ prefix, slabCount }) => {
    const parse = (p) => p.getAttribute("points").split(" ").map((q) => q.split(",").map(Number));
    const groups = [...document.querySelectorAll(`#${prefix}-view .slice`)].sort((a, b) => a.hasAttribute("data-flat") - b.hasAttribute("data-flat") || Number(b.dataset.plane) - Number(a.dataset.plane));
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
    // On screen: the flat slice is docked in the widget column, so it's in
    // other coordinates than the slabs.
    const flatBox = groups[slabCount]?.getBoundingClientRect();
    return {
      // Whether the flat slice's bounding box is clear of every slab's.
      flatClear: Boolean(flatBox) && slabs.every((g) => {
        const b = g.getBoundingClientRect();
        return b.right < flatBox.left || b.left > flatBox.right || b.bottom < flatBox.top || b.top > flatBox.bottom;
      }),
      phase: view.getAttribute("data-explode-phase"), f: Number(view.getAttribute("data-explode-fraction")),
      haloOpacity: slabHalo ? Number(slabHalo.getAttribute("opacity") ?? 1) : null,
      flatHalo: Boolean(document.getElementById(`${prefix}-halo-flat`)?.childElementCount),
      squares: document.querySelectorAll(`#${prefix}-view .checkers polygon`).length,
      edges: document.querySelectorAll(`#${prefix}-view .edges polygon`).length,
      box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)],
      // Each drawn face's brightness filter (1 when none): the slab face
      // (checkers) and its side faces, by the cube face they are (see
      // closedCubes).
      shading: (() => {
        const b = (el) => Number(/brightness\(([\d.]+)\)/.exec(el?.getAttribute("style") ?? "")?.[1] ?? 1);
        return { face: b(slabs[0].querySelector(".checkers")), sides: [...slabs[0].querySelectorAll(".edges > g")].map(b) };
      })(),
      faces, cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2,
      cell: Math.hypot(first[1][0] - first[0][0], first[1][1] - first[0][1]),
      fixed: [title.getAttribute("x"), title.getAttribute("y"),
        document.getElementById(`${prefix}-plane-picker`).getAttribute("transform"),
        groups[slabCount] ? [...groups[slabCount].querySelectorAll(".checkers polygon")].map((p) => p.getAttribute("points")).join(" ") : "",
        groups[slabCount]?.getAttribute("transform") ?? ""].join(" | "),
    };
  }, { prefix, slabCount });
  const phaseAttr = () => page.evaluate((prefix) => document.getElementById(`${prefix}-view`).getAttribute("data-explode-phase"), prefix);
  const openRow = await rowInfo();
  const spacing = (r) => r.faces.slice(1).map((q, i) => Math.hypot(q.x - r.faces[i].x, q.y - r.faces[i].y));
  const near = (a, b, tol) => Math.abs(a - b) < tol;
  const samePlaces = (a, b) => a.fixed === b.fixed
    && a.faces.every((q, i) => near(q.x, b.faces[i].x, 0.05) && near(q.y, b.faces[i].y, 0.05));
  const isClosed = (r) => r.f === 0 && r.haloOpacity === 0 && spacing(r).every((d) => near(d, r.cell, 0.5));

  await page.locator('#view-mode-picker [data-value="closed"]').click();
  const closed = await rowInfo();
  await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-closed.png`) });
  console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-closed.png`)}`);
  await page.waitForTimeout(1000);
  const closedLater = await rowInfo();
  const closedChecks = {
    closed: isClosed(closed), static: closed.phase === "static" && closedLater.phase === "static" && samePlaces(closed, closedLater),
    fixed: closed.fixed === openRow.fixed, centered: near(closed.cx, openRow.cx, 1) && near(closed.cy, openRow.cy, 1),
    complete: closed.squares === squareCount && closed.edges === edgeCount && closed.flatHalo, flatClear: closed.flatClear,
  };
  closedCubes[prefix] = closed;
  console.log(`${prefix} closed: spacing ${spacing(closed)[0].toFixed(1)} (cell ${closed.cell.toFixed(1)}); ${JSON.stringify(closedChecks)}`);
  if (Object.values(closedChecks).some((ok) => !ok)) {
    console.error(`FAIL: ${label} in closed should show the slabs as one solid cube, not moving, without the selected slab's halo, with the title, plane picker and flat slice where open has them`);
    exitCode = 1;
  }
  // Clicking a side face of plane 4's slab (not the selected one) selects
  // that plane; picking the plane back restores the cell.
  const face = await page.evaluate((prefix) => {
    const b = document.querySelector(`#${prefix}-slices [data-plane="4"] .edges polygon`).getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }, prefix);
  await page.mouse.click(face.x, face.y);
  await checkState(`${prefix} closed after clicking ${field} 4's side face`, { ...expected, [field]: 4 });
  if (!isClosed(await rowInfo())) {
    console.error(`FAIL: ${label} should stay closed when another ${field} is picked`);
    exitCode = 1;
  }
  await page.locator(`#${prefix}-plane-picker [data-value="${expected[field]}"]`).click();
  await checkState(`${prefix} closed, ${field} restored`, expected);

  const tClick = Date.now();
  await page.locator('#view-mode-picker [data-value="active"]').click();
  const at = {};
  const waitPhase = async (ph, timeout) => {
    await page.waitForFunction(({ prefix, ph }) => document.getElementById(`${prefix}-view`).getAttribute("data-explode-phase") === ph,
      { prefix, ph }, { timeout, polling: 10 });
    at[ph] = Date.now() - tClick;
  };
  const shot = async (name) => {
    await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-active-${name}.png`) });
    console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-active-${name}.png`)}`);
  };
  await waitPhase("closed", 500);
  const activeClosed = await rowInfo();
  await shot("closed");
  await waitPhase("expand", 3000);
  // Sample about halfway through the expansion.
  await page.waitForTimeout(500);
  const mid = await rowInfo();
  await shot("expanding");
  await waitPhase("open", 3000);
  const activeOpen = await rowInfo();
  await shot("open");
  await waitPhase("contract", 7000);
  await waitPhase("closed", 2000);
  const again = await rowInfo();
  const full = spacing(openRow), sClosed = spacing(activeClosed), sMid = spacing(mid), sOpen = spacing(activeOpen);
  const checks = {
    closed: activeClosed.phase === "closed" && isClosed(activeClosed) && samePlaces(activeClosed, closed),
    midway: mid.phase === "expand" && mid.f > 0 && mid.f < 1
      && sMid.every((d, i) => near(d, activeClosed.cell + mid.f * (full[i] - activeClosed.cell), 0.5)),
    open: activeOpen.phase === "open" && activeOpen.f === 1 && samePlaces(activeOpen, openRow),
    againClosed: isClosed(again),
    centered: [activeClosed, mid, activeOpen, again].every((r) => near(r.cx, openRow.cx, 1) && near(r.cy, openRow.cy, 1)),
    fixed: [activeClosed, mid, activeOpen, again].every((r) => r.fixed === openRow.fixed),
    complete: [activeClosed, mid, activeOpen, again].every((r) => r.squares === squareCount && r.edges === edgeCount && r.flatHalo),
    flatClear: [activeClosed, mid, activeOpen, again].every((r) => r.flatClear),
    halo: activeClosed.haloOpacity === 0 && again.haloOpacity === 0 && activeOpen.haloOpacity === 1 && openRow.haloOpacity === 1,
    // From the click: expand at ~800 ms, open at ~2000, contract at
    // ~7000, closed again at ~7300 (polling and screenshots run late).
    timing: at.expand > 700 && at.expand < 1200 && at.open > 1900 && at.open < 2400
      && at.contract > 6900 && at.contract < 7500 && at.closed > 7200 && at.closed < 7800,
  };
  console.log(`${prefix} active: spacing closed ${sClosed[0].toFixed(1)} (cell ${activeClosed.cell.toFixed(1)}), at f ${mid.f} ${sMid[0].toFixed(1)}, open ${sOpen[0].toFixed(1)} (open mode ${full[0].toFixed(1)}); halo opacity ${activeClosed.haloOpacity}/${mid.haloOpacity}/${activeOpen.haloOpacity}/${again.haloOpacity}; phases at expand ${at.expand}, open ${at.open}, contract ${at.contract}, closed ${at.closed} ms; ${JSON.stringify(checks)}`);
  if (Object.values(checks).some((ok) => !ok)) {
    console.error(`FAIL: ${label} in active should hold closed 800 ms, expand (eased) for 1200 ms, hold open 5000 ms and contract in 300 ms, centered on open's row, the selected rank's halo fading in at the end of the expansion and out over the contraction, with the title, plane picker and flat slice fixed`);
    exitCode = 1;
  }
  // open doesn't animate; active restarts at closed.
  await page.locator('#view-mode-picker [data-value="open"]').click();
  const openPhase = await phaseAttr();
  await page.waitForTimeout(1500);
  const openLater = await rowInfo();
  await page.locator('#view-mode-picker [data-value="active"]').click();
  const restart = await phaseAttr();
  const openStill = openLater.phase === "static" && openLater.f === 1 && openLater.haloOpacity === 1 && samePlaces(openLater, openRow);
  console.log(`${prefix} open: phase ${openPhase}, after 1500 ms ${openLater.phase} (still open ${openStill}); back in active: phase ${restart}`);
  if (openPhase !== "static" || !openStill || restart !== "closed") {
    console.error("FAIL: open should show the spread-out slabs without animating, and active should restart at closed");
    exitCode = 1;
  }
  await page.locator('#view-mode-picker [data-value="open"]').click();
  };

  // displayState isn't shown on the page, so it's checked through the
  // widgets that show it (the plane pickers). `view`,
  // `perspective` and `show3dDiagonals` in `expected` aren't checked here (the
  // view is checked by which group sceneDisplay shows, the diagonals by the
  // views' diag overlays).
  const checkState = async (name, expected) => {
    const shown = {
      level: await shownValue("level"), rank: await shownValue("rank"),
      file: await shownValue("file"),
    };
    const wantShown = {
      level: String(expected.level), rank: String(expected.rank),
      file: String(expected.file),
    };
    const ok = JSON.stringify(shown) === JSON.stringify(wantShown);
    console.log(`${name}: widgets level ${shown.level}, rank ${shown.rank}, file ${shown.file}`);
    if (!ok) {
      console.error(`FAIL: ${name} expected widgets ${JSON.stringify(wantShown)}`);
      exitCode = 1;
    }
  };
  const FRONT_INIT = { view: "front-white", perspective: "white", level: 3, rank: 1, file: 3, show3dDiagonals: true };
  // Every piece on the board, counted in Front View's exploded row (its 8
  // slabs hold every cell); Top's and Side's exploded rows must match it.
  let totalPieces = null;

  // The cell display (top right) shows the focus cell (level, rank, file):
  // the piece's color, letter (colored like the piece) and
  // name, its icon or "EMPTY", and the cell's diag color when diagonals
  // are on.
  const cellInfo = () => page.evaluate(() => {
    const el = (id) => document.getElementById(`cell-display-${id}`);
    const shown = (id) => el(id).getAttribute("display") !== "none";
    return {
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
  await checkCell("rank/file before", { ...EMPTY_CELL, diag: "#b300b3" });

  // The plane pickers change only their own displayState field. At this point the cell is at level 2 with diagonals on.
  await pick("rank", 5);
  await pick("file", 2);
  await checkState("rank 5, file 2", { ...FRONT_INIT, level: 2, show3dDiagonals: true, rank: 5, file: 2 });
  await pick("file", 1);
  await checkState("file 1", { ...FRONT_INIT, level: 2, show3dDiagonals: true, rank: 5, file: 1 });
  await pick("rank", 8);
  await checkCell("black Triton at 2,8,1", {
    empty: false, color: "BLACK", letter: "T #000000", name: "Triton", icon: true,
  });
  await page.screenshot({ path: path.join(outDir, "screenshot-cell-black.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot-cell-black.png")}`);

  // The widgets form one column right of the separator line, centered on
  // one vertical line: the cell display at the top, the view selector +
  // view mode picker row halfway down the page. None overlap.
  const column = await page.evaluate(() => {
    const box = (id) => document.getElementById(id).getBoundingClientRect();
    const c = box("cell-display"), v = box("view-option"), m = box("view-mode-picker");
    const ids = ["cell-display", "view-option", "view-mode-picker"];
    const overlaps = ids.flatMap((a, i) => ids.slice(i + 1).filter((b) => {
      const x = box(a), y = box(b);
      return x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
    }).map((b) => `${a}/${b}`));
    return {
      cellCenter: (c.left + c.right) / 2, rowCenter: (v.left + m.right) / 2,
      cellBottom: c.bottom, rowTop: Math.min(v.top, m.top), rowBottom: Math.max(v.bottom, m.bottom),
      modeCenterY: m.y + m.height / 2, pageCenterY: window.innerHeight / 2,
      left: Math.min(c.left, v.left), overlaps,
    };
  });
  console.log(`widget column: centers cell display ${column.cellCenter.toFixed(1)}, row ${column.rowCenter.toFixed(1)}; view mode picker center y ${column.modeCenterY.toFixed(1)} (page ${column.pageCenterY}); overlaps ${JSON.stringify(column.overlaps)}`);
  if (Math.abs(column.cellCenter - column.rowCenter) > 1 || column.cellBottom > column.rowTop
      || Math.abs(column.modeCenterY - column.pageCenterY) > 5 || column.overlaps.length) {
    console.error("FAIL: the cell display and the selector/picker row should be stacked top to bottom on one center line, the row halfway down the page, none overlapping");
    exitCode = 1;
  }

  // The separator line, styled like the widget outlines, runs between the
  // views and the widget column (the slice grids are checked in their views).
  const separatorInfo = () => page.evaluate(() => {
    const s = document.getElementById("widget-separator");
    const r = s.getBoundingClientRect();
    return { x: (r.left + r.right) / 2, top: r.top, bottom: r.bottom,
      stroke: s.getAttribute("stroke"), width: s.getAttribute("stroke-width"),
      viewsRight: Math.max(...["front-slices", "top-slices", "side-slices"].map((id) => document.getElementById(id).getBoundingClientRect().right)) };
  });
  const separator = await separatorInfo();
  console.log(`separator: ${JSON.stringify(separator)}; widget column left ${column.left.toFixed(1)}`);
  if (separator.stroke !== "rgba(255,255,255,0.25)" || separator.width !== "1"
      || !(separator.x > separator.viewsRight) || !(separator.x < column.left)
      || !(separator.bottom - separator.top > 500)) {
    console.error("FAIL: separator should be a full-height panel-outline line between the views and the widget column");
    exitCode = 1;
  }
  // A horizontal line (#widget-hseparator), styled like the separator, runs
  // from it to the right edge under the selector row, above the docks
  // (checked in each view).
  const hLine = await page.evaluate(() => {
    const l = document.getElementById("widget-hseparator");
    if (!l) return null;
    const r = l.getBoundingClientRect();
    const rowBottom = Math.max(...["view-option", "view-mode-picker"].map((id) => document.getElementById(id).getBoundingClientRect().bottom));
    return { y: r.top, left: r.left, right: r.right, rowBottom, flat: l.getAttribute("y1") === l.getAttribute("y2"),
      stroke: l.getAttribute("stroke"), width: l.getAttribute("stroke-width") };
  });
  console.log(`horizontal line: ${JSON.stringify(hLine)}`);
  if (!hLine || !hLine.flat || hLine.stroke !== separator.stroke || hLine.width !== separator.width
      || Math.abs(hLine.left - separator.x) > 1 || hLine.right < 1395 || !(hLine.y > hLine.rowBottom)) {
    console.error("FAIL: a horizontal line styled like the separator should run from it to the right edge, below the selector row");
    exitCode = 1;
  }

  // The view selector sits just left of the view mode picker, centered on
  // the same height.
  const viewPlacement = await page.evaluate(() => {
    const v = document.getElementById("view-option").getBoundingClientRect();
    const m = document.getElementById("view-mode-picker").getBoundingClientRect();
    return { gap: m.left - v.right, centerY: v.y + v.height / 2, modeCenterY: m.y + m.height / 2 };
  });
  console.log(`view option: gap to view mode picker ${viewPlacement.gap.toFixed(1)}, center y ${viewPlacement.centerY.toFixed(1)} (view mode picker ${viewPlacement.modeCenterY.toFixed(1)})`);
  if (viewPlacement.gap <= 0 || viewPlacement.gap > 30
      || Math.abs(viewPlacement.centerY - viewPlacement.modeCenterY) > 5) {
    console.error("FAIL: view option should sit just left of the view mode picker, centered on its height");
    exitCode = 1;
  }

  // The view mode picker is captioned "View Mode", offering closed, open and active, with
  // closed selected. Picking open highlights it
  // without changing the view shown or moving any widget, and keeps it
  // across view changes; picking closed puts it back.
  const modeInfo = () => page.evaluate(() => {
    const g = document.getElementById("view-mode-picker");
    const texts = [...g.querySelectorAll("text")];
    const options = texts.slice(1);
    return {
      caption: texts[0].textContent, options: options.map((t) => t.textContent).join(","),
      selected: options.filter((t) => t.getAttribute("opacity") === "1").map((t) => t.textContent).join(","),
    };
  });
  const mode = await modeInfo();
  console.log(`view mode picker: ${JSON.stringify(mode)}`);
  if (mode.caption !== "View Mode" || mode.options !== "closed,open,active" || mode.selected !== "closed") {
    console.error("FAIL: view mode picker should be captioned View Mode, offer closed, open and active with closed selected");
    exitCode = 1;
  }
  const modeBoxesBefore = await widgetBoxes();
  await page.locator('#view-mode-picker [data-value="open"]').click();
  const openSelected = (await modeInfo()).selected;
  const openShowsFront = showsOnly(await sceneDisplay(), "front-view");
  const openBoxes = await widgetBoxes();
  console.log(`view mode open: selected ${openSelected}; front shown ${openShowsFront}; widgets unmoved ${openBoxes === modeBoxesBefore}`);
  if (openSelected !== "open" || !openShowsFront || openBoxes !== modeBoxesBefore) {
    console.error("FAIL: picking open should highlight it, keep Front View shown and move no widget");
    exitCode = 1;
  }
  await page.screenshot({ path: path.join(outDir, "screenshot-view-mode-open.png") });
  console.log(`screenshot: ${path.join(outDir, "screenshot-view-mode-open.png")}`);
  // The view mode carries over on a view change (see changeView): still
  // open in Top View and back in Front View.
  await viewRows.nth(1).click();
  const modeInTop = (await modeInfo()).selected;
  await viewRows.nth(0).click();
  const modeBackInFront = (await modeInfo()).selected;
  console.log(`view mode after view changes: top ${modeInTop}, front ${modeBackInFront}`);
  if (modeInTop !== "open" || modeBackInFront !== "open") {
    console.error("FAIL: the view mode should stay open across view changes");
    exitCode = 1;
  }
  await page.locator('#view-mode-picker [data-value="closed"]').click();
  if ((await modeInfo()).selected !== "closed") {
    console.error("FAIL: picking closed should highlight it again");
    exitCode = 1;
  }
  // The cell picked above (the black Triton at 2,8,1) carries into every
  // view; it differs from each view's preset cell (front 3,1,3, top 5,4,3,
  // side 3,4,1), so a reset would show. Diagonals are on in Front, and
  // carry over (stay on) through every view. Piece counts are for the carried
  // planes: rank 8, level 2, file 1.
  const CARRIED = { level: 2, rank: 8, file: 1 };
  // `clickAt` is a grid square (col, row; 1,1 at the bottom left) and the
  // cell clicking it must select; `carriedAt` is the square of the CARRIED
  // cell, clicked afterwards to put the selection back.
  // Front's big (flat) slice cell size in open, in SVG units; Top's and
  // Side's must match it.
  let frontFlatCell = null;
  // Top's least gap between neighboring exploded slabs' outlines, in SVG
  // units; Side's must be comparable.
  let topOutlineGap = null;
  const SLICE_CHECKS = [
    { row: 0, label: "Front View", prefix: "front", cells: 25, pieces: 25, field: "rank", cols: 5,
      clickAt: { col: 4, row: 3, cell: { level: 3, rank: 8, file: 4 } }, carriedAt: { col: 1, row: 2 },
      expected: { view: "front-white", perspective: "white", ...CARRIED, show3dDiagonals: true } },
    { row: 1, label: "Top View", prefix: "top", cells: 40, pieces: 20, field: "level", cols: 5,
      clickAt: { col: 2, row: 7, cell: { level: 2, rank: 7, file: 2 } }, carriedAt: { col: 1, row: 8 },
      expected: { view: "top-view", perspective: "all", ...CARRIED, show3dDiagonals: true } },
    { row: 2, label: "Side View", prefix: "side", cells: 40, pieces: 20, field: "file", cols: 8,
      clickAt: { col: 3, row: 4, cell: { level: 4, rank: 6, file: 1 } }, carriedAt: { col: 1, row: 2 },
      expected: { view: "side-white", perspective: "white", ...CARRIED, show3dDiagonals: true } },
  ];
  // The view titles currently shown (where they sit is checked with the
  // dock, see dockInfo).
  const shownTitles = () => page.evaluate(() => {
    const titles = ["front-title", "top-title", "side-title"]
      .map((id) => document.getElementById(id))
      .filter((el) => el.getBoundingClientRect().width > 0);
    return { shown: titles.map((el) => el.textContent) };
  });
  // For now each view's title, subtitle, plane picker and flat slice are
  // docked at the bottom of the widget column (#<prefix>-dock), below the
  // horizontal line (#widget-hseparator): on screen, their boxes, the
  // line's y, and the bottom the dock is aligned to (the view area's: the
  // viewBox's bottom less its padding, 0.6 PITCH).
  const dockInfo = (prefix) => page.evaluate((prefix) => {
    const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
    const get = (id) => document.getElementById(id);
    const svg = get("scene");
    const flat = unionBox(`#${prefix}-dock [data-flat] .checkers`);
    return {
      inDock: ["title", "subtitle", "plane-picker"].every((n) => get(`${prefix}-dock`).contains(get(`${prefix}-${n}`)))
        && Boolean(document.querySelector(`#${prefix}-dock [data-flat]`)),
      title: rect(get(`${prefix}-title`)), subtitle: rect(get(`${prefix}-subtitle`)),
      picker: rect(get(`${prefix}-plane-picker`)), flat,
      transform: get(`${prefix}-dock`).getAttribute("transform"),
      lineY: rect(get("widget-hseparator")).top,
      sepX: rect(get("widget-separator")).left,
      alignBottom: rect(get("widget-separator")).bottom - 42 * svg.getScreenCTM().a,
      slabsRight: unionBox(`#${prefix}-slices .checkers, #${prefix}-slices .edges`).right,
    };
  }, prefix);
  // The dock transforms seen so far: the same scale in every view.
  const dockScales = new Set();
  // Clicks the center of a view's flat slice's square with the mouse (for now
  // the flat slice ignores clicks).
  const clickSquare = async (prefix, cols, col, row) => {
    const center = await page.evaluate(({ prefix, i }) => {
      const r = document.querySelectorAll(`#${prefix}-view [data-flat] .checkers polygon`)[i].getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, { prefix, i: (row - 1) * cols + (col - 1) });
    await page.mouse.click(center.x, center.y);
  };

  let flatIconSize = null;
  const boxesBefore = await widgetBoxes();
  // The checks up to the view mode ones run in closed, on each view's flat
  // slice (the selected plane seen straight on).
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
    // The slabs stay left of the separator. The title, subtitle, plane
    // picker and flat slice are docked right of it, below the horizontal
    // line, top to bottom: title, subtitle, then the picker with the flat
    // slice right of it, both bottom-aligned to the view area's bottom.
    const dk = await dockInfo(prefix);
    dockScales.add(/scale\(([-\d.]+)\)/.exec(dk.transform)?.[1]);
    const dockChecks = {
      inDock: dk.inDock, slabsLeft: dk.slabsRight < dk.sepX,
      // Every view's dock is drawn at the same scale, so they match.
      sameScale: dockScales.size === 1 && !dockScales.has(undefined),
      right: [dk.title, dk.subtitle, dk.picker, dk.flat].every((b) => b.left > dk.sepX),
      below: dk.title.top > dk.lineY,
      order: dk.subtitle.top >= dk.title.bottom - 1 && dk.picker.top >= dk.subtitle.bottom - 1 && dk.flat.left > dk.picker.left,
      bottom: Math.abs(dk.picker.bottom - dk.alignBottom) < 3 && Math.abs(dk.flat.bottom - dk.alignBottom) < 3,
    };
    console.log(`${prefix}: slabs right ${dk.slabsRight.toFixed(1)}, separator x ${dk.sepX.toFixed(1)}; dock line y ${dk.lineY.toFixed(1)}, title top ${dk.title.top.toFixed(1)}, picker bottom ${dk.picker.bottom.toFixed(1)}, flat bottom ${dk.flat.bottom.toFixed(1)} (align ${dk.alignBottom.toFixed(1)}); ${dk.transform}; ${JSON.stringify(dockChecks)}`);
    if (Object.values(dockChecks).some((ok) => !ok)) {
      console.error(`FAIL: ${label}'s slabs should be left of the separator, and its title, subtitle, plane picker and flat slice docked at the bottom of the widget column, below the horizontal line`);
      exitCode = 1;
    }
    const counts = await page.evaluate((prefix) => ({
      cells: document.querySelectorAll(`#${prefix}-view [data-flat] .checkers polygon`).length,
      pieces: document.querySelectorAll(`#${prefix}-view [data-flat] .pieces > g`).length,
    }), prefix);
    const size = await iconSize(`#${prefix}-view [data-flat] .pieces > g`);
    flatIconSize ??= size;
    console.log(`${prefix}: ${counts.cells} cells, ${counts.pieces} pieces; icon size ${size}; widgets unmoved: ${boxes === boxesBefore}`);
    if (counts.cells !== cells || counts.pieces !== pieces) {
      console.error(`FAIL: ${label} should show ${cells} cells and ${pieces} pieces`);
      exitCode = 1;
    }
    // The flat views' icons all match.
    const isTop = prefix === "top";
    if (size !== flatIconSize) {
      console.error(`FAIL: ${label} icons are not the same size as the other flat views' icons`);
      exitCode = 1;
    }
    if (prefix === "front") {
      await checkCell("front: black Triton at 2,8,1, carried", {
        empty: false, color: "BLACK", letter: "T #000000", name: "Triton", icon: true, diag: "#b300b3",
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
      fill: document.querySelector(`#${prefix}-view [data-flat] .checkers polygon`).getAttribute("fill"),
      pieces: document.querySelectorAll(`#${prefix}-view [data-flat] .pieces > g`).length,
    }), prefix);
    const start = expected[field];
    const atStart = await planeInfo();
    await pick(field, start + (start < FIELD_MAX[field] ? 1 : -1));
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

    // Diagonals carried in on, so the overlay is already shown.
    const viewDiag = () => page.evaluate((prefix) => {
      const gs = [...document.querySelectorAll(`#${prefix}-view [data-flat] .diag-squares`)];
      const rects = gs.flatMap((g) => [...g.querySelectorAll("polygon")]);
      return { display: [...new Set(gs.map((g) => g.getAttribute("display")))].join(","), count: rects.length,
        colors: [...new Set(rects.map((r) => r.getAttribute("stroke")))] };
    }, prefix);
    const diagOn = await viewDiag();
    if (prefix === "front") await checkCell("front, diagonals on", { diag: "#b300b3" });
    await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-diag-on.png`) });
    console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-diag-on.png`)}`);
    console.log(`${prefix} diag overlay: ${diagOn.display}; ${diagOn.count} squares; colors ${diagOn.colors.join(" | ")}`);
    if (diagOn.display !== "inline"
        || diagOn.count !== cells
        || JSON.stringify([...diagOn.colors].sort()) !== JSON.stringify([...diagColors].sort())) {
      console.error(`FAIL: ${label} should show its carried-over diag squares in Front's colors`);
      exitCode = 1;
    }

    // The flat slice ignores clicks for now (selecting a cell by clicking a
    // slab's square is checked in open, below).
    await clickSquare(prefix, cols, clickAt.col, clickAt.row);
    await checkState(`${prefix} after clicking the flat slice's square ${clickAt.col},${clickAt.row} (no change)`, expected);
    if (!showsOnly(await sceneDisplay(), `${prefix}-view`)) {
      console.error(`FAIL: clicking a square in ${label} changed the view`);
      exitCode = 1;
    }
    await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-clicked.png`) });
    console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-clicked.png`)}`);

    // The view's title is the only title shown (docked; see dockInfo).
    const title = await shownTitles();
    console.log(`${prefix}: titles shown ${JSON.stringify(title.shown)}`);
    if (JSON.stringify(title.shown) !== JSON.stringify([label])) {
      console.error(`FAIL: ${label} should show only its title`);
      exitCode = 1;
    }

    // Under the title, the subtitle names the plane shown ("Rank 1", ...),
    // and follows the plane picker (checked below).
    const planeName = field[0].toUpperCase() + field.slice(1);
    const subtitleInfo = () => page.evaluate(({ prefix }) => {
      const el = document.getElementById(`${prefix}-subtitle`);
      const r = el.getBoundingClientRect();
      return { text: el.textContent, top: r.top, bottom: r.bottom,
        titleBottom: document.getElementById(`${prefix}-title`).getBoundingClientRect().bottom };
    }, { prefix });
    const sub = await subtitleInfo();
    console.log(`${prefix} subtitle: ${JSON.stringify(sub)}`);
    if (sub.text !== `${planeName} ${start}` || !(sub.top >= sub.titleBottom - 1)) {
      console.error(`FAIL: ${label} subtitle should read "${planeName} ${start}", under its title`);
      exitCode = 1;
    }

    // The plane picker (docked; see dockInfo) shows the view's field max..1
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
      };
    }, { pickerSel });
    const max = FIELD_MAX[field];
    const wantNumerals = Array.from({ length: max }, (_, i) => String(max - i)).join("");
    const info = await pickerInfo();
    console.log(`${prefix} plane picker: ${JSON.stringify(info)}`);
    if (info.numerals !== wantNumerals || info.selected !== String(start) || info.highlights !== 1
        || info.caption !== field.toUpperCase() || !info.captionRotate) {
      console.error(`FAIL: ${label} plane picker should show ${wantNumerals} with ${start} highlighted and a rotated ${field.toUpperCase()} caption`);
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

    // The flat slice is upright, in every view.
    const flatShape = await page.evaluate((prefix) => {
      const polys = document.querySelectorAll(`#${prefix}-view [data-flat] .checkers polygon`);
      const p = polys[0].getAttribute("points").split(" ").map((q) => q.split(",").map(Number));
      const b = unionBox(`#${prefix}-view [data-flat] .checkers`);
      return { rowDy: p[1][1] - p[0][1], colDx: p[3][0] - p[0][0], ratio: (b.bottom - b.top) / (b.right - b.left) };
    }, prefix);
    const wantRatio = cells / cols / cols;
    console.log(`${prefix} flat slice: row dy ${flatShape.rowDy.toFixed(2)}, column dx ${flatShape.colDx.toFixed(2)}, height/width ${flatShape.ratio.toFixed(3)} (want ${wantRatio.toFixed(3)})`);
    if (Math.abs(flatShape.rowDy) > 0.01 || Math.abs(flatShape.colDx) > 0.01 || Math.abs(flatShape.ratio - wantRatio) > 0.02) {
      console.error(`FAIL: ${label}'s flat slice should be an upright grid`);
      exitCode = 1;
    }
    await page.locator('#view-mode-picker [data-value="open"]').click();
    if (isTop || prefix === "side") {
      // open: Top and Side draw all 5 planes (levels or files; 40 squares
      // each, one `.slice` group each, ordered by `data-plane`, plane 5
      // first) and then the selected plane flat (a 6th group, `data-flat`),
      // each slab with 13 edge polygons. Top: slanted slabs stacked top to
      // bottom, left-aligned (5 rank-1 faces, 8 file-1 faces); the flat
      // slice in the lower right, upright, 5 wide and 8 tall. Side: as in
      // the cube, files 5..1 from the upper right down to the lower left,
      // each next slab lower and to the left (8 top faces, 5 rank-1 faces);
      // the row at the left, the flat slice in the lower right, 8 wide and 5
      // tall. Either way the flat slice's top left square is
      // rank 8 (Top: file 1; Side: level 5), and it's clear of every slab. Slices don't overlap. The selected plane's slice and the
      // flat slice have halos (#<prefix>-halo-slab, #<prefix>-halo-flat).
      // The subtitle is above everything, the plane picker right of the row
      // and left of the separator. Pieces: every piece, plus the selected
      // plane's again in the flat slice. Clicking a square in another
      // plane's slice selects only that plane; in the selected slice
      // it selects the cell. See checkModes for the other modes.
      const sepX = (await separatorInfo()).x;
      const hLineY = (await dockInfo(prefix)).lineY;
      const topInfo = () => page.evaluate(({ prefix, cornerIndex }) => {
        const rect = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
        const groups = [...document.querySelectorAll(`#${prefix}-view .slice`)].sort((a, b) => a.hasAttribute("data-flat") - b.hasAttribute("data-flat") || Number(b.dataset.plane) - Number(a.dataset.plane));
        const halo = (name) => document.getElementById(`${prefix}-halo-${name}`);
        const flatPolys = groups[5] ? [...groups[5].querySelectorAll(".checkers polygon")] : [];
        return {
          groups: groups.length,
          squares: groups.map((g) => g.querySelectorAll(".checkers polygon").length),
          edges: groups.map((g) => g.querySelectorAll(".edges polygon").length),
          boxes: groups.map((g) => rect(g)),
          haloSlab: halo("slab") ? rect(halo("slab")) : null,
          haloFlat: Boolean(halo("flat")?.childElementCount),
          corner: flatPolys[cornerIndex] ? rect(flatPolys[cornerIndex]) : null,
          flatCell: flatPolys[0] ? (() => {
            const [[x0, y0], [x1, y1]] = flatPolys[0].getAttribute("points").split(" ").map((q) => q.split(",").map(Number));
            return Math.hypot(x1 - x0, y1 - y0);
          })() : 0,
          // Each slab's row line angle (degrees clockwise from horizontal)
          // and its column line's sideways run.
          tilts: groups.slice(0, 5).map((g) => {
            const p = g.querySelector(".checkers polygon").getAttribute("points").split(" ").map((q) => q.split(",").map(Number));
            return { row: Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]) * 180 / Math.PI, colDx: p[3][0] - p[0][0] };
          }),
          // The least distance between each two neighboring slabs' drawn
          // polygons (corner to edge), in SVG units.
          gaps: (() => {
            const polys = groups.slice(0, 5).map((g) => [...g.querySelectorAll(".checkers polygon, .edges polygon")]
              .map((el) => el.getAttribute("points").split(" ").map((q) => q.split(",").map(Number))));
            const toEdge = ([x, y], [ax, ay], [bx, by]) => {
              const dx = bx - ax, dy = by - ay;
              const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
              return Math.hypot(x - ax - u * dx, y - ay - u * dy);
            };
            const least = (from, to) => {
              let d = Infinity;
              for (const q of from.flat()) for (const e of to) e.forEach((a, i) => { d = Math.min(d, toEdge(q, a, e[(i + 1) % e.length])); });
              return d;
            };
            return polys.slice(1).map((b, i) => Math.min(least(b, polys[i]), least(polys[i], b)));
          })(),
          pieces: document.querySelectorAll(`#${prefix}-view .pieces > g`).length,
          flatPieces: groups[5] ? groups[5].querySelectorAll(".pieces > g").length : -1,
          subtitleTop: rect(document.getElementById(`${prefix}-subtitle`)).top,
          // The viewBox's top and bottom (the separator's ends), and its
          // padding around the view area (0.6 PITCH) on screen.
          vbTop: rect(document.getElementById("widget-separator")).top,
          vbBottom: rect(document.getElementById("widget-separator")).bottom,
          vbPad: 42 * document.getElementById("scene").getScreenCTM().a,
          picker: rect(document.getElementById(`${prefix}-plane-picker`)),
        };
      }, { prefix, cornerIndex: (40 / cols - 1) * cols });
      const t = await topInfo();
      const row = t.boxes.slice(0, 5), flat = t.boxes[5];
      const mid = (b) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
      const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const separate = row.slice(1).every((b, i) => isTop
        ? b.top > row[i].bottom && Math.abs(b.left - row[i].left) < 1
        : mid(b).x < mid(row[i]).x && mid(b).y > mid(row[i]).y);
      if (isTop) topOutlineGap = Math.min(...t.gaps);
      const selected = row[5 - expected[field]];
      const haloOnSelected = t.haloSlab && t.haloSlab.left < selected.left && t.haloSlab.right > selected.right
        && t.haloSlab.top < selected.top && t.haloSlab.bottom > selected.bottom;
      // The flat slice is docked: right of the separator and the plane
      // picker, below the horizontal line. Top's is taller than wide, Side's
      // wider than tall.
      const flatPlace = flat.left > sepX && flat.left > t.picker.left && flat.top > hLineY
        && (flat.bottom - flat.top > flat.right - flat.left) === isTop;
      // The flat slice's top left square (rank 8; Top: file 1, Side: level 5).
      const cell = t.corner ? t.corner.right - t.corner.left : 0;
      const cornerOk = t.corner && t.corner.left - flat.left < 2
        && t.corner.top - flat.top < 2;
      const checks = {
        squares: t.groups === 6 && t.squares.every((n) => n === 40),
        edges: t.edges.slice(0, 5).every((n) => n === 13) && t.edges[5] === 0,
        separate,
        // Side's slabs are about as far apart, outline to outline, as Top's
        // (their bounding boxes may overlap).
        gap: isTop || (topOutlineGap !== null && t.gaps.every((g) => Math.abs(g / topOutlineGap - 1) < 0.1)),
        // Side's slabs' row lines (and bottom edges) run 30 degrees down to
        // the right, their column lines vertical.
        tilt: isTop || t.tilts.every((a) => Math.abs(a.row - 30) < 0.1 && Math.abs(a.colDx) < 0.02),
        halo: Boolean(haloOnSelected) && t.haloFlat,
        flat: row.every((b) => !overlaps(b, flat)) && flatPlace && cornerOk,
        // The subtitle and picker are docked, below the line, right of the
        // separator; the slabs are left of it.
        title: t.subtitleTop > hLineY,
        picker: t.picker.left > sepX && t.picker.top > hLineY && !overlaps(t.picker, flat),
        slabsLeft: row.every((b) => b.right < sepX),
        // The open row stays within the viewBox's height (inset by the
        // halo), centered on the closed cube's center.
        inHeight: row[0].top > t.vbTop && row[4].bottom < t.vbBottom,
        pieces: t.pieces === totalPieces + t.flatPieces && t.flatPieces > 0,
        // The big slice's cells are the same size as Front's.
        sameCell: frontFlatCell !== null && Math.abs(t.flatCell - frontFlatCell) < 0.05,
      };
      console.log(`${prefix} open: squares ${t.squares.join(",")}; edges ${t.edges.join(",")}; flat ${(flat.right - flat.left).toFixed(0)}x${(flat.bottom - flat.top).toFixed(0)} (cell ${cell.toFixed(1)}; ${t.flatCell.toFixed(2)} units, front ${frontFlatCell?.toFixed(2)}); ${t.pieces} pieces (all ${totalPieces}); outline gaps ${t.gaps.map((g) => g.toFixed(1)).join(",")}; ${JSON.stringify(checks)}`);
      if (Object.values(checks).some((ok) => !ok)) {
        console.error(`FAIL: ${label} in open should draw its 5 ${field}s exploded (${isTop ? "stacked slabs" : "down to the left, row lines at 30 degrees"}), the selected one haloed, the selected ${field} flat, title and picker docked in the widget column`);
        exitCode = 1;
      }
      await page.screenshot({ path: path.join(outDir, `screenshot-${prefix}-open.png`) });
      console.log(`screenshot: ${path.join(outDir, `screenshot-${prefix}-open.png`)}`);
      // Clicks: the slice groups are plane 5..1, then the flat slice (6th).
      const clickIn = async (groupIndex, col, row) => {
        const c = await page.evaluate(({ prefix, groupIndex, i }) => {
          const r = [...document.querySelectorAll(`#${prefix}-view .slice`)].sort((a, b) => a.hasAttribute("data-flat") - b.hasAttribute("data-flat") || Number(b.dataset.plane) - Number(a.dataset.plane))[groupIndex]
            .querySelectorAll(".checkers polygon")[i].getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }, { prefix, groupIndex, i: (row - 1) * cols + (col - 1) });
        await page.mouse.click(c.x, c.y);
      };
      await clickIn(0, 2, 3);
      await checkState(`${prefix} open after clicking a square in ${field} 5's slice`, { ...expected, [field]: 5 });
      const moved = await topInfo();
      const b0 = moved.boxes[0], hm = moved.haloSlab;
      const haloMoved = hm && hm.left < b0.left && hm.right > b0.right && hm.top < b0.top && hm.bottom > b0.bottom;
      await clickIn(0, clickAt.col, clickAt.row);
      await checkState(`${prefix} open after clicking square ${clickAt.col},${clickAt.row} in the selected slice`, { ...expected, ...clickAt.cell, [field]: 5 });
      await page.locator(`#${prefix}-plane-picker [data-value="${expected[field]}"]`).click();
      // The carried cell's square holds a piece, so the click must pass
      // through its icon.
      await clickIn(5 - expected[field], carriedAt.col, carriedAt.row);
      await checkState(`${prefix} open after clicking the carried cell in the selected slice`, expected);
      if (!haloMoved) {
        console.error(`FAIL: ${label} in open should move the halo to ${field} 5's slice when it is picked`);
        exitCode = 1;
      }
      // The other modes, as in Front View.
      await checkModes(prefix, { label, slabs: 5, squares: 240, edges: 65, field, expected });
    } else {
      // open: Front draws all 8 rank
      // slices (25 squares each, rank 8 first), left to right along an axis
      // tilted 30 degrees clockwise (down to the right), not touching, each an
      // slanted slice (row lines -30 degrees, column lines vertical), all the same
      // size, the selected rank's surrounded by a halo about half a cell wide
      // (#front-halo, behind the slabs), with every rank's pieces; the
      // subtitle above them and the plane picker right of them, left of the
      // separator. Clicking a square in another slice selects only that rank
      // (the cell's level and file stay), moving the halo to its slice;
      // clicking a square in the haloed slice selects that cell. After the row
      // (squares 200..224), the selected rank is also drawn flat: a square
      // grid, a thumbnail in the lower right corner, clear of the row, with
      // that rank's pieces (so the view draws every piece plus the selected
      // rank's again); for now it ignores clicks. Each row slice is a slab one cell thick: 10 edge
      // polygons (5 top, 5 left) per slice in #front-edges, only exploded,
      // reaching up and left of its face but not into the previous slice.
      const exploded = () => page.evaluate(() => {
        // The slabs' squares (in #front-slices), then the flat slice's
        // (docked, in #front-dock, in that group's coordinates).
        const polys = [...document.querySelectorAll("#front-view .checkers polygon")];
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
          flatPieces: document.querySelectorAll("#front-dock [data-flat] .pieces > g").length,
          slicePieces: slices.map(inBox),
          pieces: document.querySelectorAll("#front-view .pieces > g").length,
          flatBox: unionBox("#front-dock [data-flat] .checkers"),
          subtitleTop: box("front-subtitle").top, checkersTop: unionBox("#front-slices .checkers").top,
          lineY: box("widget-hseparator").top,
          checkersRight: unionBox("#front-slices .slice[data-plane] .checkers").right, pickerLeft: box("front-plane-picker").left,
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
      const checkExploded = async (selectedRank, name) => {
        const x = await exploded();
        const widths = x.slices.map((sl) => sl.maxX - sl.minX);
        const selIdx = 8 - selectedRank;
        const ordered = x.slices.every((sl, i) => i === 0 || sl.minX > x.slices[i - 1].maxX);
        const axisDeg = Math.atan2(x.slices[7].cy - x.slices[0].cy, x.slices[7].cx - x.slices[0].cx) * 180 / Math.PI;
        // Points are rounded to 0.01, so the small slices' angles are only that
        // close.
        const tilts = x.slices.every((sl) => Math.abs(sl.rowLine + 30) < 0.1 && Math.abs(sl.colLineDx) < 0.02);
        const equal = widths.every((w) => Math.abs(w - widths[0]) < 0.5);
        totalPieces ??= x.slicePieces.reduce((a, b) => a + b, 0);
        console.log(`front open (${name}): ${x.squares} squares in ${x.slices.length} slices; widths ${widths.map((w) => w.toFixed(1)).join(" ")} (equal ${equal}); separate ${ordered}; axis ${axisDeg.toFixed(2)} deg; slice tilts ok ${tilts}; ${x.pieces} pieces (all ${totalPieces}); slices top ${x.checkersTop.toFixed(1)}, right ${x.checkersRight.toFixed(1)}, picker ${x.pickerLeft.toFixed(1)}..${x.pickerRight.toFixed(1)}, separator ${x.sepX.toFixed(1)}; subtitle top ${x.subtitleTop.toFixed(1)}, line ${x.lineY.toFixed(1)}`);
        const rankPieces = x.slicePieces[selIdx];
        if (x.squares !== 225 || x.slices.length !== 8 || !equal || !ordered
            || Math.abs(axisDeg - 30) > 1 || !tilts || x.pieces !== totalPieces + rankPieces || !(x.subtitleTop > x.lineY)
            || !(x.checkersRight < x.sepX) || !(x.pickerLeft > x.sepX)) {
          console.error(`FAIL: Front View in open (${name}) should show 8 separate rank slices, rank 8 first, along a +30 degree axis, all the same size, all pieces, left of the separator, with the subtitle and plane picker docked right of it`);
          exitCode = 1;
        }
        const slabsClear = x.edgeSlabs.length === 8 && x.edgeSlabs.every((e, i) =>
          e.minX < x.slices[i].minX && (i === 0 || e.minX > x.slices[i - 1].maxX));
        console.log(`front open (${name}) slabs: ${x.edges} edge polygons; clear of each other ${slabsClear}`);
        if (x.edges !== 80 || !slabsClear) {
          console.error(`FAIL: Front View in open (${name}) should draw each of the 8 slices as a slab (10 edge polygons each) not touching the previous one`);
          exitCode = 1;
        }
        // The halo surrounds the selected slab (face plus edges) by about half
        // a cell on every side.
        const slab = { ...x.edgeSlabs[selIdx], minY: Math.min(x.slices[selIdx].minY, x.edgeSlabs[selIdx].minY), maxY: x.slices[selIdx].maxY };
        const h = x.halo;
        const margins = h ? [slab.minX - h.minX, h.maxX - slab.maxX, slab.minY - h.minY, h.maxY - slab.maxY] : [];
        const haloOk = h && margins.every((m) => Math.abs(m - x.cell / 2) < 0.5);
        console.log(`front open (${name}) halo: ${h ? `margins ${margins.map((m) => m.toFixed(2)).join(" ")} (cell ${x.cell.toFixed(2)})` : "missing"}`);
        if (!haloOk) {
          console.error(`FAIL: Front View in open (${name}) should surround rank ${selectedRank}'s slab with a halo half a cell wide`);
          exitCode = 1;
        }
        // Its docked title is level with Top View's (in the dock's
        // coordinates).
        const rowTop = Math.min(x.checkersTop, x.edgesTop);
        console.log(`front open (${name}) placement: title y ${x.frontTitleY.toFixed(1)} (top view ${x.topTitleY.toFixed(1)}); row ${rowTop.toFixed(1)}..${x.checkersBottomRow.toFixed(1)}`);
        if (Math.abs(x.frontTitleY - x.topTitleY) > 1) {
          console.error(`FAIL: Front View in open (${name}) should put its title level with Top View's`);
          exitCode = 1;
        }
        const f = x.flat;
        const fw = f.maxX - f.minX, fh = f.maxY - f.minY;
        frontFlatCell = fw / 5;
        // The flat slice has a halo half of its own cells wide.
        const fh2 = x.flatHalo;
        const flatMargins = fh2 ? [f.minX - fh2.minX, fh2.maxX - f.maxX, f.minY - fh2.minY, fh2.maxY - f.maxY] : [];
        console.log(`front open (${name}) flat halo: ${fh2 ? `margins ${flatMargins.map((m) => m.toFixed(2)).join(" ")}` : "missing"}`);
        if (!fh2 || !flatMargins.every((m) => Math.abs(m - frontFlatCell / 2) < 0.5)) {
          console.error(`FAIL: Front View in open (${name}) should surround the flat slice with a halo half of its cells wide`);
          exitCode = 1;
        }
        // Docked: right of the separator and the plane picker, below the line.
        const docked = x.flatBox.left > x.sepX && x.flatBox.left > x.pickerRight && x.flatBox.top > x.lineY;
        console.log(`front open (${name}) flat slice: ${f.squares} squares; ${fw.toFixed(1)} x ${fh.toFixed(1)}; row line ${f.rowLine.toFixed(2)} deg, column dx ${f.colLineDx.toFixed(2)}; docked ${docked}; ${x.flatPieces} pieces (rank ${selectedRank}'s slice ${rankPieces})`);
        if (f.squares !== 25 || Math.abs(fw - fh) > 0.5 || Math.abs(f.rowLine) > 0.01 || Math.abs(f.colLineDx) > 0.01
            || Math.abs(frontFlatCell - 11.2) > 0.05 || !docked || x.flatPieces !== rankPieces) {
          console.error(`FAIL: Front View in open (${name}) should also draw rank ${selectedRank} flat (a square grid) at 16% size, docked right of the plane picker, with its pieces`);
          exitCode = 1;
        }
      };
      await checkExploded(CARRIED.rank, `rank ${CARRIED.rank} selected`);
      await page.screenshot({ path: path.join(outDir, "screenshot-front-open.png") });
      console.log(`screenshot: ${path.join(outDir, "screenshot-front-open.png")}`);
      // Clicks square (col, row) of the slice at index `i` (rank 8 - i; 8:
      // the flat slice).
      const clickSlice = async (i, col, row) => {
        const target = await page.evaluate((n) => {
          const r = document.querySelectorAll("#front-view .checkers polygon")[n].getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }, i * 25 + (row - 1) * 5 + (col - 1));
        await page.mouse.click(target.x, target.y);
      };
      await clickSlice(3, 3, 3);
      await checkState("front open after clicking rank 5's (small) slice", { ...expected, rank: 5 });
      await checkExploded(5, "rank 5 selected");
      await clickSlice(3, 3, 3);
      await checkState("front open after clicking rank 5's (haloed) slice", { ...expected, level: 3, rank: 5, file: 3 });
      // The flat slice ignores clicks for now.
      await clickSlice(8, 4, 2);
      await checkState("front open after clicking the flat slice's square 4,2 (no change)", { ...expected, level: 3, rank: 5, file: 3 });
      await page.screenshot({ path: path.join(outDir, "screenshot-front-open-rank5.png") });
      console.log(`screenshot: ${path.join(outDir, "screenshot-front-open-rank5.png")}`);
      await page.locator('#front-plane-picker [data-value="8"]').click();
      await clickSlice(0, carriedAt.col, carriedAt.row);
      await checkState("front back in open, carried cell restored", expected);
      await checkModes("front", { label: "Front View", slabs: 8, squares: 225, edges: 80, field, expected });
    }
    await checkAngles(prefix, label);
    await page.locator('#view-mode-picker [data-value="closed"]').click();
    if ((await page.evaluate((prefix) => document.getElementById(`${prefix}-view`).getAttribute("data-explode-fraction"), prefix)) !== "0.000") {
      console.error(`FAIL: ${label} back in closed should show the closed cube`);
      exitCode = 1;
    }
  }

  // Back to Front View from Side: the cell and diagonals carry over.
  await viewRows.nth(0).click();
  const displayFront = await sceneDisplay();
  console.log(`display after re-selecting front: ${JSON.stringify(displayFront)}`);
  if (!showsOnly(displayFront, "front-view")) {
    console.error("FAIL: re-selecting Front View did not show it");
    exitCode = 1;
  }
  await checkState("front after switching back", { ...FRONT_INIT, ...CARRIED, show3dDiagonals: true });
  const frontTitle = await shownTitles();
  if (JSON.stringify(frontTitle.shown) !== JSON.stringify(["Front View"]) || (await frontDiagDisplay()) !== "inline") {
    console.error("FAIL: back in Front View, only its title and its diag overlay should show");
    exitCode = 1;
  }

  // Every view closes into the same cube: the same outline in the same
  // place, the same cell size, and each cube face shaded the same (top 1,
  // front 0.8, left 0.6): Front's slab face is the front, Top's the top,
  // Side's the left, and their side faces are the other two.
  {
    const want = {
      front: { face: 0.8, sides: [1, 0.6] }, top: { face: 1, sides: [0.8, 0.6] }, side: { face: 0.6, sides: [1, 0.8] },
    };
    const ref = closedCubes.front;
    const cubeChecks = Object.fromEntries(["front", "top", "side"].map((p) => {
      const c = closedCubes[p];
      return [p, Boolean(c) && c.box.every((v, i) => Math.abs(v - ref.box[i]) < 1) && Math.abs(c.cell - ref.cell) < 0.05
        && JSON.stringify(c.shading) === JSON.stringify(want[p])];
    }));
    console.log(`closed cubes: ${["front", "top", "side"].map((p) => `${p} [${closedCubes[p]?.box.map((v) => v.toFixed(1)).join(",")}] cell ${closedCubes[p]?.cell.toFixed(2)} shading ${JSON.stringify(closedCubes[p]?.shading)}`).join("; ")}; ${JSON.stringify(cubeChecks)}`);
    if (Object.values(cubeChecks).some((ok) => !ok)) {
      console.error("FAIL: Front, Top and Side should close into the same cube: same outline, place, cell size and per-face shading");
      exitCode = 1;
    }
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
