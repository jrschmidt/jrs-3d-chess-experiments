#!/usr/bin/env node
// Checks Combo View. Like driver.mjs, but on its own port, so the two can run
// at the same time. Takes about 35 s (Combo's whole loop is 22 s).
//
// Usage:
//   node .claude/skills/run-clc-26-004/combo.mjs [outDir]
//
// outDir defaults to this skill directory. Exits non-zero (and prints why) if
// a check fails or the page logs a console error.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : __dirname;
const PORT = 8124;
const BASE_URL = `http://localhost:${PORT}/`;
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

  await page.goto(PAGE_URL);
  await page.waitForSelector("#front-slices .checkers polygon");

  const PICKER_VIEWS = { level: "top", rank: "front", file: "side" };
  const shownValue = (field) => page.evaluate((view) => {
    const hl = [...document.querySelectorAll(`#${view}-plane-picker > rect[display="inline"]`)]
      .filter((r) => r.nextElementSibling?.tagName === "text");
    return hl.length === 1 ? hl[0].nextElementSibling.textContent : `?${hl.length}`;
  }, PICKER_VIEWS[field]);

  const viewRows = page.locator('#view-option rect[style*="cursor: pointer"]');
  const sceneDisplay = () => page.evaluate(() => Object.fromEntries(
    ["front-view", "side-view", "top-view", "combo-view", "not-implemented"].map((id) =>
      [id, document.getElementById(id).getAttribute("display")])));
  const showsOnly = (display, id) =>
    Object.entries(display).every(([k, v]) => v === (k === id ? "inline" : "none"));
  const modeInfo = () => page.evaluate(() => {
    const g = document.getElementById("view-mode-picker");
    const texts = [...g.querySelectorAll("text")];
    const options = texts.slice(1);
    return {
      caption: texts[0].textContent, options: options.map((t) => t.textContent).join(","),
      selected: options.filter((t) => t.getAttribute("opacity") === "1").map((t) => t.textContent).join(","),
    };
  });

  // Combo View (src/display/drawSlice/comboView.ts) has its own copies of the
  // three slice views, ids prefixed combo-, and shows one at a time: Top's
  // closed cube in closed; in active, one full cycle each of Front, Top and
  // Side in turn. It has no open mode: that option is disabled, and entering
  // Combo in open switches to active, which stays on leaving it.
  {
    const modeOption = (id) => page.locator(`#view-mode-picker [data-value="${id}"]`);
    const slabFaces = (prefix) => page.evaluate((prefix) =>
      [...document.querySelectorAll(`#${prefix}-slices [data-plane] .checkers polygon`)].map((e) => {
        const b = e.getBoundingClientRect();
        return [b.x, b.y, b.width, b.height, e.getAttribute("fill")].map((v) => (typeof v === "number" ? v.toFixed(1) : v)).join(",");
      }).join(" "), prefix);
    const comboInfo = () => page.evaluate(() => {
      const root = document.getElementById("combo-view");
      const shown = [...root.children].filter((c) => c.getAttribute("display") === "inline");
      const child = root.getAttribute("data-combo-view");
      const el = document.getElementById(`combo-${child}-view`);
      return {
        child, only: shown.length === 1 && shown[0] === el,
        phase: el.getAttribute("data-explode-phase"), f: Number(el.getAttribute("data-explode-fraction")),
        title: document.getElementById(`combo-${child}-title`).textContent,
        subtitle: document.getElementById(`combo-${child}-subtitle`).textContent,
      };
    });
    const waitCombo = (child, phase, timeout = 9000) => page.waitForFunction(({ child, phase }) =>
      document.getElementById("combo-view").getAttribute("data-combo-view") === child
        && document.getElementById(`combo-${child}-view`).getAttribute("data-explode-phase") === phase,
    { child, phase }, { timeout, polling: 10 });
    const comboShot = async (name) => {
      const file = path.join(outDir, `screenshot-combo-${name}.png`);
      await page.screenshot({ path: file });
      console.log(`screenshot: ${file}`);
    };
    const report = (name, checks, info) => {
      console.log(`combo ${name}: ${JSON.stringify(checks)} ${info === undefined ? "" : JSON.stringify(info)}`);
      if (Object.values(checks).some((ok) => !ok)) {
        console.error(`FAIL: Combo View, ${name}`);
        exitCode = 1;
      }
    };

    // Closed: Top View's closed cube, at the same cell.
    await viewRows.nth(1).click();
    const topFaces = await slabFaces("top");
    const cell = [await shownValue("level"), await shownValue("rank"), await shownValue("file")];
    await viewRows.nth(3).click();
    const closedInfo = await comboInfo();
    const cellAfter = [await shownValue("level"), await shownValue("rank"), await shownValue("file")];
    await comboShot("closed");
    // The disabled option ignores clicks (force: Playwright needn't wait).
    const openDisabled = await modeOption("open").evaluate((e) => ({
      flag: e.hasAttribute("data-disabled"), opacity: Number(e.previousElementSibling.getAttribute("opacity")) }));
    await modeOption("open").click({ force: true });
    const duplicateIds = await page.evaluate(() => {
      const ids = [...document.querySelectorAll("[id]")].map((e) => e.id)
        .filter((id) => !id.startsWith("x-icon-"));    // each piece drawn repeats its icon's ids
      return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    });
    report("closed", {
      shown: showsOnly(await sceneDisplay(), "combo-view"),
      top: closedInfo.child === "top" && closedInfo.only && closedInfo.phase === "static" && closedInfo.f === 0,
      sameCube: topFaces.length > 0 && (await slabFaces("combo-top")) === topFaces,
      title: closedInfo.title === "Combo View" && closedInfo.subtitle === `Level ${cell[0]}`,
      cellKept: cell.join() === cellAfter.join(),
      openDisabled: openDisabled.flag && openDisabled.opacity < 0.6,
      openIgnored: (await modeInfo()).selected === "closed" && (await comboInfo()).f === 0,
      uniqueIds: duplicateIds.length === 0,
    }, { ...closedInfo, duplicateIds });

    // Entering in open (enabled again outside Combo) switches to active,
    // starting with Front. Every child and phase is recorded in the page, frame
    // by frame, until Front comes around again.
    await viewRows.nth(0).click();
    await modeOption("open").click();
    const openInFront = (await modeInfo()).selected;
    await page.evaluate(() => {
      window.comboLog = [];
      const root = document.getElementById("combo-view");
      const step = () => {
        const child = root.getAttribute("data-combo-view");
        if (root.getAttribute("display") === "inline") {
          const el = document.getElementById(`combo-${child}-view`);
          const key = [child, el.getAttribute("data-explode-phase"),
            document.getElementById(`combo-${child}-title`).textContent,
            document.getElementById(`combo-${child}-subtitle`).textContent.split(" ")[0]].join(" ");
          const last = window.comboLog[window.comboLog.length - 1];
          if (!last || last.key !== key) window.comboLog.push({ key, t: performance.now() });
        }
        window.comboRaf = requestAnimationFrame(step);
      };
      step();
    });
    await viewRows.nth(3).click();
    const modeInCombo = (await modeInfo()).selected;
    for (const child of ["front", "top", "side"]) {
      await waitCombo(child, "open");
      await comboShot(`active-${child}`);
    }
    // Through the second front expand (14 entries), as the recorder sees it.
    await page.waitForFunction(() => window.comboLog.length >= 14, null, { timeout: 9000 });
    const log = await page.evaluate(() => { cancelAnimationFrame(window.comboRaf); return window.comboLog; });
    const planeNames = { front: "Rank", top: "Level", side: "File" };
    const wantLog = ["front", "top", "side"].flatMap((c) => ["closed", "expand", "open", "contract"]
      .map((ph) => `${c} ${ph} Combo View ${planeNames[c]}`));
    wantLog.push(...wantLog.slice(0, 2));
    const starts = log.filter(({ key }) => key.includes(" closed ")).map(({ t }) => t);
    report("active", {
      fromOpen: openInFront === "open" && modeInCombo === "active",
      sequence: log.map(({ key }) => key).join("|") === wantLog.join("|"),
      cycles: starts.length === 4 && starts.slice(1).every((t, i) => Math.abs(t - starts[i] - 7300) < 150),
    }, log.map(({ key, t }) => `${key} @${Math.round(t - log[0].t)}`));

    // Picking a plane mid-animation keeps the animation's place.
    await waitCombo("front", "open");
    const rank = Number(await shownValue("rank"));
    const newRank = rank === 5 ? 6 : 5;
    await page.locator(`#combo-front-plane-picker [data-value="${newRank}"]`).click();
    const picked = await comboInfo();
    const rankPicked = await shownValue("rank");
    await page.locator(`#combo-front-slices [data-plane="${rank}"] .checkers polygon`).first().click();
    const clicked = await comboInfo();
    report("plane picks", {
      picked: rankPicked === String(newRank) && picked.subtitle === `Rank ${newRank}`,
      slabClicked: (await shownValue("rank")) === String(rank) && clicked.subtitle === `Rank ${rank}`,
      keepsPlace: [picked, clicked].every((i) => i.child === "front" && i.phase === "open" && i.f === 1),
    });

    // Leaving keeps active; open works again.
    await viewRows.nth(0).click();
    const modeAfter = (await modeInfo()).selected;
    await modeOption("open").click();
    report("leaving", { active: modeAfter === "active", openEnabled: (await modeInfo()).selected === "open" });
    await modeOption("closed").click();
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
