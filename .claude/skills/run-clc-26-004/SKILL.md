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
   Front View (`#front-view` shown) at cell 3,1,3, then picks cell 1,4,1,
   where the checks below start. The driver picks a coordinate with the plane
   picker of the view that has it (Front: rank, Top: level, Side: file),
   switching views and back, and reads the cell from the plane pickers'
   highlighted numerals (the cell display's coordinate readouts are
   disabled, `SHOW_COORDINATES` in `cellDisplay.ts`; it confirms
   `#cell-display-coords` and `#cell-display-level` are absent).
   Confirms there is no cell indicator cube (removed, see
   `docs/removed-widgets.md`).
3. Picks level 2 and confirms the selected level changes (`1 -> 2`);
   screenshots `screenshot-level2.png`.
4. Confirms Front View's diagonal overlay (`#front-slices .diag-squares`) starts shown (diagonals
   default to on) with colored squares, that there is no diag toggle widget
   (`#diag-toggle`, removed), and prints the overlay's distinct stroke colors;
   screenshots `screenshot-diag-on.png`.
5. Picks rank 5 and file 2, confirming
   only `rank` (4 -> 5) and `file` (1 -> 2) changed, then file 1.
   Checks the cell display (`#cell-display`, top of the widget column) shows the focus
   cell's piece, square and diag color (no coordinates): first an empty cell with its diag color, then, after clicking rank
   8, the black Triton at 2,8,1 (screenshots `screenshot-cell-black.png`).
   Confirms the widgets form one column, all centered on the same vertical
   line: the cell display at the top, the view-option widget + view mode
   picker row (halfway down the page) below it, not overlapping; that the view-option widget sits
   just left of the view mode picker, centered on its height;
   that the view mode picker (`#view-mode-picker`) is captioned "View Mode", offers closed, open and active with closed selected, and that clicking open
   (`[data-value="open"]`) highlights it without changing the view or moving
   a widget (screenshot `screenshot-view-mode-open.png`), that open stays
   selected after switching to Top View and back to Front View (the view
   mode carries over on a view change), then clicks closed
   to put it back; and that the
   separator line (`#widget-separator`, panel-outline stroke
   `rgba(255,255,255,0.25)`, width 1) runs the page's height between the
   views' slabs and the widget column, and that a horizontal line
   (`#widget-hseparator`, same stroke) runs from it to the right edge just
   below the selector row. That line marks off the column's bottom
   section, the temporary **dock**: each view's title, subtitle, plane
   picker and flat slice are drawn there (`#<view>-dock`), not around the
   slabs.
6. For each slice view (Front, Top, Side, in that order), in closed, with the
   counts, plane and diagonal checks made on the view's flat slice
   (`.slice[data-flat]`, the selected plane seen straight on):
   clicks the view in the view-option widget, carrying in the cell picked in
   step 5 (the black Triton at 2,8,1, with diagonals on). Confirms only its
   group (`#front-view`, `#top-view`, `#side-view`) is
   shown and no widget moved. Checks its cell and piece counts for the
   carried plane (Front rank 8: 25/25, Top level 2:
   40/20, Side file 1: 40/20), and that its icons match the other flat
   views' size. `dockInfo` then checks that its slabs are left of the
   separator, and that its title, subtitle, plane picker and flat slice
   are in `#<view>-dock`, right of the separator and below the horizontal
   line, stacked title, subtitle, then the picker with the flat slice
   right of it. The picker and flat slice must be bottom-aligned to the
   view area's bottom (the separator's bottom less 0.6 PITCH, within 3 px),
   and every view's dock must use the same scale. In Front it also checks that the cell display
   still shows the Triton at 2,8,1 and its diag color (diagonals carry
   over). Confirms the cell is still 2,8,1 (the cell carries over). Screenshots `screenshot-<front|top|side>-view.png`. Each
   view shows the plane at its own field (Front: rank, Top: level, Side:
   file), so it then picks that field one step over and back, confirming
   the first square's checker color flips and returns and the piece count
   returns; in Front it also picks rank 3 (an empty rank), confirming no
   pieces are drawn (screenshots `screenshot-front-rank3.png`). Then confirms
   the view's `.diag-squares` group is already shown, one square per cell
   in the same colors as Front's overlay at startup (screenshots `screenshot-<view>-diag-on.png`). Then clicks one square
   in the flat slice (Front 4,3; Top 2,7; Side 3,4), confirming nothing
   changes: for now the flat slice ignores clicks (screenshots
   `screenshot-<view>-clicked.png`).
   Confirms the view's title (`#<front|top|side>-title`, "Front View" etc.)
   is the only title shown, and that the subtitle
   under it (`#<view>-subtitle`, "Rank 1" / "Level 5" / "File 1") names the
   plane shown. Then checks the (docked) plane
   picker (`#<view>-plane-picker`): numerals max..1 top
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
   `unionBox(sel)` merges their client rects), except the flat slice's,
   which is in `#<view>-dock` (so the driver queries `#<view>-view` to
   take both, and compares the two by screen boxes, since the dock group
   has its own transform). Top and Side in open must draw their 5 planes (levels / files)
   exploded: 6 `.slice` groups of 40 squares (planes 5..1, then the
   selected plane flat), 13 edge polygons per slab. Top: a vertical stack, its slabs left-aligned with each other, within
   the viewBox's height (`inHeight`), the flat slice docked, upright, taller than
   wide with rank 8, file 1 at its top left. Side: as in the cube, files
   5..1 from the upper right down to the lower left (each next slab lower
   and to the left, their outlines about as far apart as Top's, within
   10%), each slab's row lines 30° clockwise
   from horizontal and its column lines vertical, the flat slice docked, wider than tall with rank 8, level 5 at
   its top left. Slices don't overlap; the selected plane's slice is inside its
   halo (`#<view>-halo-slab`) and the flat slice has one
   (`#<view>-halo-flat`); the flat slice is clear of every slice; the slabs
   are left of the separator, the subtitle and plane picker right of it and
   below the horizontal line, the picker clear of the flat slice; the flat slice's cells are the same size as
   Front's (11.2 units); pieces are every piece on the board (counted in
   Front's open row) plus the flat slice's
   (screenshots `screenshot-<top|side>-open.png`). Clicking a square in
   plane 5's slice selects only plane 5 (the halo moves there); clicking
   the view's `clickAt` square in it selects that cell in plane 5 (Top
   5,7,2; Side 4,6,5); picking the plane back
   and clicking the selected slab's 2,8,1 square (under a piece icon, so the
   click must pass through it) restores the cell. Then the other
   modes are checked as in Front View below (`checkModes`), on
   `#top-view` / `#side-view`: 5 slabs, 240 squares, 65 edge polygons, the
   slabs clear of the flat slice throughout. Slice groups
   carry `data-plane` (slabs) or `data-flat`, and the driver orders them by
   plane (5..1, then flat), since Top draws its lower slabs
   first. Front in open must draw
   all 8 rank slices (200 squares, rank 8
   first), separate, left to right along a +30 degree axis, each a slanted
   slice, all the same size, the selected rank's slab surrounded by a halo half a
   cell wide on every side (`#front-halo-slab`; the flat slice gets one half
   of its own cells wide, `#front-halo-flat`), with every piece
   on the board; the slabs left of the separator, the subtitle and plane
   picker docked right of it and below the horizontal line, the title at the
   same (dock) height as Top View's (screenshot `screenshot-front-open.png`). Each slice must
   be a slab one cell thick: 10 polygons in its `.edges` (5 top + 5 left
   faces), 80 in all, each slab's back edge left of its face and
   clear of the previous slice. The selected
   rank must also be drawn flat after the row (squares 200..224): a square,
   untilted grid at 11.2 units per cell (`FLAT_SCALE`, temporarily 0.16, in
   the dock's coordinates), docked right of the plane picker, holding the same pieces as the selected slice (so the view draws the
   board's pieces plus that rank's). It clicks the
   middle square of rank 5's (small) slice and confirms only the rank
   changed (2,5,1) and the halo moved to rank 5's slice, then clicks the
   same square again (now in the haloed slice) and confirms 3,5,3 is
   selected, then clicks flat square 4,2 and confirms nothing changes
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
   Then `checkAngles` checks the slabs' rank edges
   and file edges are at 30 degrees and level edges vertical. Then picks closed again. Finally clicks "Front View" again and confirms only `#front-view`
   is shown, the cell is still 2,8,1, the diagonals are still on, and only
   `#front-title` ("Front View") is shown. Then compares the three views'
   closed cubes (recorded by `checkModes`): the slabs' outline must be the
   same box (within 1 SVG unit) with the same cell size in Front, Top and
   Side, and each cube face shaded the same (top 1, front 0.8, left 0.6:
   Front's slab face is the front, Top's the top, Side's the left).
   `#not-implemented` (front-black, side-black) can't be reached from the
   view widget, so it's only checked to be hidden.
7. Prints any browser console/page errors and exits non-zero if there were
   any, or if any check above failed.
8. Kills its own server on exit (success, failure, or Ctrl-C).

Combo View has its own script, `combo.mjs [outDir]` (about 25 s), on port
8124, so run it at the same time as the driver:

```bash
node .claude/skills/run-clc-26-004/driver.mjs "$OUT" & node .claude/skills/run-clc-26-004/combo.mjs "$OUT"; wait
```

It checks that closed shows Top View's exact closed cube with `open`
disabled; that entering in open switches to active; that active plays a full
7.3 s cycle each of Front, Top and Side, then Front again (recorded frame by
frame), titled "Combo View" with the playing view's subtitle; that picking a
plane mid-animation keeps its place; and that leaving keeps active and
enables open again. Screenshots `screenshot-combo-closed.png` and
`screenshot-combo-active-<front|top|side>.png`.

`outDir` defaults to the skill directory itself (screenshots there are
gitignored); pass a path — e.g. the session scratchpad — to write them
elsewhere.

Sample output from a real run:

```
start: view front-view; cell 3,1,3
focus level: 1 -> 2
diag overlay display (default): inline
diag square colors (hex): #b34100 | #178217 | #b300b3 | #1953ff
cell display (rank/file before): {"empty":true,"color":null,"letter":null,"name":null,"icon":false,"diag":"#b300b3"}
rank 5, file 2: widgets level 2, rank 5, file 2
file 1: widgets level 2, rank 5, file 1
cell display (black Triton at 2,8,1): {"empty":false,"color":"BLACK","letter":"T #000000","name":"Triton","icon":true,"diag":"#b300b3"}
widget column: centers cell display 1230.3, row 1230.3; view mode picker center y 500.1 (page 500); overlaps []
separator: {"x":1085.5050048828125,"top":59.44774627685547,"bottom":940.5522994995117,"stroke":"rgba(255,255,255,0.25)","width":"1","viewsRight":676.7323608398438}; widget column left 1110.3
horizontal line: {"y":580.1962890625,"left":1085.5050048828125,"right":1400,"rowBottom":555.3677368164062,"flat":true,"stroke":"rgba(255,255,255,0.25)","width":"1"}
view option: gap to view mode picker 16.6, center y 500.0 (view mode picker 500.1)
view mode picker: {"caption":"View Mode","options":"closed,open,active","selected":"closed"}
view mode open: selected open; front shown true; widgets unmoved true
view mode after view changes: top open, front open
front: display {"front-view":"inline","side-view":"none","top-view":"none","not-implemented":"none"}
front: slabs right 676.7, separator x 1085.5; dock line y 580.2, title top 600.3, picker bottom 890.9, flat bottom 890.9 (align 890.9); translate(472.39, -300.73) scale(0.6168); {"inDock":true,"slabsLeft":true,"sameScale":true,"right":true,"below":true,"order":true,"bottom":true}
front: 25 cells, 25 pieces; icon size 4.4x4.4; widgets unmoved: true
cell display (front: black Triton at 2,8,1, carried): {"empty":false,"color":"BLACK","letter":"T #000000","name":"Triton","icon":true,"diag":"#b300b3"}
front after switching: widgets level 2, rank 8, file 1
front plane (rank): fill #808080 -> #333333 -> #808080; pieces 25 -> 25 (rank 3: 0) -> 25
cell display (front, diagonals on): {"empty":false,"color":"BLACK","letter":"T #000000","name":"Triton","icon":true,"diag":"#b300b3"}
front diag overlay: inline; 25 squares; colors #b34100 | #178217 | #b300b3 | #1953ff
front after clicking the flat slice's square 4,3 (no change): widgets level 2, rank 8, file 1
front: titles shown ["Front View"]
front subtitle: {"text":"Rank 8","top":624.7587280273438,"bottom":643.7587280273438,"titleBottom":624.3397216796875}
front plane picker: {"numerals":"87654321","selected":"8","highlights":1,"caption":"RANK","captionRotate":true}
front after plane picker up: widgets level 2, rank 8, file 1
front after plane picker down: widgets level 2, rank 7, file 1
front after plane picker numeral 1: widgets level 2, rank 1, file 1
front after plane picker back to 8: widgets level 2, rank 8, file 1
front flat slice: row dy 0.00, column dx 0.00, height/width 1.000 (want 1.000)
front open (rank 8 selected): 225 squares in 8 slices; widths 79.1 79.1 79.1 79.1 79.1 79.1 79.1 79.1 (equal true); separate true; axis 30.00 deg; slice tilts ok true; 125 pieces (all 100); slices top 172.6, right 1047.5, picker 1184.3..1225.2, separator 1085.5; subtitle top 624.8, line 580.2
front open (rank 8 selected) slabs: 80 edge polygons; clear of each other true
front open (rank 8 selected) halo: margins 9.13 9.14 9.13 9.14 (cell 18.27)
front open (rank 8 selected) placement: title y 21.0 (top view 21.0); row 161.8..838.2
front open (rank 8 selected) flat halo: margins 5.60 5.60 5.60 5.60
front open (rank 8 selected) flat slice: 25 squares; 56.0 x 56.0; row line 0.00 deg, column dx 0.00; docked true; 25 pieces (rank 8's slice 25)
front open after clicking rank 5's (small) slice: widgets level 2, rank 5, file 1
front open (rank 5 selected): 225 squares in 8 slices; widths 79.1 79.1 79.1 79.1 79.1 79.1 79.1 79.1 (equal true); separate true; axis 30.00 deg; slice tilts ok true; 100 pieces (all 100); slices top 172.6, right 1047.5, picker 1184.3..1225.2, separator 1085.5; subtitle top 624.8, line 580.2
front open (rank 5 selected) slabs: 80 edge polygons; clear of each other true
front open (rank 5 selected) halo: margins 9.13 9.14 9.13 9.13 (cell 18.27)
front open (rank 5 selected) placement: title y 21.0 (top view 21.0); row 161.8..838.2
front open (rank 5 selected) flat halo: margins 5.60 5.60 5.60 5.60
front open (rank 5 selected) flat slice: 25 squares; 56.0 x 56.0; row line 0.00 deg, column dx 0.00; docked true; 0 pieces (rank 5's slice 0)
front open after clicking rank 5's (haloed) slice: widgets level 3, rank 5, file 3
front open after clicking the flat slice's square 4,2 (no change): widgets level 3, rank 5, file 3
front back in open, carried cell restored: widgets level 2, rank 8, file 1
front closed: spacing 18.3 (cell 18.3); {"closed":true,"static":true,"fixed":true,"centered":true,"complete":true,"flatClear":true}
front closed after clicking rank 4's side face: widgets level 2, rank 4, file 1
front closed, rank restored: widgets level 2, rank 8, file 1
front active: spacing closed 18.3 (cell 18.3), at f 0.389 58.5, open 121.7 (open mode 121.7); halo opacity 0/0/1/0; phases at expand 861, open 2051, contract 7060, closed 7361 ms; {"closed":true,"midway":true,"open":true,"againClosed":true,"centered":true,"fixed":true,"complete":true,"flatClear":true,"halo":true,"timing":true}
front open: phase static, after 1500 ms static (still open true); back in active: phase closed
front open: column, row and depth angles 30.0,90.0,-30.0 (want 30,90,-30)
top: display {"front-view":"none","side-view":"none","top-view":"inline","not-implemented":"none"}
top: slabs right 676.7, separator x 1085.5; dock line y 580.2, title top 669.3, picker bottom 890.9, flat bottom 890.9 (align 890.9); translate(472.39, -242.44) scale(0.6168); {"inDock":true,"slabsLeft":true,"sameScale":true,"right":true,"below":true,"order":true,"bottom":true}
top: 40 cells, 20 pieces; icon size 4.4x4.4; widgets unmoved: true
top after switching: widgets level 2, rank 8, file 1
top plane (level): fill #a0a0a0 -> #1f1f1f -> #a0a0a0; pieces 20 -> 20 -> 20
top diag overlay: inline; 40 squares; colors #178217 | #b34100 | #b300b3 | #1953ff
top after clicking the flat slice's square 2,7 (no change): widgets level 2, rank 8, file 1
top: titles shown ["Top View"]
top subtitle: {"text":"Level 2","top":693.6757202148438,"bottom":712.6757202148438,"titleBottom":693.2567138671875}
top plane picker: {"numerals":"54321","selected":"2","highlights":1,"caption":"LEVEL","captionRotate":true}
top after plane picker up: widgets level 3, rank 8, file 1
top after plane picker down: widgets level 2, rank 8, file 1
top after plane picker numeral 1: widgets level 1, rank 8, file 1
top after plane picker back to 2: widgets level 2, rank 8, file 1
top flat slice: row dy 0.00, column dx 0.00, height/width 1.600 (want 1.600)
top open: squares 40,40,40,40,40,40; edges 13,13,13,13,13,0; flat 41x65 (cell 8.2; 11.20 units, front 11.20); 120 pieces (all 100); outline gaps 32.8,32.8,32.8,32.8; {"squares":true,"edges":true,"separate":true,"gap":true,"tilt":true,"halo":true,"flat":true,"title":true,"picker":true,"slabsLeft":true,"inHeight":true,"pieces":true,"sameCell":true}
top open after clicking a square in level 5's slice: widgets level 5, rank 8, file 1
top open after clicking square 2,7 in the selected slice: widgets level 5, rank 7, file 2
top open after clicking the carried cell in the selected slice: widgets level 2, rank 8, file 1
top closed: spacing 18.3 (cell 18.3); {"closed":true,"static":true,"fixed":true,"centered":true,"complete":true,"flatClear":true}
top closed after clicking level 4's side face: widgets level 4, rank 8, file 1
top closed, level restored: widgets level 2, rank 8, file 1
top active: spacing closed 18.3 (cell 18.3), at f 0.379 67.2, open 147.5 (open mode 147.5); halo opacity 0/0/1/0; phases at expand 843, open 2039, contract 7047, closed 7338 ms; {"closed":true,"midway":true,"open":true,"againClosed":true,"centered":true,"fixed":true,"complete":true,"flatClear":true,"halo":true,"timing":true}
top open: phase static, after 1500 ms static (still open true); back in active: phase closed
top open: column, row and depth angles 30.0,-30.0,90.0 (want 30,-30,90)
side: display {"front-view":"none","side-view":"inline","top-view":"none","not-implemented":"none"}
side: slabs right 676.7, separator x 1085.5; dock line y 580.2, title top 669.3, picker bottom 890.9, flat bottom 890.9 (align 890.9); translate(472.39, -242.44) scale(0.6168); {"inDock":true,"slabsLeft":true,"sameScale":true,"right":true,"below":true,"order":true,"bottom":true}
side: 40 cells, 20 pieces; icon size 4.4x4.4; widgets unmoved: true
side after switching: widgets level 2, rank 8, file 1
side plane (file): fill #808080 -> #333333 -> #808080; pieces 20 -> 20 -> 20
side diag overlay: inline; 40 squares; colors #b34100 | #1953ff | #b300b3 | #178217
side after clicking the flat slice's square 3,4 (no change): widgets level 2, rank 8, file 1
side: titles shown ["Side View"]
side subtitle: {"text":"File 1","top":693.6757202148438,"bottom":712.6757202148438,"titleBottom":693.2567138671875}
side plane picker: {"numerals":"54321","selected":"1","highlights":1,"caption":"FILE","captionRotate":true}
side after plane picker up: widgets level 2, rank 8, file 2
side after plane picker down: widgets level 2, rank 8, file 1
side after plane picker numeral 1: widgets level 2, rank 8, file 1
side after plane picker back to 1: widgets level 2, rank 8, file 1
side flat slice: row dy 0.00, column dx 0.00, height/width 0.625 (want 0.625)
side open: squares 40,40,40,40,40,40; edges 13,13,13,13,13,0; flat 65x41 (cell 8.2; 11.20 units, front 11.20); 120 pieces (all 100); outline gaps 30.1,30.1,30.1,30.1; {"squares":true,"edges":true,"separate":true,"gap":true,"tilt":true,"halo":true,"flat":true,"title":true,"picker":true,"slabsLeft":true,"inHeight":true,"pieces":true,"sameCell":true}
side open after clicking a square in file 5's slice: widgets level 2, rank 8, file 5
side open after clicking square 3,4 in the selected slice: widgets level 4, rank 6, file 5
side open after clicking the carried cell in the selected slice: widgets level 2, rank 8, file 1
side closed: spacing 18.3 (cell 18.3); {"closed":true,"static":true,"fixed":true,"centered":true,"complete":true,"flatClear":true}
side closed after clicking file 4's side face: widgets level 2, rank 8, file 4
side closed, file restored: widgets level 2, rank 8, file 1
side active: spacing closed 18.3 (cell 18.3), at f 0.383 66.6, open 144.4 (open mode 144.4); halo opacity 0/0/1/0; phases at expand 862, open 2054, contract 7062, closed 7361 ms; {"closed":true,"midway":true,"open":true,"againClosed":true,"centered":true,"fixed":true,"complete":true,"flatClear":true,"halo":true,"timing":true}
side open: phase static, after 1500 ms static (still open true); back in active: phase closed
side open: column, row and depth angles -30.0,90.0,30.0 (want -30,90,30)
display after re-selecting front: {"front-view":"inline","side-view":"none","top-view":"none","not-implemented":"none"}
front after switching back: widgets level 2, rank 8, file 1
closed cubes: front [-201.5,4.2,-494.6,-284.5] cell 18.27 shading {"face":0.8,"sides":[1,0.6]}; top [-201.5,4.2,-494.6,-284.5] cell 18.27 shading {"face":1,"sides":[0.8,0.6]}; side [-201.5,4.2,-494.6,-284.5] cell 18.27 shading {"face":0.6,"sides":[1,0.8]}; {"front":true,"top":true,"side":true}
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
  - `#view-option`: one per row, in order Front, Top, Side, Combo.
  - In Combo View, the view mode picker's `open` row is disabled:
    `cursor: not-allowed` and a `data-disabled` attribute.
- **The view groups are toggled via `display`.** The SVG's view groups
  (`#front-view`, `#top-view`, `#side-view`, `#combo-view`, `#not-implemented`)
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
