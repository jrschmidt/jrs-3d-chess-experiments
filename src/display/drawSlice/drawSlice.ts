// @ts-nocheck
import { pieceAt, LEVEL_MAX, RANK_MAX, FILE_MAX } from '../../gameState/gameState.ts';
import { PITCH, TILT_DEGREES, BACKGROUND_COLOR } from '../render/constants.ts';
import { svgEl } from '../render/svg.ts';
import { renderPieceIcon } from '../render/pieceIcons.ts';
import {
  PERIMETER_COLOR, PERIMETER_HIGHLIGHT, checkerColor, perimeterStroke,
  isDarkCell, DIAG_COLORS, diagForCell, DIAG_SQUARE_MARGIN, DIAG_SQUARE_STROKE_WIDTH,
} from '../render/cellColors.ts';
import { buildPlanePicker } from '../widgets/planePicker.ts';
import {
  buildViewTitle, buildViewSubtitle, VIEW_SUBTITLE_LINE, emitDisplayChange,
} from '../widgets/widgetChrome.ts';

// Slice views: one slice of the cube seen straight on, as a flat cols x rows
// grid of PITCH-sized squares, column 1 at the left and row 1 at the bottom.
// They share one scale and viewBox, so piece icons are the same size on
// screen and no widget moves. Each shows the plane `plane(state)` picks from
// the display state (falling back to the plane its view starts on when that
// field is null), and maps a grid square (col, row) of that plane to its
// cell; `rowsAreLevels` says whether the rows are levels (front, side) or
// ranks (top), which decides how the frame shows the focus level. `title`
// is drawn above the grid, with "`planeName` {plane}" under it;
// `planeField` (with its caption and maximum) is the field the view's plane
// picker changes.
//
// In the Iso view modes (Iso and Iso-X), a view with an `isoColStep` draws
// its slabs' columns along that screen direction instead of straight right:
// the rows' lines tilt (front: TILT_DEGREES, up to the right; side:
// SIDE_TILT_DEGREES, down to the right), while the columns' lines stay
// vertical. Top's exploded slabs are slanted
// (see `slant` below).
//
// In Iso and Iso-X, a view with `explode` (front, top, side) draws
// every plane at once, each as its Iso slice, spread along `explode.axis`
// from plane planeMax to plane 1 (front: left to right, down 20
// degrees; top: top to bottom; side: from the upper right down to the
// lower left, as in the cube), not touching, all the same size,
// shrunk so the whole set fits from the top of an upright 8-rank grid
// centered on the bbox to the bottom,
// left of the plane picker (and right-aligned against it; side: at the
// bbox's left edge). The selected plane's slab is
// marked by a halo HALO_CELLS cells wide around its outline, fading from
// white at its edge to the background, drawn behind everything (so the
// neighboring slabs cover the parts that reach under them); the flat slice
// (below) gets a halo of the same width. Clicking a square in the
// selected slice selects its cell; in any other slice it selects only that
// slice's plane. The selected plane is also drawn flat (as in Basic) in the lower left corner (or with
// `explode.flatCorner` "bottom-right", side, the lower right, against
// the bbox's right and bottom edges), clear of the row, at FLAT_SCALE of its Basic size in
// every view (so all three big slices' cells are the same size), or
// smaller if only less fits; it shows pieces and selects cells like the
// selected slice.
// With `explode.depth`, each slice in the row is drawn as a slab one cell
// thick: its face is the plane's face, and its depth runs one cell along
// `depth` (front: back, as in the cube; top: down; side: toward file 5,
// up and to the right, as in the cube), showing the
// `explode.faces` grid edges' side faces, one shaded parallelogram per
// edge cell in that cell's checker color. The slabs don't touch.
// Iso shows that fully exploded row. With `explode.animate` (front,
// top, side), Iso-X animates it in a loop (see
// explodeAt): the slabs hold pushed together as one solid block, slide
// apart (easing in and out) to the fully exploded row, hold there, then
// slide back together, faster. The slabs stay centered on the fully
// exploded row, and the title, plane picker and flat slice stay put.
// Pushed together, neighboring slabs are one cell apart along the depth
// (top: each level's top face right under the level above's
// bottom). The
// row is laid out fully exploded once; each frame only moves each slab's
// group (and the selected slab's halo) by a translate. The selected
// slab's halo fades in at the end of the expansion and out during the
// contraction (the flat slice's halo always shows). Each slice is drawn in
// its own group, back to front, so the block hides what's inside it. The
// view's root carries the animation's phase and explode fraction as
// `data-iso-x-phase` and `data-iso-x-explode`.
// Otherwise Iso-X draws like Iso.
//
// A view with `slant` (Top View) draws its exploded slabs (Iso and Iso-X)
// as the cube's top face: columns (files) along `slant.col`, up and to the
// right, rows (ranks) along `slant.row`, up and to the left. In Basic it is
// upright like the other slice views (files right, ranks up).
const TILT_RAD = TILT_DEGREES * Math.PI / 180;
// The tilt of Side View's slabs' row lines (and so their bottom edges).
const SIDE_TILT_DEGREES = 45;
const SIDE_TILT_RAD = SIDE_TILT_DEGREES * Math.PI / 180;
const HALO_CELLS = 0.5;
const EXPLODE_GAP = PITCH * 0.15;
// The gap between the outlines of Side View's exploded slabs: about what
// Top View's bounding-box spacing leaves between its slabs' outlines.
const SIDE_OUTLINE_GAP = PITCH * 0.43;
// The least gap between Side View's slabs and its flat slice.
const SIDE_FLAT_GAP = PITCH * 0.6;
// How finely the Iso-X animation is sampled to keep its slabs clear of the
// flat slice.
const FLAT_CLEAR_STEPS = 40;
// The exploded views' flat slice scale (of Basic's): the same in every
// view, so their cells match; the largest that fits in all of them.
const FLAT_SCALE = 0.8;
// The Iso-X animation (Front View), in ms: hold the closed block, expand
// into the exploded row, hold it, contract back into the block; then
// again. The selected slab's halo fades in over the last ISO_X_HALO_FADE
// of the expansion, and out over the contraction.
export const ISO_X_HOLD_BLOCK = 800;
export const ISO_X_EXPAND = 1200;
export const ISO_X_HOLD_EXPANDED = 5000;
export const ISO_X_CONTRACT = 300;
export const ISO_X_HALO_FADE = 300;
const easeInOut = (u) => (1 - Math.cos(Math.PI * u)) / 2;
// The animation `ms` after it started: its phase, the explode fraction f
// (0: the slabs touching, one solid block; 1: fully exploded, as in Iso)
// and the selected slab's halo opacity.
const explodeAt = (ms) => {
  let t = ms % (ISO_X_HOLD_BLOCK + ISO_X_EXPAND + ISO_X_HOLD_EXPANDED + ISO_X_CONTRACT);
  if (t < ISO_X_HOLD_BLOCK) return { phase: "block", f: 0, halo: 0 };
  t -= ISO_X_HOLD_BLOCK;
  if (t < ISO_X_EXPAND) {
    const fade = Math.min(ISO_X_HALO_FADE, ISO_X_EXPAND);
    return { phase: "expand", f: easeInOut(t / ISO_X_EXPAND), halo: Math.max(0, (t - (ISO_X_EXPAND - fade)) / fade) };
  }
  t -= ISO_X_EXPAND;
  if (t < ISO_X_HOLD_EXPANDED) return { phase: "expanded", f: 1, halo: 1 };
  t -= ISO_X_HOLD_EXPANDED;
  const u = t / ISO_X_CONTRACT;
  return { phase: "contract", f: 1 - easeInOut(u), halo: 1 - u };
};
const SLICE_VIEWS = {
  // The focus rank, seen from in front of it (white's side).
  "front-white": {
    id: "front-view", prefix: "front", cols: FILE_MAX, rows: LEVEL_MAX, rowsAreLevels: true,
    title: "Front View", planeName: "Rank", planeField: "rank", planeLabel: "RANK", planeMax: RANK_MAX,
    plane: (state) => state.rank ?? 1,
    cellAt: (col, row, rank) => ({ rank, level: row, file: col }),
    // Up and to the right (tilted counterclockwise), like the cube's file axis.
    isoColStep: { x: Math.cos(TILT_RAD), y: -Math.sin(TILT_RAD) },
    // Ranks 8..1 down and to the right (tilted clockwise), like the cube's
    // rank axis reversed: rank 8 at the back, rank 1 at the front.
    // Each slab's depth runs up and to the left, toward rank 8, like the
    // cube's rank axis.
    explode: {
      axis: { x: Math.cos(TILT_RAD), y: Math.sin(TILT_RAD) },
      depth: { x: -Math.cos(TILT_RAD), y: -Math.sin(TILT_RAD) },
      faces: [{ edge: "top", brightness: 0.8 }, { edge: "left", brightness: 0.6 }],
      animate: true,
    },
  },
  // The focus file, seen from outside it (white's left): rank 8 at the left
  // and rank 1 at the right, as on the cube's visible file-1 face.
  "side-white": {
    id: "side-view", prefix: "side", cols: RANK_MAX, rows: LEVEL_MAX, rowsAreLevels: true,
    title: "Side View", planeName: "File", planeField: "file", planeLabel: "FILE", planeMax: FILE_MAX,
    plane: (state) => state.file ?? 1,
    cellAt: (col, row, file) => ({ rank: RANK_MAX + 1 - col, level: row, file }),
    // Down and to the right (tilted clockwise), toward rank 1, steeper than
    // the other Iso edges.
    isoColStep: { x: Math.cos(SIDE_TILT_RAD), y: Math.sin(SIDE_TILT_RAD) },
    // Files 5..1 from the upper right down to the lower left, as in the
    // cube: each slab's depth runs one file up and to the right (toward
    // file 5, the cube's file axis), so file 1 is in front and the slabs
    // pushed together are the cube's file layers. Each shows its level-5
    // top and rank-1 end (the cube's top and front faces). The slabs'
    // outlines are SIDE_OUTLINE_GAP apart, about as in Top. The row starts
    // at the left edge and runs into the lower left, so the flat slice goes
    // in the lower right. The plane picker is beside file 5's slab, tops
    // level, above the flat slice.
    explode: {
      axis: { x: -Math.cos(TILT_RAD), y: Math.sin(TILT_RAD) },
      depth: { x: Math.cos(TILT_RAD), y: -Math.sin(TILT_RAD) },
      faces: [{ edge: "top", brightness: 0.8 }, { edge: "right", brightness: 0.6 }],
      flatCorner: "bottom-right",
      outlineGap: SIDE_OUTLINE_GAP,
      flatGap: SIDE_FLAT_GAP,
      alignLeft: true,
      pickerAtTop: true,
      animate: true,
    },
  },
  // The focus level, seen from above: in Basic upright (files right, ranks
  // up, rank 8, file 1 at the top left); exploded, as the cube's top face
  // (see `slant` above): rank 1, file 1 at the bottom corner, files up to
  // the right, ranks up to the left.
  "top-view": {
    id: "top-view", prefix: "top", cols: FILE_MAX, rows: RANK_MAX, rowsAreLevels: false,
    title: "Top View", planeName: "Level", planeField: "level", planeLabel: "LEVEL", planeMax: LEVEL_MAX,
    plane: (state) => state.level ?? LEVEL_MAX,
    cellAt: (col, row, level) => ({ rank: row, level, file: col }),
    slant: {
      col: { x: Math.cos(TILT_RAD), y: -Math.sin(TILT_RAD) },
      row: { x: -Math.cos(TILT_RAD), y: -Math.sin(TILT_RAD) },
    },
    // Levels 5..1 stacked top to bottom, each a slab one level thick
    // (depth down), showing its rank-1 (lower right) and file-1 (lower
    // left) side faces, like the cube. The flat slice is upright, as in
    // Basic.
    explode: {
      axis: { x: 0, y: 1 },
      depth: { x: 0, y: 1 },
      faces: [{ edge: "bottom", brightness: 0.8 }, { edge: "left", brightness: 0.6 }],
      // In Iso-X the levels press together into one solid block (like the
      // cube's) and pull apart again, as Front's ranks do.
      animate: true,
    },
  },
};

// The screen step for one column and one row of a slice view's grid in
// view mode `viewMode` (see the Iso note above SLICE_VIEWS).
const gridSteps = (config, viewMode) => {
  if (config.slant && viewMode !== "basic") {
    const { col, row } = config.slant;
    return { col: { x: col.x * PITCH, y: col.y * PITCH }, row: { x: row.x * PITCH, y: row.y * PITCH } };
  }
  const step = viewMode !== "basic" && config.isoColStep;
  return {
    col: step ? { x: step.x * PITCH, y: step.y * PITCH } : { x: PITCH, y: 0 },
    row: { x: 0, y: -PITCH },
  };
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

// Builds one slice view, centered on the view area's bbox (pass it before the
// widgets are merged in), which it fits inside, so it doesn't extend the
// bbox. layout places the slices for the view mode (one, or exploded, all
// of them); refresh colors the squares, draws the pieces, highlights the
// focus level and, in Iso-X, runs the explode cycle. Returns a
// ViewController (see viewController.ts).
const buildSliceView = (config, bbox, state) => {
  const center = { x: (bbox.minX + bbox.maxX) / 2, y: (bbox.minY + bbox.maxY) / 2 };
  const el = svgEl("g", { id: config.id, display: "none" });
  // The plane on screen, and the layout key (see layoutKey) the slices are
  // laid out for, as of the last refresh.
  let plane = config.plane(state);
  let laidOutFor = null;

  // Exploded (Iso and Iso-X, with `explode`): every plane at once, laid
  // out fully exploded; with `explode.animate`, Iso-X animates it (see
  // applyExplode).
  const exploded = (mode) => (mode === "iso" || mode === "isoX") && Boolean(config.explode);
  // The slices move when the view mode changes, or, exploded, when the
  // selected plane (the haloed slab) does.
  const layoutKey = (mode, p) => exploded(mode) ? `${mode}|${p}` : mode;

  // The grid's unscaled steps for the current view mode (see layout), and
  // for a flat slice. A placed slice is { plane, center, scale, flat? };
  // its plane is null when it shows whatever plane is selected (the
  // single-slice layouts), and a flat one is drawn with Basic's steps in
  // any mode. gridPoint
  // is the screen point at grid position (col, row) of a slice: square
  // (col, row) is centered on whole numbers, its corners on the halves.
  let steps = gridSteps(config, state.viewMode);
  const flatSteps = gridSteps(config, "basic");
  const gridPoint = (slice, col, row) => {
    const st = slice.flat ? flatSteps : steps;
    const c = (col - (config.cols + 1) / 2) * slice.scale, r = (row - (config.rows + 1) / 2) * slice.scale;
    return {
      x: slice.center.x + c * st.col.x + r * st.row.x,
      y: slice.center.y + c * st.col.y + r * st.row.y,
    };
  };
  const squareCorners = (slice, col, row, k = 1) => [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    .map(([dc, dr]) => gridPoint(slice, col + dc * k / 2, row + dr * k / 2));
  const left = 0.5, right = config.cols + 0.5, bottom = 0.5, top = config.rows + 0.5;
  const outerCorners = (slice) => [
    gridPoint(slice, left, bottom), gridPoint(slice, right, bottom),
    gridPoint(slice, right, top), gridPoint(slice, left, top),
  ];
  const planeOf = (slice) => slice.plane ?? plane;
  // A slab slice (`slab: true`, the exploded row) is, with
  // `explode.depth`, one cell thick: its screen depth vector (null when
  // flat), and its outline's corners including the back ones.
  const slabDepth = (slice) => {
    const depth = slice.slab && config.explode.depth;
    return depth ? { x: depth.x * PITCH * slice.scale, y: depth.y * PITCH * slice.scale } : null;
  };
  const slabCorners = (slice) => {
    const pts = outerCorners(slice);
    const d = slabDepth(slice);
    if (!d) return pts;
    return [...pts, ...pts.map((q) => ({ x: q.x + d.x, y: q.y + d.y }))];
  };
  const extent = (pts) => ({
    minX: Math.min(...pts.map((q) => q.x)), maxX: Math.max(...pts.map((q) => q.x)),
    minY: Math.min(...pts.map((q) => q.y)), maxY: Math.max(...pts.map((q) => q.y)),
  });

  // The selected slab's halo (exploded only), behind everything else. Then
  // one group per placed slice, back to front (see layout), each holding
  // its own edge faces, checkers, diag squares, frame and pieces, so a
  // slice in front covers all of the slices behind it. Only the checkers
  // take clicks; the rest pass clicks through.
  const haloGroup = svgEl("g", { id: `${config.prefix}-halo`, "pointer-events": "none" });
  const slicesGroup = svgEl("g", { id: `${config.prefix}-slices` });
  el.appendChild(haloGroup);
  el.appendChild(slicesGroup);
  let squares = [];
  let frameLines = [];
  let edgeSquares = [];
  let diagGroups = [];
  let pieceGroups = [];
  // The exploded row's slab groups, in order, and the selected slab's halo
  // group with its slab's index, moved by applyExplode; and `spread` (see
  // placedSlices).
  let slabGroups = [];
  let haloSlabGroup = null;
  let spread = 0;

  // The title, with the plane shown under it; placed by layout.
  const subtitleText = () => `${config.planeName} ${plane}`;
  let titleEl = svgEl("text", {});
  let subtitleEl = svgEl("text", {});
  el.appendChild(titleEl);
  el.appendChild(subtitleEl);

  // The plane picker, a gap right of the grid as drawn in Basic mode (the
  // Iso grid is no wider), centered on it; layout moves it right of an
  // exploded row, centered on the row's height.
  const planePicker = buildPlanePicker(center.x + config.cols * PITCH / 2 + PITCH * 0.3, center.y, {
    id: `${config.prefix}-plane-picker`,
    field: config.planeField, label: config.planeLabel, max: config.planeMax,
    initial: plane,
  });
  el.appendChild(planePicker.el);
  const pickerGap = PITCH * 0.3;
  // An exploded row's top: the top of an
  // upright grid of RANK_MAX rows centered on the bbox, the same for every
  // exploded view, so their titles line up.
  const rowTop = center.y - RANK_MAX * PITCH / 2;
  // An exploded row's right end (and a bottom-right flat slice's): a gap
  // left of the plane picker, moved to the bbox's right edge.
  const availMaxX = bbox.maxX - (planePicker.maxX - planePicker.minX) - pickerGap;

  // The slices to draw for `mode` with plane `selected` selected, as
  // { slices, frame, spread }: `frame` is the extent the title and plane
  // picker are placed around. Exploded, the fully exploded row: planes
  // planeMax..1 along the axis, neighbors' bounding boxes (slab depth
  // included) EXPLODE_GAP apart in x or y (with `explode.outlineGap`,
  // their outlines that far apart), as large as fits in the box from
  // the bbox's left edge to a gap left of the plane picker (moved to the
  // bbox's right edge) and from `rowTop` (so the titles line up)
  // to the bbox's bottom while leaving room for the flat slice at
  // FLAT_SCALE (clear of the slabs throughout Iso-X's animation),
  // right-aligned in it (`explode.alignLeft`: left-aligned); then the selected plane flat
  // in the bbox's lower left corner (see flatSlice). `spread` is how much
  // farther apart neighboring slabs' centers are, along the axis, fully
  // exploded than touching (see applyExplode).
  const placedSlices = (mode, selected) => {
    if (exploded(mode)) return explodedSlices(selected);
    const one = { plane: null, center, scale: 1 };
    return { slices: [one], frame: extent(outerCorners(one)), spread: 0 };
  };

  // The exploded layout (see placedSlices).
  const explodedSlices = (selected) => {
    const { axis, depth } = config.explode;
    const planes = Array.from({ length: config.planeMax }, (_, i) => config.planeMax - i);
    const n = planes.length;
    const availMinX = bbox.minX;
    // One slab's extent at scale 1 (depth included), and at scale s the
    // distance along the axis between neighboring slab centers.
    const unit = extent(slabCorners({ plane: null, center: { x: 0, y: 0 }, scale: 1, slab: true }));
    const unitW = unit.maxX - unit.minX, unitH = unit.maxY - unit.minY;
    // Side's step (`explode.outlineGap`) is the least that keeps neighbors'
    // outlines that far apart, found by bisection; the others' keeps their
    // bounding boxes EXPLODE_GAP apart.
    const { outlineGap, alignLeft } = config.explode;
    const unitHull = convexHull(slabCorners({ plane: null, center: { x: 0, y: 0 }, scale: 1, slab: true }));
    const outlineStep = (s) => {
      const hull = unitHull.map((q) => ({ x: q.x * s, y: q.y * s }));
      let lo = 0, hi = Math.hypot(unitW, unitH) * s + outlineGap;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        const next = hull.map((q) => ({ x: q.x + mid * axis.x, y: q.y + mid * axis.y }));
        if (polygonDistance(hull, next) >= outlineGap) hi = mid; else lo = mid;
      }
      return hi;
    };
    const stepAt = (s) => outlineGap ? outlineStep(s) : Math.min(
      Math.abs(axis.x) > 1e-9 ? (unitW * s + EXPLODE_GAP) / Math.abs(axis.x) : Infinity,
      Math.abs(axis.y) > 1e-9 ? (unitH * s + EXPLODE_GAP) / Math.abs(axis.y) : Infinity);
    // The row at scale s: its slab centers on the axis through the origin,
    // then moved into place: top at rowTop, right end against the picker gap
    // (`explode.alignLeft`: left end at the bbox's left edge).
    const rowAt = (s, step) => {
      const full = planes.map((p, i) => (
        { plane: p, center: { x: i * step * axis.x, y: i * step * axis.y }, scale: s, slab: true }));
      const fullExt = extent(full.flatMap(slabCorners));
      const dx = alignLeft ? availMinX - fullExt.minX : availMaxX - fullExt.maxX;
      const dy = rowTop - fullExt.minY;
      return full.map((sl) => ({ ...sl, center: { x: sl.center.x + dx, y: sl.center.y + dy } }));
    };
    // How far apart neighboring slabs' centers are along the axis pushed
    // together, and `row` at explode fraction f (see applyExplode).
    const touchingAt = (s) => depth ? Math.abs(axis.x * depth.x + axis.y * depth.y) * PITCH * s : 0;
    const rowDuring = (row, step, f) => row.map((sl, i) => {
      const k = (f - 1) * (step - touchingAt(sl.scale)) * (i - (n - 1) / 2);
      return { ...sl, center: { x: sl.center.x + k * axis.x, y: sl.center.y + k * axis.y } };
    });
    // The flat slice at FLAT_SCALE is clear of the row, and if it's
    // animated, of its slabs all the way from pushed together to exploded.
    const phases = config.explode.animate
      ? Array.from({ length: FLAT_CLEAR_STEPS + 1 }, (_, i) => i / FLAT_CLEAR_STEPS) : [1];
    const leavesFlatRoom = (row, step) => phases.every((f) => flatFits(rowDuring(row, step, f), selected, FLAT_SCALE));
    // The row fits in the box, and leaves room for the flat slice.
    const fits = (s) => {
      const step = stepAt(s);
      return unitW * s + (n - 1) * step * Math.abs(axis.x) <= availMaxX - availMinX
        && unitH * s + (n - 1) * step * Math.abs(axis.y) <= bbox.maxY - rowTop
        && leavesFlatRoom(rowAt(s, step), step);
    };
    let lo = 0, hi = 1;
    if (fits(hi)) lo = hi;
    else for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    const scale = lo, step = stepAt(scale);
    const row = rowAt(scale, step);
    const frame = extent(row.flatMap(slabCorners));
    return { slices: [...row, flatSlice(row, selected)], frame, spread: step - touchingAt(scale) };
  };

  // The flat slice's size at scale 1, and whether it fits at `scale`
  // clear of `row`'s slabs (see flatSlice).
  const flatUnit = (selected) => {
    const unit = extent(outerCorners({ plane: selected, flat: true, center: { x: 0, y: 0 }, scale: 1 }));
    return { unitW: unit.maxX - unit.minX, unitH: unit.maxY - unit.minY };
  };
  const flatAtRight = config.explode?.flatCorner === "bottom-right";
  const flatFits = (row, selected, scale) => {
    const { unitW, unitH } = flatUnit(selected);
    const w = unitW * scale, h = unitH * scale;
    // The least gaps beside and above it (`explode.flatGap`: wider, side).
    const { flatGap = 0 } = config.explode;
    const sideGap = Math.max(flatGap, EXPLODE_GAP + 2 * HALO_CELLS * PITCH * row[0].scale);
    const topGap = Math.max(flatGap, EXPLODE_GAP);
    const clearX = flatAtRight
      ? (b) => b.maxX + sideGap <= bbox.maxX - w
      : (b) => b.minX >= bbox.minX + w + sideGap;
    return row.map((sl) => extent(slabCorners(sl)))
      .every((b) => clearX(b) || b.maxY + topGap <= bbox.maxY - h);
  };

  // The selected plane, flat, in the bbox's lower left corner (or, with
  // `explode.flatCorner` "bottom-right", its lower right, against
  // the bbox's right and bottom edges): sized from the largest scale, up to 1 (its Basic size),
  // that keeps it at least EXPLODE_GAP below every slab of `row` it shares
  // any x with, or beside it (left of it; bottom-right: right of it) by
  // EXPLODE_GAP plus room for both halos (found by bisection, against the
  // slabs' bounding boxes).
  const flatSlice = (row, selected) => {
    const { unitW, unitH } = flatUnit(selected);
    const fits = (scale) => flatFits(row, selected, scale);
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

  // Rebuilds the slices' groups for `mode` with plane `selected`, and
  // places the title above them and the plane picker right of them.
  const layout = (mode, selected) => {
    laidOutFor = layoutKey(mode, selected);
    steps = gridSteps(config, mode);
    const { slices, frame, spread: rowSpread } = placedSlices(mode, selected);
    spread = rowSpread;
    slabGroups = [];
    haloSlabGroup = null;
    slicesGroup.replaceChildren();
    haloGroup.replaceChildren();
    // The selected slab's halo (faded and moved with its slab in Iso-X, see
    // applyExplode), and one of the same width around the flat slice; each
    // in its own group.
    const haloSlice = slices.find((sl) => sl.slab && sl.plane === selected);
    if (haloSlice) {
      const width = HALO_CELLS * PITCH * haloSlice.scale;
      const flat = slices.find((sl) => sl.flat);
      for (const [sl, name] of [[haloSlice, "slab"], [flat, "flat"]]) {
        if (!sl) continue;
        const g = svgEl("g", { id: `${config.prefix}-halo-${name}` });
        haloGroup.appendChild(g);
        if (name === "slab") haloSlabGroup = { g, index: slices.indexOf(sl) };
        drawHalo(g, convexHull(slabCorners(sl)), width, `${config.prefix}-halo-${name}`);
      }
    }
    squares = [];
    frameLines = [];
    edgeSquares = [];
    diagGroups = [];
    pieceGroups = [];
    for (const slice of slices) {
      const sliceGroup = svgEl("g", slice.flat
        ? { class: "slice", "data-flat": "" }
        : { class: "slice", ...(slice.plane !== null && { "data-plane": slice.plane }) });
      slicesGroup.appendChild(sliceGroup);
      if (slice.slab) slabGroups.push(sliceGroup);
      const edgeGroup = svgEl("g", { class: "edges", "pointer-events": "none" });
      const checkerGroup = svgEl("g", { class: "checkers" });
      const diagGroup = svgEl("g", { class: "diag-squares", "pointer-events": "none" });
      const frameGroup = svgEl("g", { class: "frame", "pointer-events": "none" });
      const piecesGroup = svgEl("g", { class: "pieces", "pointer-events": "none" });
      for (const g of [edgeGroup, checkerGroup, diagGroup, frameGroup, piecesGroup]) sliceGroup.appendChild(g);
      diagGroups.push(diagGroup);
      pieceGroups.push(piecesGroup);
      const line = (a, b, attrs) => frameGroup.appendChild(svgEl("line", {
        x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...attrs,
      }));
      // A slab's side faces (`explode.faces`, one group each, shaded by its
      // brightness): each edge cell's segment of that grid edge swept by
      // the slab depth.
      const d = slabDepth(slice);
      if (d) {
        const sweep = (a, b, group, col, row) => {
          const edgeEl = svgEl("polygon", {
            points: pointsAttr([a, b, { x: b.x + d.x, y: b.y + d.y }, { x: a.x + d.x, y: a.y + d.y }]),
            stroke: PERIMETER_COLOR, "stroke-width": Math.max(0.5, slice.scale),
          });
          group.appendChild(edgeEl);
          edgeSquares.push({ slice, col, row, edgeEl });
        };
        for (const { edge, brightness } of config.explode.faces ?? []) {
          const group = svgEl("g", { style: `filter: brightness(${brightness})` });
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
          style: "cursor: pointer",
        });
        // Clicking a square selects its cell: one display-change per field,
        // handled like the cell indicator cube's. In an exploded view, a
        // square in a slice other than the selected one selects only that
        // slice's plane instead. Fired from the view's root, which stays in
        // the scene while a change relays an exploded view out.
        checkerEl.addEventListener("click", () => {
          if (slice.plane !== null && slice.plane !== plane) {
            emitDisplayChange(el, config.planeField, slice.plane);
            return;
          }
          const { level, rank, file } = config.cellAt(col, row, planeOf(slice));
          emitDisplayChange(el, "level", level);
          emitDisplayChange(el, "rank", rank);
          emitDisplayChange(el, "file", file);
        });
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
    // along the depth (top: below), draw them in reverse, so a block
    // of them shows only the top slab's face; the flat slice stays last.
    const { axis, depth } = config.explode ?? {};
    if (depth && axis.x * depth.x + axis.y * depth.y > 0) {
      for (const g of slabGroups) slicesGroup.insertBefore(g, slicesGroup.firstChild);
    }

    // The title above the highest corner of the frame and the flat slice,
    // centered on them (exploded, the fully exploded row: it stays put while
    // Iso-X cycles).
    const pts = [
      { x: frame.minX, y: frame.minY }, { x: frame.maxX, y: frame.maxY },
      ...slices.filter((sl) => sl.flat).flatMap(slabCorners),
    ];
    const all = extent(pts);
    const titleX = (all.minX + all.maxX) / 2;
    const newTitle = buildViewTitle(config.title, titleX, all.minY - VIEW_SUBTITLE_LINE, `${config.prefix}-title`);
    const newSubtitle = buildViewSubtitle(subtitleText(), titleX, all.minY, `${config.prefix}-subtitle`);
    titleEl.replaceWith(newTitle);
    subtitleEl.replaceWith(newSubtitle);
    titleEl = newTitle;
    subtitleEl = newSubtitle;

    // Exploded, the picker moves a gap right of the frame (the row) and is
    // centered on its height, its top kept inside the bbox; with
    // `explode.pickerAtTop`, its up arrow's tip is level with the frame's
    // top instead (side: the top of file 5's slab, the nearest one).
    let pickerDx = 0, pickerDy = 0;
    if (exploded(mode)) {
      const rowMidY = (frame.minY + frame.maxY) / 2;
      pickerDx = frame.maxX + pickerGap - planePicker.minX;
      pickerDy = config.explode.pickerAtTop ? frame.minY - planePicker.arrowTop : Math.max(rowMidY - (planePicker.minY + planePicker.maxY) / 2, bbox.minY - planePicker.minY);
    }
    planePicker.el.setAttribute("transform", `translate(${pickerDx.toFixed(2)}, ${pickerDy.toFixed(2)})`);
  };

  // Moves the exploded row to explode fraction f (see explodeAt): slab i
  // (0 = plane planeMax) is translated along the axis so neighboring slabs'
  // centers are `spread` (along the axis) closer per unit of 1 - f, keeping the
  // row centered; the selected slab's halo moves with it at opacity `halo`.
  // f = 1 puts every slab back where layout drew it.
  const applyExplode = ({ phase, f, halo }) => {
    el.setAttribute("data-iso-x-phase", phase);
    el.setAttribute("data-iso-x-explode", f.toFixed(3));
    if (!config.explode?.animate) return;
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
    if (haloSlabGroup) {
      if (f === 1) haloSlabGroup.g.removeAttribute("transform");
      else haloSlabGroup.g.setAttribute("transform", offset(haloSlabGroup.index));
      haloSlabGroup.g.setAttribute("opacity", halo.toFixed(3));
    }
  };
  const STATIC = { phase: "static", f: 1, halo: 1 };

  // The Iso-X animation: while the view is shown in Iso-X (with
  // `explode.animate`), a requestAnimationFrame loop moves the row to
  // explodeAt(time since it started); otherwise stopped (the row still,
  // fully exploded), to start again from the block.
  let startedAt = null;
  let rafId = null;
  const animating = (s) => s.view === config.view && s.viewMode === "isoX" && Boolean(config.explode?.animate);
  const current = () => startedAt === null ? STATIC : explodeAt(performance.now() - startedAt);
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
      applyExplode(current());
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
  };

  // Starts or stops the Iso-X animation, relays the slices out when the
  // layout key has changed (keeping the animation's place), then recolors
  // every square, redraws the pieces and highlights the focus level's
  // boundary lines.
  const refresh = (state) => {
    syncAnimation(state);
    plane = config.plane(state);
    if (layoutKey(state.viewMode, plane) !== laidOutFor) layout(state.viewMode, plane);
    applyExplode(current());
    subtitleEl.textContent = subtitleText();
    planePicker.setValue(plane);
    for (const { el: line, boundaryIndex } of frameLines) {
      line.setAttribute("stroke", perimeterStroke(boundaryIndex, state.level));
    }
    for (const g of diagGroups) g.setAttribute("display", state.show3dDiagonals ? "inline" : "none");
    for (const { slice, col, row, edgeEl } of edgeSquares) {
      const { rank, level, file } = config.cellAt(col, row, planeOf(slice));
      edgeEl.setAttribute("fill", checkerColor(level, isDarkCell(rank, level, file) ? "dark" : "light", state.level));
    }
    for (const g of pieceGroups) g.replaceChildren();
    // Back to front (top of the screen first), so nearer icons paint over.
    const ordered = [...squares].sort((a, b) => gridPoint(a.slice, a.col, a.row).y - gridPoint(b.slice, b.col, b.row).y);
    for (const { slice, col, row, checkerEl, diagEl, piecesGroup } of ordered) {
      const cell = config.cellAt(col, row, planeOf(slice));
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
export const buildSliceViews = (bbox, state) =>
  Object.fromEntries(Object.entries(SLICE_VIEWS).map(
    ([view, config]) => [view, buildSliceView({ ...config, view }, bbox, state)],
  ));
