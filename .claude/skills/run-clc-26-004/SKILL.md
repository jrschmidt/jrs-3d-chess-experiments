---
name: run-clc-26-004
description: Build, run, and drive the Chess 321 app (formerly x3d-chess and clc-26-004, the "5x5x8 Cube" isometric SVG visualization; Vite + TypeScript, sources under src/). Use when asked to start, serve, run, screenshot, or interact with this app, or to verify a change to src/ or index.html actually renders.
---

The app is a Vite + TypeScript project: `index.html` loads `src/main.ts`,
which imports `src/app.ts` (scene in `src/display/`, widgets in
`src/display/widgets/`, game state in `src/gameState/`). Drive it with the
Playwright driver at `.claude/skills/run-clc-26-004/driver.mjs` — it starts
the Vite dev server, launches headless Chromium, screenshots the scene,
exercises each widget, and reports console errors. All paths below are
relative to the repo root (`chess-321/`).

## Prerequisites

Node.js. Install the app's dependencies (Vite, TypeScript) at the repo root
once:

```bash
npm install
```

The driver has its own `package.json` (Playwright) scoped inside the skill
directory, kept separate from the app's. Install once:

```bash
cd .claude/skills/run-clc-26-004 && npm install
```

If Playwright's Chromium isn't cached (`~/Library/Caches/ms-playwright`),
run `npx playwright install chromium` from the skill directory.

## Build

```bash
npm run build   # tsc && vite build -> dist/
```

`tsc` is strict about unused declarations (TS6133), so a build can fail on
code unrelated to the change being checked. The dev server (below) does not
type-check, so the driver still runs in that case.

## Run (agent path)

```bash
node .claude/skills/run-clc-26-004/driver.mjs [outDir]
```

Paths inside the driver are resolved relative to the driver script, not the
CWD. It:

1. Starts `node_modules/.bin/vite --port 8123 --strictPort` at the repo root
   and polls until `http://localhost:8123/` responds.
2. Launches headless Chromium, opens `/?layout=initial` (the checks expect the
   real starting position, so they don't depend on `DEFAULT_LAYOUT` in
   `src/gameState/gameState.ts`), waits for `#front-slices .checkers polygon`, and
   screenshots to `<outDir>/screenshot.png`. Confirms the app starts in
   Front View (`#front-view` shown) at cell 3,1,3, then picks cell 1,4,1 in
   the cell indicator cube, where the checks below start.
3. Clicks level 2 in the cell indicator cube (`#cell-indicator-cube`, bottom right) and
   confirms the highlighted LEVEL numeral moves (`1 -> 2`). Confirms the
   indicator cube's highlight counts at cells 2,4,1, then 5,4,1 (picks level
   5) and 2,4,2 (picks level 2, file 2), then picks file 1 again: the
   selected level's squares in green (`#339933` / `#336633`), rank's in red
   (`#993333` / `#663333`), file's in blue (`#333399` / `#333366`), squares
   on two of them in `#999933` (level+rank), `#339999` (level+file) or
   `#993399` (rank+file), and the selected cell, when on the surface, in
   `#ff8000`; screenshots `screenshot-level2.png`.
4. Confirms Front View's diagonal overlay (`#front-slices .diag-squares`) starts shown (diagonals
   default to ON), confirms the diag toggle (inactive for now) is greyed out, reads
   ON and has no click target, that clicking it leaves the overlay shown,
   and prints the overlay's distinct stroke colors;
   screenshots `screenshot-diag-on.png`.
5. Clicks rank 5 and file 2 in the cell indicator cube, confirming its highlights
   show only `rank` (4 -> 5) and `file` (1 -> 2) changed, then file 1.
   Checks the cell display (`#cell-display`, top of the widget column) shows the focus
   cell: first an empty cell with its diag color, then, after clicking rank
   8, the black Triton at 2,8,1 (screenshots `screenshot-cell-black.png`).
   Confirms the widgets form one column, all centered on the same vertical
   line: the cell display at the top, the view-option widget + view mode
   picker + diag toggle row (diag toggle halfway down the page) in the middle, the cell indicator
   cube at the bottom, none overlapping; that the view-option widget sits
   just left of the view mode picker, centered on the diag toggle's height;
   that the view mode picker (`#view-mode-picker`) sits just left of the
   diag toggle at the same height, is captioned "View Mode", offers closed, open and
   active with closed selected, and that clicking open
   (`[data-value="open"]`) highlights it without changing the view or moving
   a widget (screenshot `screenshot-view-mode-open.png`), that open stays
   selected after switching to Top View and back to Front View (the view
   mode carries over on a view change), then clicks closed
   to put it back; and that the
   separator line (`#widget-separator`, panel-outline stroke
   `rgba(255,255,255,0.25)`, width 1) runs the page's height between the
   views and the widget column.
6. For each slice view (Front, Top, Side, in that order), in closed, with the
   counts, plane, diagonal and click checks made on the view's flat slice
   (`.slice[data-flat]`, the selected plane seen straight on):
   clicks the view in the view-option widget, carrying in the cell picked in
   step 5 (the black Triton at 2,8,1, with diagonals on). Confirms only its
   group (`#front-view`, `#top-view`, `#side-view`) is
   shown and no widget moved. Checks its cell and piece counts for the
   carried plane (Front rank 8: 25/25, Top level 2:
   40/20, Side file 1: 40/20), and that its icons match the other flat
   views' size, and that its grid and plane picker are left
   of the separator line. In Front it also checks that the cell display
   still shows the Triton at 2,8,1 and its diag color (diagonals carry
   over). Confirms the cell indicator cube still highlights 2/8/1 and the diag
   toggle is still ON (the cell and the diagonals carry over; the other
   fields reset to the view's initial state; displayState isn't shown on the
   page, so the widgets are the check). Screenshots `screenshot-<front|top|side>-view.png`. Each
   view shows the plane at its own field (Front: rank, Top: level, Side:
   file), so it then picks that field one step over and back, confirming
   the first square's checker color flips and returns and the piece count
   returns; in Front it also picks rank 3 (an empty rank), confirming no
   pieces are drawn (screenshots `screenshot-front-rank3.png`). Then confirms
   the view's `.diag-squares` group is already shown, one square per cell
   in the same colors as Front's overlay at startup (screenshots `screenshot-<view>-diag-on.png`),
   then clicks the inactive diag toggle, confirming the diagonals stay shown. Then clicks one square
   in the view (Front 4,3 → cell 3,8,4; Top 2,7 → 2,7,2; Side 3,4 →
   4,6,1), confirming the cell indicator cube and cell display show that cell,
   the plane and view are unchanged (screenshots
   `screenshot-<view>-clicked.png`), and clicks the 2,8,1 square (under a
   piece icon, so the click must pass through it) to put the cell back.
   Confirms the view's title (`#<front|top|side>-title`, "Front View" etc.)
   is the only title shown and sits above the grid, and that the subtitle
   under it (`#<view>-subtitle`, "Rank 1" / "Level 5" / "File 1") names the
   plane shown and sits between title and grid. Then checks the plane
   picker right of the slabs (`#<view>-plane-picker`): numerals max..1 top
   to bottom with the current plane highlighted and a caption (RANK / LEVEL
   / FILE) rotated 90 degrees; clicks its up arrow, down arrow
   (`[data-arrow]`) and numeral 1 (`[data-value]`), confirming the field
   follows and the subtitle updates (screenshots
   `screenshot-<view>-plane-1.png`), then clicks the
   starting numeral to restore it. Then confirms the flat slice
   is an upright grid, and picks open in the view mode picker.
   Each slice is drawn in its own group under `#<view>-slices`, with
   classes `checkers`, `edges`, `diag-squares`, `frame` and `pieces`
   (selectors like `#<view>-slices .checkers polygon`; the driver's
   `unionBox(sel)` merges their client rects). Top and Side in open must draw their 5 planes (levels / files)
   exploded: 6 `.slice` groups of 40 squares (planes 5..1, then the
   selected plane flat), 13 edge polygons per slab. Top: a left-aligned
   vertical stack, the flat slice in the lower left, upright, taller than
   wide with rank 8, file 1 at its top left. Side: as in the cube, files
   5..1 from the upper right down to the lower left (each next slab lower
   and to the left, their outlines about as far apart as Top's, within
   10%), starting at the left, each slab's row lines 45° clockwise
   from horizontal and its column lines vertical, the flat slice in the lower
   right, over 40 px from the nearest slab and left of the separator, wider than tall with rank 8, level 5 at
   its top left. Slices don't overlap; the selected plane's slice is inside its
   halo (`#<view>-halo-slab`) and the flat slice has one
   (`#<view>-halo-flat`); the flat slice is clear of every slice; subtitle above everything, plane picker right of the row
   and left of the separator (Side: as far from file 5's slab as Top's is
   from its stack, its up arrow level with that slab's top, clear of the
   flat slice); the flat slice's cells are the same size as
   Front's (56 units); pieces are every piece on the board (counted in
   Front's open row) plus the flat slice's
   (screenshots `screenshot-<top|side>-open.png`). Clicking a square in
   plane 5's slice selects only plane 5 (the halo moves there); clicking
   the view's `clickAt` square in it selects that cell in plane 5 (Top
   5,7,2; Side 4,6,5); picking the plane back and clicking the flat slice's
   2,8,1 square restores the cell. Then the other
   modes are checked as in Front View below (`checkModes`), on
   `#top-view` / `#side-view`: 5 slabs, 240 squares, 65 edge polygons, the
   slabs clear of the flat slice throughout. Slice groups
   carry `data-plane` (slabs) or `data-flat`, and the driver orders them by
   plane (5..1, then flat), since Top draws its lower slabs
   first. Front in open must draw
   all 8 rank slices (200 squares, rank 8
   first), separate, left to right along a +20 degree axis, each a slanted
   slice, all the same size, the selected rank's slab surrounded by a halo half a
   cell wide on every side (`#front-halo-slab`; the flat slice below gets one
   of the same width, `#front-halo-flat`), with every piece
   on the board; subtitle above them, title at the same height as Top View's,
   plane picker right of them and left of the separator, centered on the
   row's height (screenshot `screenshot-front-open.png`). Each slice must
   be a slab one cell thick: 10 polygons in its `.edges` (5 top + 5 left
   faces), 80 in all, each slab's back edge left of its face and
   clear of the previous slice. The selected
   rank must also be drawn flat after the row (squares 200..224): a square,
   untilted grid at 56 units per cell (`FLAT_SCALE`, 0.8), left-aligned with the first
   slab's back edge, below every slice it shares x
   with, holding the same pieces as the selected slice (so the view draws the
   board's pieces plus that rank's). It clicks the
   middle square of rank 5's (small) slice and confirms only the rank
   changed (2,5,1) and the halo moved to rank 5's slice, then clicks the
   same square again (now in the haloed slice) and confirms 3,5,3 is
   selected, then clicks flat square 4,2 and confirms 2,5,4 is selected
   (`screenshot-front-open-rank5.png`), then restores rank 8 and the
   carried cell. `checkModes` then follows the other modes
   (`data-explode-phase` and `data-explode-fraction` on `#front-view`; slab
   positions include each `.slice` group's translate). closed: static for
   1000 ms at fraction 0, adjacent faces one cell apart, the selected slab's
   halo at opacity 0, centered on open's row, title, plane picker and flat
   slice where open has them (screenshot `screenshot-<view>-closed.png`);
   clicking the side face of plane 4's slab selects only that plane and
   leaves the cube closed. active: closed right away (slabs exactly where
   the closed mode has them), a sample partway through the expansion (face
   spacing cell + f × (open − cell)), open (exactly the open mode's row,
   halo opacity 1), then the contraction and closed again. The phases must
   start at about 800, 2000, 7000 and 7300 ms after the click; every sample
   must be centered on open's row, with all 225 squares, 80 edge polygons and
   the flat slice's halo, and the title, plane picker and flat slice
   unchanged (screenshots `screenshot-<view>-active-closed/expanding/open.png`).
   Then picks open and confirms it stays static and fully open for 1500
   ms (phase `static`), that active restarts at closed, and returns to open.
   Then picks closed again. Finally clicks "Front View" again and confirms only `#front-view`
   is shown, the cell is still 2,8,1, the diagonals are still on, and only
   `#front-title` ("Front View") is shown.
   `#not-implemented` (front-black, side-black) can't be reached from the
   view widget, so it's only checked to be hidden.
7. Prints any browser console/page errors and exits non-zero if there were
   any, or if any check above failed.
8. Kills its own server on exit (success, failure, or Ctrl-C).

`outDir` defaults to the skill directory itself (screenshots there are
gitignored); pass a path — e.g. the session scratchpad — to write them
elsewhere.

Sample output from a real run:

```
start: view front-view; cell 3,1,3
focus level: 1 -> 2
indicator cube highlights at 2,4,1: L 4, R 4, F 39, LR 0, LF 8, RF 5, LRF 1
indicator cube highlights at 5,4,1: L 32, R 0, F 32, LR 4, LF 15, RF 4, LRF 2
indicator cube highlights at 2,4,2: L 11, R 8, F 11, LR 1, LF 1, RF 1, LRF 0
diag overlay display (default): inline
diag overlay display (after clicking the inactive toggle): inline; widget {"opacity":0.35,"label":"ON","targets":0}
diag square colors (hex): #b34100 | #178217 | #b300b3 | #1953ff
cell display (rank/file before): {"coords":"2, 4, 1","values":"2,4,1","empty":true,"color":null,"letter":null,"name":null,"icon":false,"diag":"#b300b3"}
rank 5, file 2: widgets level 2, rank 5, file 2, diag ON
file 1: widgets level 2, rank 5, file 1, diag ON
cell display (black Triton at 2,8,1): {"coords":"2, 8, 1","values":"2,8,1","empty":false,"color":"BLACK","letter":"T #000000","name":"Triton","icon":true,"diag":"#b300b3"}
widget column: centers cell display 1187.1, row 1187.1, indicator cube 1187.0; diag toggle center y 500.2 (page 500); overlaps []
separator: {"x":997.089599609375,"top":95.33112335205078,"bottom":904.6689529418945,"stroke":"rgba(255,255,255,0.25)","width":"1","viewsRight":974.1697540283203}; widget column left 1019.9
view option: gap to view mode picker 15.2, center y 500.0 (diag toggle 500.2)
view mode picker: {"caption":"View Mode","options":"closed,open,active","selected":"closed","gap":15.2042236328125,"centerY":500.0816650390625,"diagCenterY":500.2436981201172}
view mode open: selected open; front shown true; widgets unmoved true
view mode after view changes: top open, front open
front: display {"front-view":"inline","side-view":"none","top-view":"none","not-implemented":"none"}
front: separator x 997.1, grid/plane picker right 974.2
front: 25 cells, 25 pieces; icon size 33.0x33.0; widgets unmoved: true
cell display (front: black Triton at 2,8,1, carried): {"coords":"2, 8, 1","values":"2,8,1","empty":false,"color":"BLACK","letter":"T #000000","name":"Triton","icon":true,"diag":"#b300b3"}
front after switching: widgets level 2, rank 8, file 1, diag ON
front plane (rank): fill #808080 -> #333333 -> #808080; pieces 25 -> 25 (rank 3: 0) -> 25
cell display (front, diagonals on): {"coords":"2, 8, 1","values":"2,8,1","empty":false,"color":"BLACK","letter":"T #000000","name":"Triton","icon":true,"diag":"#b300b3"}
front diag overlay: inline -> inline; 25 squares; colors #b34100 | #178217 | #b300b3 | #1953ff
front after clicking square 4,3: widgets level 3, rank 8, file 4, diag ON
cell display (front clicked): {"coords":"3, 8, 4","values":"3,8,4","empty":false,"color":"BLACK","letter":"T #000000","name":"Triton","icon":true,"diag":"#178217"}
front after clicking the carried cell: widgets level 2, rank 8, file 1, diag ON
front: titles shown ["Front View"]; title bottom 156.3, grid top 317.8
front subtitle: {"text":"Rank 8","top":156.7124786376953,"bottom":185.7124481201172,"titleBottom":156.3041534423828,"gridTop":317.7569580078125}
front plane picker: {"numerals":"87654321","selected":"8","highlights":1,"caption":"RANK","captionRotate":true,"rightOfGrid":true}
front after plane picker up: widgets level 2, rank 8, file 1, diag ON
front after plane picker down: widgets level 2, rank 7, file 1, diag ON
front after plane picker numeral 1: widgets level 2, rank 1, file 1, diag ON
front after plane picker back to 8: widgets level 2, rank 8, file 1, diag ON
front flat slice: row dy 0.00, column dx 0.00, height/width 1.000 (want 1.000)
front open (rank 8 selected): 225 squares in 8 slices; widths 73.4 73.4 73.4 73.4 73.4 73.4 73.4 73.4 (equal true); separate true; axis 20.00 deg; slice tilts ok true; 125 pieces (all 100); subtitle b...
front open (rank 8 selected) slabs: 80 edge polygons; clear of each other true
front open (rank 8 selected) halo: margins 7.81 7.81 7.81 7.81 (cell 15.61)
front open (rank 8 selected) placement: title y -711.6 (top view -711.6); picker center 392.1, row 195.9..588.2
front open (rank 8 selected) flat halo: margins 7.81 7.81 7.81 7.81
front open (rank 8 selected) flat slice: 25 squares; 280.0 x 280.0; row line 0.00 deg, column dx 0.00; left -526.2 (row -526.2); below the row true; 25 pieces (rank 8's slice 25)
front open after clicking rank 5's (small) slice: widgets level 2, rank 5, file 1, diag ON
front open (rank 5 selected): 225 squares in 8 slices; widths 73.4 73.4 73.4 73.4 73.4 73.4 73.4 73.4 (equal true); separate true; axis 20.00 deg; slice tilts ok true; 100 pieces (all 100); subtitle b...
front open (rank 5 selected) slabs: 80 edge polygons; clear of each other true
front open (rank 5 selected) halo: margins 7.81 7.81 7.80 7.81 (cell 15.61)
front open (rank 5 selected) placement: title y -711.6 (top view -711.6); picker center 392.1, row 195.9..588.2
front open (rank 5 selected) flat halo: margins 7.81 7.81 7.81 7.81
front open (rank 5 selected) flat slice: 25 squares; 280.0 x 280.0; row line 0.00 deg, column dx 0.00; left -526.2 (row -526.2); below the row true; 0 pieces (rank 5's slice 0)
front open after clicking rank 5's (haloed) slice: widgets level 3, rank 5, file 3, diag ON
front open after clicking the flat slice's square 4,2: widgets level 2, rank 5, file 4, diag ON
front back in open, carried cell restored: widgets level 2, rank 8, file 1, diag ON
front closed: spacing 15.6 (cell 15.6); {"closed":true,"static":true,"fixed":true,"centered":true,"complete":true,"flatClear":true}
front closed after clicking rank 4's side face: widgets level 2, rank 4, file 1, diag ON
front closed, rank restored: widgets level 2, rank 8, file 1, diag ON
front active: spacing closed 15.6 (cell 15.6), at f 0.39 50.4, open 104.9 (open mode 104.9); halo opacity 0/0/1/0; phases at expand 857, open 2048, contract 7052, closed 7348 ms; {"closed":true,"midwa...
front open: phase static, after 1500 ms static (still open true); back in active: phase closed
top: ... (the same checks; 40 cells, 20 pieces; level 2)
side: ... (the same checks; 40 cells, 20 pieces; file 1)
display after re-selecting front: {"front-view":"inline","side-view":"none","top-view":"none","not-implemented":"none"}
front after switching back: widgets level 2, rank 8, file 1, diag ON
no console errors
```

(`screenshot: ...` lines omitted, long lines cut.) When adding a new widget, add a matching
check to the driver.

## Run (human path)

```bash
npm run dev
```

Then open the URL Vite prints (default `http://localhost:5173/`). It shows
the default piece arrangement; add `?layout=initial` or `?layout=example1`
to choose one. Vite
hot-reloads on save. `Ctrl-C` to stop.

## Test

No test suite exists in this repo.

---

## Gotchas

- **Widget hit-targets have no id/class.** They're `<rect>` elements with
  `fill: rgba(255,255,255,0.001)` (nearly invisible, intentionally) and
  `style="cursor: pointer"` — that inline style is the only reliable
  selector, scoped by the widget's group id:
  - `#cell-indicator-cube-level`, `#cell-indicator-cube-rank`, `#cell-indicator-cube-file`: one
    per numeral, in drawn order (level 5..1, rank 8..1, file 1..5). The
    selected numeral's `<text>` has `opacity="1"`, the others `0.6`.
  - `#diag-toggle`: none while it's inactive (`enabled: false` in `scene.ts`);
    a single match when enabled.
  - `#view-option`: one per row, in order Front, Top, Side.
- **The view groups are toggled via `display`.** The SVG's view groups
  (`#front-view`, `#top-view`, `#side-view`, `#not-implemented`)
  are shown and hidden through their `display` attribute; there's no
  on-page view label or displayState readout.
- **Spawn the vite binary directly, not `npx vite`/`npm run dev`.** The
  driver kills its child on exit; with an npm/npx wrapper in between, the
  actual server can survive and keep the port.
- **Port 8123 can be left occupied by a previous killed run.** If a stray
  server is bound, `--strictPort` makes Vite fail rather than pick another
  port. Free it first: `lsof -ti:8123 -sTCP:LISTEN | xargs -r kill`.

## Troubleshooting

- **`Error: browserType.launch: Executable doesn't exist ...`**: Playwright's
  Chromium isn't downloaded. Run `npx playwright install chromium` from
  `.claude/skills/run-clc-26-004/`.
- **`spawn .../node_modules/.bin/vite ENOENT`**: the app's dependencies
  aren't installed; run `npm install` at the repo root.
- **Driver hangs at "server did not come up"**: port 8123 is taken (see
  Gotchas) or Vite failed to start; run `npx vite --port 8123 --strictPort`
  by hand to see its error.
