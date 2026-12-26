# Removed widgets

Widgets that were taken out of the app, described here so a later one with similar functionality can reuse the ideas or the code.

## Cell display coordinates (disabled, not removed)

Disabled December 2026. The cell display (`src/display/widgets/cellDisplay.ts`) had two readouts of the focus cell's coordinates: a large "level, rank, file" line across its top (`#cell-display-coords`, e.g. "5, 2, 4"), and a column right of the enlarged square with the labels LEVEL, RANK and FILE and their values (`#cell-display-level`, `-rank`, `-file`, plus `-label` elements). The code is still in the file, behind `const SHOW_COORDINATES = false`. Setting it to `true` builds both again and restores the old layout (the panel goes back to `PITCH * 4` wide and grows taller for the top line). With it off, the elements aren't created at all and the panel is only as wide as the letter column plus the square, about the width of the view selector + view mode picker row. That narrows the whole widget column, so the scene, which fits the page by width, draws the views larger. The `update()` contract didn't change: the scene still passes `level`, `rank` and `file`. The run-clc-26-004 driver now reads the selected cell from the plane pickers, and checks that the coordinate elements are absent. Turning them back on means updating that check.

## Cell indicator cube

Removed December 2026. It showed the selected cell (level, rank, file) on a small cube, and let the user change it.

![The cell indicator cube with cell 2,8,1 selected](images/cell-indicator-cube.png)

### What it did

- **Cube:** a small opaque 5x5x8 cube at the bottom of the widget column, with checkered faces and no pieces. The top (level 5), front (rank 1) and left (file 1) faces were visible.
- **Numerals:** clickable rows along three edges: FILE 1..5 (upper left), RANK 8..1 (lower left), LEVEL 5..1 (right). Clicking one changed only that coordinate. The current value of each was highlighted.
- **Colors:** it colored every visible square lying on the selected level, rank or file. Light and dark squares kept their checker pattern in the single colors; the mixes were solid.

| Square lies on the selected | Constants in `src/display/render/constants.ts` | Light / dark |
|---|---|---|
| level | `LIGHT_GREEN`, `DARK_GREEN` | `#339933` / `#336633` |
| rank | `LIGHT_RED`, `DARK_RED` | `#993333` / `#663333` |
| file | `LIGHT_BLUE`, `DARK_BLUE` | `#333399` / `#333366` |
| level and rank | `GREEN_RED` | `#999933` |
| level and file | `GREEN_BLUE` | `#339999` |
| rank and file | `RED_BLUE` | `#993399` |
| all three (the selected cell) | `CELL_HIGHLIGHT` | `#ff8000` |

The constants are still in the code, though nothing uses them now.

**Limitation:** only surface cells could be shown. For a cell inside the cube, the colored bands showed its level, rank and file, but no orange square appeared.

### Getting the code back

The last commit that has it is `12c8018`:

```bash
git show 12c8018:src/display/widgets/cellIndicatorCube.ts      # the widget
git show 12c8018:src/display/scene.ts                          # how it was wired in
git show 12c8018:.claude/skills/run-clc-26-004/driver.mjs      # how it was tested
```

Earlier steps: `b4d608a` (added as a cell picker), `087e145` (green/red/blue highlights), `1a247ad` (final camera angles).

### How it worked

- **Projection:** a parallel camera, with the cube turned 30° (`TURN`) and seen from 30° above horizontal (`ELEVATION`). Those two angles gave one screen vector per axis (`V_FILE`, `V_RANK`, `V_LEVEL`), and `project(r, l, f)` added them up. Changing the angles changed everything else to match. These weren't the angles of the main slabs, which are drawn in a true isometric view.
- **Faces:** `faceSquares()` made one polygon per visible cell face (105 in all), each tagged with its cell. `restyle()` recolored them by building a key from which coordinates matched (`L`, `R`, `F`, `LR`, ..., `LRF`) and looking it up in `HIGHLIGHT_COLORS`. Nothing was rebuilt on a change.
- **Numerals and labels:** placed out from each cell's midpoint along the edge's outward normal (`edgeDir`), so they followed the edge's slope. Rank numerals were smaller, because ranks were the most foreshortened axis and larger ones overlapped.
- **Bounds:** included the numerals and the corners of the rotated labels, so the widget could be centered and anchored by its real extent.

### How it was wired

- `buildCellIndicatorCube(anchorX, anchorBottomY, { initial, checkerColors, edgeColor, isDarkCell })` returned the usual `{ el, setValue, minX, maxX, minY, maxY }`. `scene.ts` passed `CHECKER_COLORS.focus`, `PERIMETER_COLOR` and `isDarkCell`.
- A click fired a `display-change` event for `level`, `rank` or `file`. `scene.ts` still handles those three, since the views fire them too.
- `refreshDisplay()` called its `setValue({ level, rank, file })` after every change, which updated it without firing an event.
- `buildControls` gave it its own row at the bottom of the widget column, level with the bottom of the view area.

### How it was tested

The driver clicked the numerals to set up its cells, and counted the squares of each color:

| Cell (level, rank, file) | L | R | F | LR | LF | RF | LRF |
|---|---|---|---|---|---|---|---|
| 2,4,1 | 4 | 4 | 39 | 0 | 8 | 5 | 1 |
| 5,4,1 | 32 | 0 | 32 | 4 | 15 | 4 | 2 |
| 2,4,2 | 11 | 8 | 11 | 1 | 1 | 1 | 0 |

The cell on the edge between two faces (5,4,1) counts twice, once per face.

### What does its job now

- **Showing the cell:** the cell display gives its coordinates, piece and colors. Nothing shows where the cell is in the whole cube.
- **Changing the cell:** each view's plane picker changes one coordinate (Front: rank, Top: level, Side: file), and clicking a square in the selected slab sets all three. No single widget changes all three coordinates without switching views.
