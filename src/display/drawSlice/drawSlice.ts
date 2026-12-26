// @ts-nocheck
import { pieceAt, LEVEL_MAX, RANK_MAX, FILE_MAX } from '../../gameState/gameState.ts';
import { PITCH, BACKGROUND_COLOR } from '../render/constants.ts';
import { svgEl } from '../render/svg.ts';
import { renderPieceIcon } from '../render/pieceIcons.ts';
import {
  PERIMETER_COLOR, PERIMETER_HIGHLIGHT, checkerColor, perimeterStroke,
  isDarkCell, DIAG_COLORS, diagForCell, DIAG_SQUARE_MARGIN, DIAG_SQUARE_STROKE_WIDTH,
} from '../render/cellColors.ts';
import { buildPlanePicker, planePickerSize } from '../widgets/planePicker.ts';
import {
  buildViewTitle, buildViewSubtitle, VIEW_SUBTITLE_LINE, emitDisplayChange,
} from '../widgets/widgetChrome.ts';

// Slice views: the cube cut into slices, one per plane (a rank in Front, a
// level in Top, a file in Side), each a cols x rows grid of squares. Every
// plane is drawn as a slab one cell thick, and the selected plane is also
// drawn flat, seen straight on. Each view shows the plane `plane(state)`
// picks from the display state (falling back to the plane its view starts on
// when that field is null), and maps a grid square (col, row) of a plane to
// its cell; `rowsAreLevels` says whether the rows are levels (front, side)
// or ranks (top), which decides how the frame shows the focus level. `title`
// is drawn above the slabs, with "`planeName` {plane}" under it;
// `planeField` (with its caption and maximum) is the field the view's plane
// picker changes.
//
// Edges along the ranks run down to the right (toward rank 1) at
// RANK_TILT_DEGREES, edges along the files up to the right (toward file 5) at
// FILE_TILT_DEGREES, edges along the levels vertical. At 30 degrees both, it is
// a true isometric view.
//
// The view mode only says how far apart the slabs are:
// - closed: pushed together into one solid cube.
// - open: spread out along `explode.axis`, not touching.
// - active: moving between the two in a loop (see explodeAt): they hold
//   closed, slide apart (easing in and out), hold open, then slide back
//   together, faster.
// Everything else (title, plane picker, flat slice) is the same in all
// three. The slabs are laid out open once; applyExplode then only moves each
// slab's group (and the selected slab's halo) by a translate, keeping the
// slabs centered on the open row. The view's root carries the phase and the
// explode fraction as `data-explode-phase` (`static` when not animating) and
// `data-explode-fraction`.
//
// Open, the slabs run from plane planeMax to plane 1 (front: left to right,
// down at RANK_TILT_DEGREES; top: top to bottom; side: from the upper right down to
// the lower left, as in the cube), all the same size. Every view uses the
// same slab scale and puts the closed cube's center on the same point (the
// bbox's center), so all three close into the same cube, in the same place,
// and expand from it (see openRowAt and buildSliceViews). Closed, neighboring slabs are one cell apart
// along the depth (top: each level's top face right under the level above's
// bottom). Each slice is drawn in its own group, back to front, so the
// closed cube hides what's inside it.
//
// A slab's columns run along `isoColStep` (front: the files, up to the
// right; side: the ranks, down to the right) and its rows straight
// up; with `slant` (top) it is drawn as the cube's top face instead: columns
// (files) along `slant.col`, up and to the right, rows (ranks) along
// `slant.row`, up and to the left. Its face is the plane's face, and its
// depth runs one cell along `explode.depth` (front: back, as in the cube;
// top: down; side: toward file 5, up and to the right, as in the cube),
// showing the `explode.faces` grid edges' side faces, one parallelogram per
// edge cell in that cell's checker color. Each face is shaded as the cube
// face it is (`explode.face` for the slab's own face, `cubeFace` for each side
// face; CUBE_FACE_BRIGHTNESS), so the closed cube is shaded alike in every
// view.
//
// The selected plane's slab is marked by a halo HALO_CELLS cells wide around
// its outline, fading from white at its edge to the background, drawn behind
// everything (so the neighboring slabs cover the parts that reach under
// them). It is hidden while closed, and in active fades in at the end of the
// expansion and out during the contraction. Clicking a square or a side face
// in the selected slab selects its cell; in any other slab it selects only
// that slab's plane.
//
// The flat slice is upright (columns right, rows up), in the lower right
// corner, against the bbox's right and bottom edges (without
// `explode.flatCorner` "bottom-right": the lower left), clear of the slabs,
// at FLAT_SCALE in every view (so all three views' flat cells are the same
// size), or smaller if only less fits. It always has a halo, HALO_CELLS of
// its own cells wide, and shows pieces like the selected slab. For now it is
// a thumbnail, out of the way, and ignores clicks.
// The angles from horizontal of the slabs' edges along the ranks and along
// the files. The view area has its own (TILT_DEGREES in render/constants.ts).
const RANK_TILT_DEGREES = 30;
const FILE_TILT_DEGREES = 30;
const RANK_TILT_RAD = RANK_TILT_DEGREES * Math.PI / 180;
const FILE_TILT_RAD = FILE_TILT_DEGREES * Math.PI / 180;
// The screen directions (unit vectors) toward file 5 and toward rank 1, and
// the opposite of a direction.
const TOWARD_FILE_5 = { x: Math.cos(FILE_TILT_RAD), y: -Math.sin(FILE_TILT_RAD) };
const TOWARD_RANK_1 = { x: Math.cos(RANK_TILT_RAD), y: Math.sin(RANK_TILT_RAD) };
const opposite = (v) => ({ x: -v.x, y: -v.y });
const HALO_CELLS = 0.5;
const EXPLODE_GAP = PITCH * 0.15;
// The gap between the outlines of Side View's exploded slabs: about what
// Top View's bounding-box spacing leaves between its slabs' outlines.
const SIDE_OUTLINE_GAP = PITCH * 0.43;
// The least gap between Side View's slabs and its flat slice.
const SIDE_FLAT_GAP = PITCH * 0.6;
// How finely the active animation is sampled to keep its slabs clear of the
// flat slice.
const FLAT_CLEAR_STEPS = 40;
// The flat slice's scale (1: PITCH-sized squares): the same in every view,
// so their cells match. Temporarily 20% of its normal 0.8 (the largest that
// fits in all of them), to keep it out of the way of other layout work.
const FLAT_SCALE = 0.16;
// The dock (for now, every view's is at the bottom of the widget column; see
// buildSliceViews): its title block's height (title and subtitle), the gap
// under it and between the plane picker and the flat slice, and the least
// width its title needs, all at natural size, before the dock's scale.
const DOCK_TITLE_BLOCK = PITCH * 0.9;
const DOCK_GAP = PITCH * 0.2;
const DOCK_TITLE_WIDTH = PITCH * 2.2;
// The gap between the open row and the plane picker beside it (undocked).
const PICKER_GAP = PITCH * 0.3;
// The active animation, in ms: hold the closed cube, expand into the open
// row, hold it, contract back into the cube; then again. The selected slab's
// halo fades in over the last ACTIVE_HALO_FADE of the expansion, and out over
// the contraction.
export const ACTIVE_HOLD_CLOSED = 800;
export const ACTIVE_EXPAND = 1200;
export const ACTIVE_HOLD_OPEN = 5000;
export const ACTIVE_CONTRACT = 300;
export const ACTIVE_HALO_FADE = 300;
const easeInOut = (u) => (1 - Math.cos(Math.PI * u)) / 2;
// The animation `ms` after it started: its phase, the explode fraction f
// (0: closed, the slabs touching; 1: open)
// and the selected slab's halo opacity.
const explodeAt = (ms) => {
  let t = ms % (ACTIVE_HOLD_CLOSED + ACTIVE_EXPAND + ACTIVE_HOLD_OPEN + ACTIVE_CONTRACT);
  if (t < ACTIVE_HOLD_CLOSED) return { phase: "closed", f: 0, halo: 0 };
  t -= ACTIVE_HOLD_CLOSED;
  if (t < ACTIVE_EXPAND) {
    const fade = Math.min(ACTIVE_HALO_FADE, ACTIVE_EXPAND);
    return { phase: "expand", f: easeInOut(t / ACTIVE_EXPAND), halo: Math.max(0, (t - (ACTIVE_EXPAND - fade)) / fade) };
  }
  t -= ACTIVE_EXPAND;
  if (t < ACTIVE_HOLD_OPEN) return { phase: "open", f: 1, halo: 1 };
  t -= ACTIVE_HOLD_OPEN;
  const u = t / ACTIVE_CONTRACT;
  return { phase: "contract", f: 1 - easeInOut(u), halo: 1 - u };
};
// The brightness of each of the closed cube's visible faces, the same in
// every view: its top (level 5), its front (rank 1) and its left (file 1).
const CUBE_FACE_BRIGHTNESS = { top: 1, front: 0.8, left: 0.6 };
// How the slabs rest in the view modes that don't animate.
const RESTING = {
  closed: { phase: "static", f: 0, halo: 0 },
  open: { phase: "static", f: 1, halo: 1 },
};
const SLICE_VIEWS = {
  // The focus rank, seen from in front of it (white's side).
  "front-white": {
    id: "front-view", prefix: "front", cols: FILE_MAX, rows: LEVEL_MAX, rowsAreLevels: true,
    title: "Front View", planeName: "Rank", planeField: "rank", planeLabel: "RANK", planeMax: RANK_MAX,
    plane: (state) => state.rank ?? 1,
    cellAt: (col, row, rank) => ({ rank, level: row, file: col }),
    // Files up and to the right, like the cube's file axis. Ranks 8..1 down
    // and to the right: rank 8 at the back, rank 1 at the front. Each slab's
    // depth runs up and to the left, toward rank 8.
    isoColStep: TOWARD_FILE_5,
    explode: {
      axis: TOWARD_RANK_1,
      depth: opposite(TOWARD_RANK_1),
      face: "front",
      faces: [{ edge: "top", cubeFace: "top" }, { edge: "left", cubeFace: "left" }],
      flatCorner: "bottom-right",
    },
  },
  // The focus file, seen from outside it (white's left): rank 8 at the left
  // and rank 1 at the right, as on the cube's visible file-1 face.
  "side-white": {
    id: "side-view", prefix: "side", cols: RANK_MAX, rows: LEVEL_MAX, rowsAreLevels: true,
    title: "Side View", planeName: "File", planeField: "file", planeLabel: "FILE", planeMax: FILE_MAX,
    plane: (state) => state.file ?? 1,
    cellAt: (col, row, file) => ({ rank: RANK_MAX + 1 - col, level: row, file }),
    // Ranks down and to the right, toward rank 1. Files 5..1 from the upper right down to the lower left, as in the
    // cube: each slab's depth runs one file up and to the right (toward
    // file 5, the cube's file axis), so file 1 is in front and the slabs
    // pushed together are the cube's file layers. Each shows its level-5
    // top and rank-1 end (the cube's top and front faces). The slabs'
    // outlines are SIDE_OUTLINE_GAP apart, about as in Top. The row starts
    // at the left edge and runs into the lower left, so the flat slice goes
    // in the lower right. The plane picker is beside file 5's slab, tops
    // level, above the flat slice.
    isoColStep: TOWARD_RANK_1,
    explode: {
      axis: opposite(TOWARD_FILE_5),
      depth: TOWARD_FILE_5,
      face: "left",
      faces: [{ edge: "top", cubeFace: "top" }, { edge: "right", cubeFace: "front" }],
      flatCorner: "bottom-right",
      outlineGap: SIDE_OUTLINE_GAP,
      flatGap: SIDE_FLAT_GAP,
      pickerAtTop: true,
    },
  },
  // The focus level, seen from above. Its slabs are drawn as the cube's top
  // face (see `slant` above): rank 1, file 1 at the bottom corner, files up
  // to the right, ranks up to the left. Flat, rank 8, file 1 is at the top
  // left.
  "top-view": {
    id: "top-view", prefix: "top", cols: FILE_MAX, rows: RANK_MAX, rowsAreLevels: false,
    title: "Top View", planeName: "Level", planeField: "level", planeLabel: "LEVEL", planeMax: LEVEL_MAX,
    plane: (state) => state.level ?? LEVEL_MAX,
    cellAt: (col, row, level) => ({ rank: row, level, file: col }),
    // Levels 5..1 stacked top to bottom, each a slab one level thick
    // (depth down), showing its rank-1 (lower right) and file-1 (lower
    // left) side faces, like the cube.
    slant: { col: TOWARD_FILE_5, row: opposite(TOWARD_RANK_1) },
    explode: {
      axis: { x: 0, y: 1 },
      depth: { x: 0, y: 1 },
      face: "top",
      faces: [{ edge: "bottom", cubeFace: "front" }, { edge: "left", cubeFace: "left" }],
      flatCorner: "bottom-right",
    },
  },
};

// The screen step for one column and one row of an upright grid (the flat
// slice's), and of a view's slabs (see the note above SLICE_VIEWS).
const FLAT_STEPS = { col: { x: PITCH, y: 0 }, row: { x: 0, y: -PITCH } };
const slabSteps = ({ slant, isoColStep }) => {
  const scaled = (v) => ({ x: v.x * PITCH, y: v.y * PITCH });
  return slant ? { col: scaled(slant.col), row: scaled(slant.row) } : { ...FLAT_STEPS, col: scaled(isoColStep) };
};

// The polygon points attribute for a list of points.
const pointsAttr = (pts) => pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");

// How far a diag square's corners sit from its center, relative to its
// checker's (the same inset as in the cube).
const DIAG_INSET = 1 - 2 * DIAG_SQUARE_MARGIN / PITCH;

// The convex hull of a list of points (Andrew's monotone chain).
const convexHull = (pts) => {
  const sorted = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const chain = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...chain(sorted), ...chain(sorted.reverse())];
};

// The distance between two convex polygons (0 when they overlap): no
// separating axis among their edge normals means they overlap; otherwise
// the nearest pair is a vertex of one and an edge of the other.
const polygonDistance = (a, b) => {
  const edges = (poly) => poly.map((p, i) => [p, poly[(i + 1) % poly.length]]);
  const separated = [...edges(a), ...edges(b)].some(([p, q]) => {
    const n = { x: q.y - p.y, y: p.x - q.x };
    const proj = (poly) => poly.map((r) => r.x * n.x + r.y * n.y);
    const pa = proj(a), pb = proj(b);
    return Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa);
  });
  if (!separated) return 0;
  const pointToSegment = (r, [p, q]) => {
    const dx = q.x - p.x, dy = q.y - p.y;
    const t = Math.max(0, Math.min(1, ((r.x - p.x) * dx + (r.y - p.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(r.x - p.x - t * dx, r.y - p.y - t * dy);
  };
  const one = (pts, poly) => Math.min(...pts.flatMap((r) => edges(poly).map((e) => pointToSegment(r, e))));
  return Math.min(one(a, b), one(b, a));
};

// Fills `group` with a halo `width` wide around the convex outline `hull`:
// white at the outline, fading to the background color at `width` out. Each
// edge gets a quad with a linear gradient across it, each corner a circular
// wedge with a radial gradient centered on it. The quads run a little past
// their ends so no seam shows between them and the wedges. Gradient ids
// start with `idPrefix`.
const drawHalo = (group, hull, width, idPrefix) => {
  const defs = svgEl("defs", {});
  group.appendChild(defs);
  let gradients = 0;
  const gradient = (tag, attrs) => {
    const id = `${idPrefix}-g${gradients++}`;
    const g = svgEl(tag, { id, gradientUnits: "userSpaceOnUse", ...attrs });
    g.appendChild(svgEl("stop", { offset: 0, "stop-color": "#ffffff" }));
    g.appendChild(svgEl("stop", { offset: 1, "stop-color": BACKGROUND_COLOR }));
    defs.appendChild(g);
    return `url(#${id})`;
  };
  const c = {
    x: hull.reduce((t, q) => t + q.x, 0) / hull.length,
    y: hull.reduce((t, q) => t + q.y, 0) / hull.length,
  };
  const at = (q, v, k) => ({ x: q.x + v.x * k, y: q.y + v.y * k });
  // Each edge's unit direction and outward unit normal.
  const edges = hull.map((a, i) => {
    const b = hull[(i + 1) % hull.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const t = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    let n = { x: t.y, y: -t.x };
    if (n.x * ((a.x + b.x) / 2 - c.x) + n.y * ((a.y + b.y) / 2 - c.y) < 0) n = { x: -n.x, y: -n.y };
    return { a, b, t, n };
  });
  edges.forEach(({ a, b, t, n }) => {
    const a0 = at(a, t, -0.5), b0 = at(b, t, 0.5);
    const far = at(a, n, width);
    group.appendChild(svgEl("polygon", {
      points: pointsAttr([a0, b0, at(b0, n, width), at(a0, n, width)]),
      fill: gradient("linearGradient", { x1: a.x, y1: a.y, x2: far.x, y2: far.y }),
    }));
  });
  edges.forEach(({ a: v, n: n2 }, i) => {
    const n1 = edges[(i + edges.length - 1) % edges.length].n;
    const p1 = at(v, n1, width), p2 = at(v, n2, width);
    const sweep = n1.x * n2.y - n1.y * n2.x > 0 ? 1 : 0;
    group.appendChild(svgEl("path", {
      d: `M ${v.x.toFixed(2)} ${v.y.toFixed(2)} L ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} `
        + `A ${width.toFixed(2)} ${width.toFixed(2)} 0 0 ${sweep} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} Z`,
      fill: gradient("radialGradient", { cx: v.x, cy: v.y, r: width }),
    }));
  });
};

// Calls fn(col, row) once for every square in a slice view's grid.
const forEachSliceSquare = (config, fn) => {
  for (let row = 1; row <= config.rows; row++) {
    for (let col = 1; col <= config.cols; col++) {
      fn(col, row);
    }
  }
};

// Slice geometry, shared by the views' layouts and buildSliceViews'
// measuring. A placed slice is { plane, center, scale } plus `slab` or
// `flat`. gridPointOf is the screen point at grid position (col, row) of a
// slice: square (col, row) is centered on whole numbers, its corners on the
// halves.
const gridPointOf = (config, slice, col, row) => {
  const st = slice.flat ? FLAT_STEPS : slabSteps(config);
  const c = (col - (config.cols + 1) / 2) * slice.scale, r = (row - (config.rows + 1) / 2) * slice.scale;
  return {
    x: slice.center.x + c * st.col.x + r * st.row.x,
    y: slice.center.y + c * st.col.y + r * st.row.y,
  };
};
const outerCornersOf = (config, slice) => {
  const left = 0.5, right = config.cols + 0.5, bottom = 0.5, top = config.rows + 0.5;
  return [
    gridPointOf(config, slice, left, bottom), gridPointOf(config, slice, right, bottom),
    gridPointOf(config, slice, right, top), gridPointOf(config, slice, left, top),
  ];
};
// A slab slice (`slab: true`) is, with `explode.depth`, one cell thick: its
// screen depth vector (null when flat), and its outline's corners including
// the back ones.
const slabDepthOf = (config, slice) => {
  const depth = slice.slab && config.explode.depth;
  return depth ? { x: depth.x * PITCH * slice.scale, y: depth.y * PITCH * slice.scale } : null;
};
const slabCornersOf = (config, slice) => {
  const pts = outerCornersOf(config, slice);
  const d = slabDepthOf(config, slice);
  if (!d) return pts;
  return [...pts, ...pts.map((q) => ({ x: q.x + d.x, y: q.y + d.y }))];
};
const extent = (pts) => ({
  minX: Math.min(...pts.map((q) => q.x)), maxX: Math.max(...pts.map((q) => q.x)),
  minY: Math.min(...pts.map((q) => q.y)), maxY: Math.max(...pts.map((q) => q.y)),
});
const rowExtent = (config, row) => extent(row.flatMap((sl) => slabCornersOf(config, sl)));

// At slab scale s, the distance along the axis between neighboring open
// slabs' centers: the least that keeps their bounding boxes (slab depth
// included) EXPLODE_GAP apart in x or y, or with `explode.outlineGap` (Side)
// their outlines that far apart (found by bisection).
const stepAt = (config, s) => {
  const { axis, outlineGap } = config.explode;
  const slabAt = (scale) => ({ center: { x: 0, y: 0 }, scale, slab: true });
  if (outlineGap) {
    const hull = convexHull(slabCornersOf(config, slabAt(s)));
    const b = extent(hull);
    let lo = 0, hi = Math.hypot(b.maxX - b.minX, b.maxY - b.minY) + outlineGap;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const next = hull.map((q) => ({ x: q.x + mid * axis.x, y: q.y + mid * axis.y }));
      if (polygonDistance(hull, next) >= outlineGap) hi = mid; else lo = mid;
    }
    return hi;
  }
  const unit = extent(slabCornersOf(config, slabAt(1)));
  const unitW = unit.maxX - unit.minX, unitH = unit.maxY - unit.minY;
  return Math.min(
    Math.abs(axis.x) > 1e-9 ? (unitW * s + EXPLODE_GAP) / Math.abs(axis.x) : Infinity,
    Math.abs(axis.y) > 1e-9 ? (unitH * s + EXPLODE_GAP) / Math.abs(axis.y) : Infinity);
};
// How far apart neighboring slabs' centers are along the axis closed.
const touchingAt = (config, s) => {
  const { axis, depth } = config.explode;
  return depth ? Math.abs(axis.x * depth.x + axis.y * depth.y) * PITCH * s : 0;
};
// The open row at slab scale s: planes planeMax..1 along the axis, stepAt(s)
// apart, placed so the closed cube's center (the mean of every slab's
// corners, front and back; it stays put as the row explodes, see
// applyExplode) is at `center`. Every view uses the same scale and center,
// so they all close into the same cube.
const openRowAt = (config, s, center) => {
  const { axis } = config.explode;
  const step = stepAt(config, s);
  const row = Array.from({ length: config.planeMax }, (_, i) => ({
    plane: config.planeMax - i, center: { x: i * step * axis.x, y: i * step * axis.y }, scale: s, slab: true,
  }));
  const pts = row.flatMap((sl) => slabCornersOf(config, sl));
  const dx = center.x - pts.reduce((t, q) => t + q.x, 0) / pts.length;
  const dy = center.y - pts.reduce((t, q) => t + q.y, 0) / pts.length;
  return row.map((sl) => ({ ...sl, center: { x: sl.center.x + dx, y: sl.center.y + dy } }));
};
// `row` (open, `step` apart) at explode fraction f (see applyExplode).
const rowDuring = (config, row, step, f) => row.map((sl, i) => {
  const k = (f - 1) * (step - touchingAt(config, sl.scale)) * (i - (row.length - 1) / 2);
  return { ...sl, center: { x: sl.center.x + k * config.explode.axis.x, y: sl.center.y + k * config.explode.axis.y } };
});

// The flat slice's size at scale 1, and whether it fits in `bbox`'s
// `explode.flatCorner` at `scale` clear of `row`'s slabs (see flatSlice).
const flatUnit = (config) => {
  const unit = extent(outerCornersOf(config, { flat: true, center: { x: 0, y: 0 }, scale: 1 }));
  return { unitW: unit.maxX - unit.minX, unitH: unit.maxY - unit.minY };
};
const flatFits = (config, bbox, row, scale) => {
  const { unitW, unitH } = flatUnit(config);
  const w = unitW * scale, h = unitH * scale;
  // The least gaps beside and above it (`explode.flatGap`: wider, side).
  const { flatGap = 0 } = config.explode;
  const gap = Math.max(flatGap, EXPLODE_GAP);
  const clearX = config.explode.flatCorner === "bottom-right"
    ? (b) => b.maxX + gap <= bbox.maxX - w
    : (b) => b.minX >= bbox.minX + w + gap;
  return row.map((sl) => extent(slabCornersOf(config, sl)))
    .every((b) => clearX(b) || b.maxY + gap <= bbox.maxY - h);
};

// The largest slab scale, up to 1, at which the view's open row, centered
// on `center` (see openRowAt), fits inside the box `boxAt(s)` gives at
// scale s; undocked, it must also leave room for the flat slice at
// FLAT_SCALE, clear of the slabs all the way from closed to open.
const fitScale = (config, bbox, center, boxAt, docked) => {
  const phases = Array.from({ length: FLAT_CLEAR_STEPS + 1 }, (_, i) => i / FLAT_CLEAR_STEPS);
  const fits = (s) => {
    const row = openRowAt(config, s, center);
    const b = rowExtent(config, row), box = boxAt(s), eps = 1e-6;
    if (b.minX < box.minX - eps || b.maxX > box.maxX + eps || b.minY < box.minY - eps || b.maxY > box.maxY + eps) return false;
    if (docked) return true;
    const step = stepAt(config, s);
    return phases.every((f) => flatFits(config, bbox, rowDuring(config, row, step, f), FLAT_SCALE));
  };
  let lo = 0, hi = 1;
  if (fits(hi)) return hi;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  return lo;
};

// Builds one slice view, centered on the view area's bbox (pass it before the
// widgets are merged in), which it fits inside, so it doesn't extend the
// bbox. layout places the slices; refresh colors the squares, draws the
// pieces, highlights the focus level and puts the slabs where the view mode
// wants them, animating them in active. Returns a ViewController (see
// viewController.ts).
//
// With `dock` ({ minX, maxX, minY, maxY, scale }), the view's title and
// subtitle, plane picker and flat slice aren't placed around the slabs but
// in a group of their own (`#<prefix>-dock`) at the bottom of that rect:
// title and subtitle on top, then the picker with the flat slice right of
// it, all laid out at natural size, then scaled by dock.scale, bottom-aligned
// to dock.maxY and centered on the rect. The slabs then get the whole bbox.
// Without it they're placed around the slabs (the code is kept for that).
// `cube` ({ scale, center }) is the slab scale and the closed cube's center,
// shared by every view (see buildSliceViews).
const buildSliceView = (config, bbox, state, dock, cube) => {
  const center = { x: (bbox.minX + bbox.maxX) / 2, y: (bbox.minY + bbox.maxY) / 2 };
  const el = svgEl("g", { id: config.id, display: "none" });
  // The selected plane, and the one the slices are laid out for, as of the
  // last refresh.
  let plane = config.plane(state);
  let laidOutFor = null;

  // The slice geometry (see gridPointOf and the rest), for this view.
  const gridPoint = (slice, col, row) => gridPointOf(config, slice, col, row);
  const squareCorners = (slice, col, row, k = 1) => [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    .map(([dc, dr]) => gridPoint(slice, col + dc * k / 2, row + dr * k / 2));
  const left = 0.5, right = config.cols + 0.5, bottom = 0.5, top = config.rows + 0.5;
  const outerCorners = (slice) => outerCornersOf(config, slice);
  const slabDepth = (slice) => slabDepthOf(config, slice);
  const slabCorners = (slice) => slabCornersOf(config, slice);

  // The halos, behind everything else. Then one group per placed slice, back
  // to front (see layout), each holding its own edge faces, checkers, diag
  // squares, frame and pieces, so a slice in front covers all of the slices
  // behind it. Only the checkers and edge faces take clicks; the rest pass
  // clicks through.
  const haloGroup = svgEl("g", { id: `${config.prefix}-halo`, "pointer-events": "none" });
  const slicesGroup = svgEl("g", { id: `${config.prefix}-slices` });
  el.appendChild(haloGroup);
  el.appendChild(slicesGroup);
  let squares = [];
  let frameLines = [];
  let edgeSquares = [];
  let diagGroups = [];
  let pieceGroups = [];
  // The slab groups, in order, and the selected slab's halo
  // group with its slab's index, moved by applyExplode; and `spread` (see
  // placedSlices).
  let slabGroups = [];
  let haloSlabGroup = null;
  let spread = 0;
  // Docked, the flat slice's group and its halo's (see layout).
  let dockedSliceEls = [];

  // The title, with the plane shown under it; placed by layout.
  const subtitleText = () => `${config.planeName} ${plane}`;
  let titleEl = svgEl("text", {});
  let subtitleEl = svgEl("text", {});
  // The dock's group (see above), after the slices so it paints over them.
  const dockGroup = dock ? svgEl("g", { id: `${config.prefix}-dock` }) : null;
  if (dock) el.appendChild(dockGroup);
  (dockGroup ?? el).appendChild(titleEl);
  (dockGroup ?? el).appendChild(subtitleEl);

  // The plane picker; layout moves it into place beside the open row.
  const planePicker = buildPlanePicker(center.x + config.cols * PITCH / 2 + PITCH * 0.3, center.y, {
    id: `${config.prefix}-plane-picker`,
    field: config.planeField, label: config.planeLabel, max: config.planeMax,
    initial: plane,
  });
  (dockGroup ?? el).appendChild(planePicker.el);
  // The dock's natural-size layout, in its own coordinates: x = 0 is its
  // center line, y = 0 the top of the title and dockH its bottom. The
  // picker sits under the title block and the flat slice right of it, the
  // pair centered and bottom-aligned; dockFlatCenter is the flat slice's
  // center (see flatSlice).
  let dockFlatCenter = null;
  if (dock) {
    const pickerW = planePicker.maxX - planePicker.minX;
    const pickerH = planePickerSize(config.planeMax).height;
    const flatW = config.cols * PITCH * FLAT_SCALE, flatH = config.rows * PITCH * FLAT_SCALE;
    const dockH = DOCK_TITLE_BLOCK + DOCK_GAP + pickerH;
    const pairLeft = -(pickerW + DOCK_GAP + flatW) / 2;
    planePicker.el.setAttribute("transform", `translate(${(pairLeft - planePicker.minX).toFixed(2)}, `
      + `${(DOCK_TITLE_BLOCK + DOCK_GAP - planePicker.minY).toFixed(2)})`);
    dockFlatCenter = { x: pairLeft + pickerW + DOCK_GAP + flatW / 2, y: dockH - flatH / 2 };
    const tx = (dock.minX + dock.maxX) / 2, ty = dock.maxY - dockH * dock.scale;
    dockGroup.setAttribute("transform", `translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) scale(${dock.scale.toFixed(4)})`);
  }
  // The slices to draw with plane `selected` selected, as
  // { slices, frame, spread }: the open row at the shared `cube` scale,
  // centered on its center (see openRowAt), then the selected plane flat
  // (see flatSlice). `frame` is the open row's extent, which the title and
  // plane picker are placed around; `spread` is how much farther apart
  // neighboring slabs' centers are, along the axis, open than closed (see
  // applyExplode).
  const placedSlices = (selected) => {
    const { scale } = cube;
    const row = openRowAt(config, scale, cube.center);
    const frame = rowExtent(config, row);
    return { slices: [...row, flatSlice(row, selected)], frame, spread: stepAt(config, scale) - touchingAt(config, scale) };
  };

  // The selected plane, flat, in the bbox's lower left corner (or, with
  // `explode.flatCorner` "bottom-right", its lower right, against
  // the bbox's right and bottom edges): sized from the largest scale, up to 1,
  // that keeps it at least EXPLODE_GAP below every slab of `row` it shares
  // any x with, or beside it (left of it; bottom-right: right of it)
  // (`explode.flatGap`: at least that far; found by bisection, against the
  // slabs' bounding boxes).
  const flatAtRight = config.explode.flatCorner === "bottom-right";
  const flatSlice = (row, selected) => {
    // Docked: at FLAT_SCALE, in its spot in the dock (dock coordinates).
    if (dock) return { plane: selected, flat: true, center: dockFlatCenter, scale: FLAT_SCALE };
    const { unitW, unitH } = flatUnit(config);
    const fits = (scale) => flatFits(config, bbox, row, scale);
    let lo = 0, hi = 1;
    if (fits(hi)) lo = hi;
    else for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    // Drawn at FLAT_SCALE (or smaller, if only less fits): left-aligned
    // with the bbox's left edge (bottom-right: the right edge),
    // vertically centered where the largest one that fits would be
    // (bottom-right: on the bottom edge, as far from the row as it goes).
    const scale = Math.min(lo, FLAT_SCALE);
    const w = unitW * scale, h = unitH * (flatAtRight ? scale : lo);
    const cx = flatAtRight ? bbox.maxX - w / 2 : bbox.minX + w / 2;
    return { plane: selected, flat: true, center: { x: cx, y: bbox.maxY - h / 2 }, scale };
  };

  // Rebuilds the slices' groups, open, with plane `selected` selected, and
  // places the title above them and the plane picker right of them.
  const layout = (selected) => {
    laidOutFor = selected;
    const { slices, frame, spread: rowSpread } = placedSlices(selected);
    spread = rowSpread;
    slabGroups = [];
    haloSlabGroup = null;
    slicesGroup.replaceChildren();
    haloGroup.replaceChildren();
    // Docked, the flat slice and its halo are in the dock group instead.
    for (const g of dockedSliceEls) g.remove();
    dockedSliceEls = [];
    // The selected slab's halo (faded and moved with its slab, see
    // applyExplode), and one around the flat slice, each as wide as
    // HALO_CELLS of its slice's cells and in its own group.
    const haloSlice = slices.find((sl) => sl.slab && sl.plane === selected);
    const flat = slices.find((sl) => sl.flat);
    for (const [sl, name] of [[haloSlice, "slab"], [flat, "flat"]]) {
      const g = svgEl("g", { id: `${config.prefix}-halo-${name}` });
      if (dock && name === "flat") {
        dockGroup.insertBefore(g, dockGroup.firstChild);
        dockedSliceEls.push(g);
      } else haloGroup.appendChild(g);
      if (name === "slab") haloSlabGroup = { g, index: slices.indexOf(sl) };
      drawHalo(g, convexHull(slabCorners(sl)), HALO_CELLS * PITCH * sl.scale, `${config.prefix}-halo-${name}`);
    }
    squares = [];
    frameLines = [];
    edgeSquares = [];
    diagGroups = [];
    pieceGroups = [];
    for (const slice of slices) {
      const sliceGroup = svgEl("g", slice.flat
        ? { class: "slice", "data-flat": "", "pointer-events": "none" }
        : { class: "slice", "data-plane": slice.plane });
      if (dock && slice.flat) {
        dockGroup.appendChild(sliceGroup);
        dockedSliceEls.push(sliceGroup);
      } else slicesGroup.appendChild(sliceGroup);
      if (slice.slab) slabGroups.push(sliceGroup);
      const edgeGroup = svgEl("g", { class: "edges" });
      const checkerGroup = svgEl("g", { class: "checkers" });
      const diagGroup = svgEl("g", { class: "diag-squares", "pointer-events": "none" });
      const frameGroup = svgEl("g", { class: "frame", "pointer-events": "none" });
      const piecesGroup = svgEl("g", { class: "pieces", "pointer-events": "none" });
      for (const g of [edgeGroup, checkerGroup, diagGroup, frameGroup, piecesGroup]) sliceGroup.appendChild(g);
      // A slab's face is shaded as the cube face it is (the flat slice isn't).
      const faceBrightness = CUBE_FACE_BRIGHTNESS[config.explode.face];
      if (slice.slab && faceBrightness < 1) {
        for (const g of [checkerGroup, diagGroup]) g.setAttribute("style", `filter: brightness(${faceBrightness})`);
      }
      diagGroups.push(diagGroup);
      pieceGroups.push(piecesGroup);
      const line = (a, b, attrs) => frameGroup.appendChild(svgEl("line", {
        x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...attrs,
      }));
      // Clicking a square (or the side face of an edge cell) selects its
      // cell: one display-change per field. In a slab other than the selected one it selects only that
      // slab's plane instead. Fired from the view's root, which stays in the
      // scene while a plane change rebuilds the slices.
      const selectOnClick = (target, col, row) => target.addEventListener("click", () => {
        if (slice.plane !== plane) {
          emitDisplayChange(el, config.planeField, slice.plane);
          return;
        }
        const { level, rank, file } = config.cellAt(col, row, slice.plane);
        emitDisplayChange(el, "level", level);
        emitDisplayChange(el, "rank", rank);
        emitDisplayChange(el, "file", file);
      });
      // A slab's side faces (`explode.faces`, one group each, shaded by its
      // cube face's brightness): each edge cell's segment of that grid edge swept by
      // the slab depth.
      const d = slabDepth(slice);
      if (d) {
        const sweep = (a, b, group, col, row) => {
          const edgeEl = svgEl("polygon", {
            points: pointsAttr([a, b, { x: b.x + d.x, y: b.y + d.y }, { x: a.x + d.x, y: a.y + d.y }]),
            stroke: PERIMETER_COLOR, "stroke-width": Math.max(0.5, slice.scale),
            style: "cursor: pointer",
          });
          selectOnClick(edgeEl, col, row);
          group.appendChild(edgeEl);
          edgeSquares.push({ slice, col, row, edgeEl });
        };
        for (const { edge, cubeFace } of config.explode.faces ?? []) {
          const group = svgEl("g", { style: `filter: brightness(${CUBE_FACE_BRIGHTNESS[cubeFace]})` });
          edgeGroup.appendChild(group);
          if (edge === "top" || edge === "bottom") {
            const [y, row] = edge === "top" ? [top, config.rows] : [bottom, 1];
            for (let col = 1; col <= config.cols; col++) {
              sweep(gridPoint(slice, col - 0.5, y), gridPoint(slice, col + 0.5, y), group, col, row);
            }
          } else {
            const [x, col] = edge === "left" ? [left, 1] : [right, config.cols];
            for (let row = 1; row <= config.rows; row++) {
              sweep(gridPoint(slice, x, row - 0.5), gridPoint(slice, x, row + 0.5), group, col, row);
            }
          }
        }
      }
      forEachSliceSquare(config, (col, row) => {
        const checkerEl = svgEl("polygon", {
          points: pointsAttr(squareCorners(slice, col, row)),
          ...(slice.flat ? {} : { style: "cursor: pointer" }),
        });
        if (!slice.flat) selectOnClick(checkerEl, col, row);
        checkerGroup.appendChild(checkerEl);
        const diagEl = svgEl("polygon", {
          points: pointsAttr(squareCorners(slice, col, row, DIAG_INSET)),
          fill: "none",
          "stroke-width": Math.max(1, DIAG_SQUARE_STROKE_WIDTH * slice.scale),
        });
        diagGroup.appendChild(diagEl);
        squares.push({ slice, col, row, checkerEl, diagEl, piecesGroup });
      });

      // The frame. With rows as levels: the two side edges, then one line
      // per level boundary (i = 0 is the bottom edge, LEVEL_MAX the top),
      // drawn after the side edges so the highlighted ones paint over them;
      // refresh restrokes those to highlight the focus level. Seen from
      // above, the plane shown is always the focus level: one outline,
      // always highlighted.
      const strokeWidth = Math.max(1, 3 * slice.scale);
      if (config.rowsAreLevels) {
        for (const col of [left, right]) {
          line(gridPoint(slice, col, bottom), gridPoint(slice, col, top),
            { stroke: PERIMETER_COLOR, "stroke-width": strokeWidth });
        }
        for (let boundaryIndex = 0; boundaryIndex <= LEVEL_MAX; boundaryIndex++) {
          const lineEl = line(gridPoint(slice, left, boundaryIndex + 0.5), gridPoint(slice, right, boundaryIndex + 0.5),
            { "stroke-width": strokeWidth, "stroke-linecap": "square" });
          frameLines.push({ el: lineEl, boundaryIndex });
        }
      } else {
        frameGroup.appendChild(svgEl("polygon", {
          points: pointsAttr(outerCorners(slice)),
          fill: "none",
          stroke: PERIMETER_HIGHLIGHT,
          "stroke-width": strokeWidth,
        }));
      }
    }

    // The slabs were drawn planeMax..1. When each next one lies behind
    // along the depth (top: below), draw them in reverse, so the
    // closed cube shows only the top slab's face; the flat slice stays last.
    const { axis, depth } = config.explode;
    if (depth && axis.x * depth.x + axis.y * depth.y > 0) {
      for (const g of slabGroups) slicesGroup.insertBefore(g, slicesGroup.firstChild);
    }

    // The title above the frame, centered on it (the open row: it stays put
    // as the slabs move). Docked: at the top of the dock.
    const titleX = dock ? 0 : (frame.minX + frame.maxX) / 2;
    const titleBottom = dock ? DOCK_TITLE_BLOCK : frame.minY;
    const newTitle = buildViewTitle(config.title, titleX, titleBottom - VIEW_SUBTITLE_LINE, `${config.prefix}-title`);
    const newSubtitle = buildViewSubtitle(subtitleText(), titleX, titleBottom, `${config.prefix}-subtitle`);
    titleEl.replaceWith(newTitle);
    subtitleEl.replaceWith(newSubtitle);
    titleEl = newTitle;
    subtitleEl = newSubtitle;
    if (dock) return;

    // The picker goes a gap right of the frame (the open row) and is
    // centered on its height, its top kept inside the bbox; with
    // `explode.pickerAtTop`, its up arrow's tip is level with the frame's
    // top instead (side: the top of file 5's slab, the nearest one).
    const rowMidY = (frame.minY + frame.maxY) / 2;
    const pickerDx = frame.maxX + PICKER_GAP - planePicker.minX;
    const pickerDy = config.explode.pickerAtTop ? frame.minY - planePicker.arrowTop
      : Math.max(rowMidY - (planePicker.minY + planePicker.maxY) / 2, bbox.minY - planePicker.minY);
    planePicker.el.setAttribute("transform", `translate(${pickerDx.toFixed(2)}, ${pickerDy.toFixed(2)})`);
  };

  // Moves the slabs to explode fraction f (see explodeAt): slab i
  // (0 = plane planeMax) is translated along the axis so neighboring slabs'
  // centers are `spread` (along the axis) closer per unit of 1 - f, keeping the
  // row centered; the selected slab's halo moves with it at opacity `halo`.
  // f = 1 puts every slab back where layout drew it.
  const applyExplode = ({ phase, f, halo }) => {
    el.setAttribute("data-explode-phase", phase);
    el.setAttribute("data-explode-fraction", f.toFixed(3));
    const { axis } = config.explode;
    const n = slabGroups.length;
    const offset = (i) => {
      const k = (f - 1) * spread * (i - (n - 1) / 2);
      return `translate(${(k * axis.x).toFixed(2)}, ${(k * axis.y).toFixed(2)})`;
    };
    slabGroups.forEach((g, i) => {
      if (f === 1) g.removeAttribute("transform");
      else g.setAttribute("transform", offset(i));
    });
    if (f === 1) haloSlabGroup.g.removeAttribute("transform");
    else haloSlabGroup.g.setAttribute("transform", offset(haloSlabGroup.index));
    haloSlabGroup.g.setAttribute("opacity", halo.toFixed(3));
  };

  // The active animation: while the view is shown in active, a
  // requestAnimationFrame loop moves the slabs to explodeAt(time since it
  // started), starting from closed each time. Otherwise it is stopped, and
  // the slabs rest where the view mode puts them (a hidden view in active
  // waits closed).
  let startedAt = null;
  let rafId = null;
  const animating = (s) => s.view === config.view && s.viewMode === "active";
  const elapsed = () => explodeAt(performance.now() - startedAt);
  const syncAnimation = (s) => {
    if (!animating(s)) {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      startedAt = null;
      return;
    }
    if (rafId !== null) return;
    startedAt = performance.now();
    const step = () => {
      applyExplode(elapsed());
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
  };

  // Starts or stops the active animation, relays the slices out when the
  // selected plane has changed (keeping the animation's place), then recolors
  // every square, redraws the pieces and highlights the focus level's
  // boundary lines.
  const refresh = (state) => {
    syncAnimation(state);
    plane = config.plane(state);
    if (plane !== laidOutFor) layout(plane);
    applyExplode(startedAt === null ? RESTING[state.viewMode] ?? RESTING.closed : elapsed());
    subtitleEl.textContent = subtitleText();
    planePicker.setValue(plane);
    for (const { el: line, boundaryIndex } of frameLines) {
      line.setAttribute("stroke", perimeterStroke(boundaryIndex, state.level));
    }
    for (const g of diagGroups) g.setAttribute("display", state.show3dDiagonals ? "inline" : "none");
    for (const { slice, col, row, edgeEl } of edgeSquares) {
      const { rank, level, file } = config.cellAt(col, row, slice.plane);
      edgeEl.setAttribute("fill", checkerColor(level, isDarkCell(rank, level, file) ? "dark" : "light", state.level));
    }
    for (const g of pieceGroups) g.replaceChildren();
    // Back to front (top of the screen first), so nearer icons paint over.
    const ordered = [...squares].sort((a, b) => gridPoint(a.slice, a.col, a.row).y - gridPoint(b.slice, b.col, b.row).y);
    for (const { slice, col, row, checkerEl, diagEl, piecesGroup } of ordered) {
      const cell = config.cellAt(col, row, slice.plane);
      const { rank, level, file } = cell;
      const variant = isDarkCell(rank, level, file) ? "dark" : "light";
      checkerEl.setAttribute("fill", checkerColor(level, variant, state.level));
      diagEl.setAttribute("stroke", DIAG_COLORS[diagForCell(rank, level, file)]);
      const piece = pieceAt(cell);
      if (piece) {
        const icon = renderPieceIcon(piece.type, piece.color, gridPoint(slice, col, row), piecesGroup);
        if (slice.scale !== 1) {
          icon.setAttribute("transform", `${icon.getAttribute("transform")} scale(${slice.scale.toFixed(4)})`);
        }
      }
    }
  };
  refresh(state);

  return { el, refresh };
};

// Builds every slice view (see SLICE_VIEWS), centered on the view area's bbox,
// for the starting display state. Returns a ViewController per view name.
// Views not listed (front-black, side-black) aren't drawn; the scene shows
// its "not implemented" placeholder for them.
//
// With `dock` ({ minX, maxX, minY, maxY }: for now the bottom of the widget
// column), each view's title, plane picker and flat slice go there instead
// (see buildSliceView), all at one scale, the largest up to 1 at which the
// tallest and the widest view's fit, so they match from view to view.
//
// Every view's slabs close into the same cube: one slab scale and one
// center for all of them. The center is the bbox's; the scale is the
// largest at which every view's open row, centered there, fits: docked,
// within the bbox's width and the viewBox's height (`outerY`, inset by the
// selected slab's halo); undocked, from the bbox's left edge to a gap left
// of the plane picker and from the top of an upright 8-rank grid centered
// on the bbox (so the titles have room) to the bbox's bottom, leaving room
// for the flat slice.
export const buildSliceViews = (bbox, state, dock, outerY) => {
  let scaledDock;
  if (dock) {
    const configs = Object.values(SLICE_VIEWS);
    const picker = planePickerSize(Math.max(...configs.map((c) => c.planeMax)));
    const flatW = Math.max(...configs.map((c) => c.cols)) * PITCH * FLAT_SCALE;
    const naturalH = DOCK_TITLE_BLOCK + DOCK_GAP + picker.height;
    const naturalW = Math.max(DOCK_TITLE_WIDTH, picker.width + DOCK_GAP + flatW);
    const scale = Math.min(1, (dock.maxY - dock.minY) / naturalH, (dock.maxX - dock.minX) / naturalW);
    scaledDock = { ...dock, scale };
  }
  const center = { x: (bbox.minX + bbox.maxX) / 2, y: (bbox.minY + bbox.maxY) / 2 };
  const haloW = (s) => HALO_CELLS * PITCH * s;
  const boxFor = (config) => (s) => dock
    ? { minX: bbox.minX, maxX: bbox.maxX,
        minY: (outerY?.minY ?? bbox.minY) + haloW(s), maxY: (outerY?.maxY ?? bbox.maxY) - haloW(s) }
    : { minX: bbox.minX, maxX: bbox.maxX - planePickerSize(config.planeMax).width - PICKER_GAP,
        minY: center.y - RANK_MAX * PITCH / 2, maxY: bbox.maxY };
  const scale = Math.min(...Object.values(SLICE_VIEWS).map(
    (config) => fitScale(config, bbox, center, boxFor(config), !!dock)));
  const cube = { scale, center };
  return Object.fromEntries(Object.entries(SLICE_VIEWS).map(
    ([view, config]) => [view, buildSliceView({ ...config, view }, bbox, state, scaledDock, cube)],
  ));
};
