// @ts-nocheck
import { LEVEL_MAX, RANK_MAX, FILE_MAX } from '../../gameState/gameState.ts';
import { PITCH,
  LIGHT_GREEN, DARK_GREEN, LIGHT_RED, DARK_RED, LIGHT_BLUE, DARK_BLUE,
  GREEN_RED, GREEN_BLUE, RED_BLUE, CELL_HIGHLIGHT } from '../render/constants.ts';
import { svgEl } from '../render/svg.ts';
import { TEXT_STYLE, makeHitRect, emitDisplayChange } from './widgetChrome.ts';

// Indicator (and picker) for the focus cell: a small opaque cube with
// checkered faces and no pieces, drawn as a parallel camera view (see
// project), with a row of clickable numerals along three of its edges:
//   - FILE  1..5 along the upper-left edge, lower left to upper right
//   - RANK  8..1 along the lower-left edge, upper left to lower right
//   - LEVEL 5..1 along the right edge, top to bottom
// Anchored so its left edge sits at anchorX and its bottom at anchorBottomY
// (the caller passes the widget column's left edge and the view area's
// bottom).
//
// The indicator cube keeps its own level, rank and file and fires a "level",
// "rank" or "file" display-change event (see emitDisplayChange) when a
// different numeral is clicked; the current value of each is highlighted.
// setValue updates them from outside (e.g. when a view change resets
// displayState) without firing an event. The caller supplies the checker
// colors ({ light, dark }), the edge color and the checker parity rule
// (isDarkCell(rank, level, file)), so the indicator cube matches the main cube.
// The squares of the selected level are drawn in green instead, those of
// the selected rank in red and those of the selected file in blue (each
// with the same parity). Squares on two of them are a solid mix (GREEN_RED,
// GREEN_BLUE, RED_BLUE), and the selected cell itself, when it's on the
// surface, is CELL_HIGHLIGHT. The top face is all level LEVEL_MAX, the
// front face all rank 1 and the left face all file 1, so each turns wholly
// one color when that level, rank or file is selected.

// Keyed by which of the selected level (L), rank (R) and file (F) a square
// lies on.
const solid = (color) => ({ light: color, dark: color });
const HIGHLIGHT_COLORS = {
  L: { light: LIGHT_GREEN, dark: DARK_GREEN },
  R: { light: LIGHT_RED, dark: DARK_RED },
  F: { light: LIGHT_BLUE, dark: DARK_BLUE },
  LR: solid(GREEN_RED), LF: solid(GREEN_BLUE), RF: solid(RED_BLUE),
  LRF: solid(CELL_HIGHLIGHT),
};

const P = PITCH * 0.33;            // one cell's world size, before foreshortening
const NUM_FONT = P * 0.7;
const NUM_BOX = P * 0.9;           // numeral highlight / hit-target size
const NUM_GAP = P * 0.65;          // edge to numeral center
// Ranks are the most foreshortened axis, so their numerals are smaller:
// the box is the per-rank horizontal step, so neighbors don't overlap.
const RANK_FONT = P * 0.5;
const RANK_BOX = P * 0.5;
const RANK_GAP = P * 0.5;
const LABEL_FONT = P * 0.55;
const LABEL_SPACING = 1.5;
const LABEL_GAP = P * 1.45;        // edge to label center
const EDGE_WIDTH = 1.5;

// The camera: the cube is turned TURN on the table (the rank-1 face TURN
// from facing the viewer square-on, the file-1 face 90 - TURN), and a
// parallel camera looks down at it from ELEVATION above horizontal. Rank 1
// is in front; the rank-1/file-1 corner is nearest, so the top, rank-1 and
// file-1 faces show. Each axis is foreshortened as a real camera would
// show it: per cell, files go up and to the right (about 16 degrees,
// 0.90 P long), ranks up and to the left (about 41 degrees, 0.66 P long)
// and levels straight up (0.87 P long).
const ELEVATION = 30 * Math.PI / 180;
const TURN = 30 * Math.PI / 180;
const SIN_E = Math.sin(ELEVATION);
const V_FILE = { x: Math.cos(TURN) * P, y: -Math.sin(TURN) * SIN_E * P };
const V_RANK = { x: -Math.sin(TURN) * P, y: -Math.cos(TURN) * SIN_E * P };
const V_LEVEL = { x: 0, y: -Math.cos(ELEVATION) * P };

// Screen point (before anchoring) of continuous cube coordinates, where
// r, l, f run from 0 to RANK_MAX, LEVEL_MAX, FILE_MAX along the cube's
// edges.
const project = (r, l, f) => ({
  x: r * V_RANK.x + l * V_LEVEL.x + f * V_FILE.x,
  y: r * V_RANK.y + l * V_LEVEL.y + f * V_FILE.y,
});

const offset = (pt, dx, dy) => ({ x: pt.x + dx, y: pt.y + dy });

// The screen direction of the edge from `from` to `to`: its unit vector,
// its angle in degrees (clockwise from the x axis, as SVG rotates) and
// its two normals, `left` and `right` of the direction of travel as seen
// on screen.
const edgeDir = (from, to) => {
  const dx = to.x - from.x, dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const u = { x: dx / len, y: dy / len };
  return { u, angle: Math.atan2(u.y, u.x) * 180 / Math.PI,
    left: { x: u.y, y: -u.x }, right: { x: -u.y, y: u.x } };
};
// Rank's edge, read rank 8 to 1 (down and to the right); its outward
// normal points down and to the left. File's edge (the top face's back
// edge), read file 1 to 5; its outward normal points up and to the left.
const RANK_EDGE = edgeDir(project(RANK_MAX, 0, 0), project(0, 0, 0));
const FILE_EDGE = edgeDir(project(RANK_MAX, LEVEL_MAX, 0), project(RANK_MAX, LEVEL_MAX, FILE_MAX));
const RANK_OUT = RANK_EDGE.right;
const FILE_OUT = FILE_EDGE.left;
const along = (pt, n, d) => offset(pt, n.x * d, n.y * d);

// The four corners of a rotated label's box, for the indicator cube's bounds.
const labelCorners = ({ x, y, text, angle }) => {
  const halfW = (text.length * (LABEL_FONT * 0.65 + LABEL_SPACING)) / 2;
  const halfH = LABEL_FONT * 0.6;    // a glyph box is taller than the font size
  const a = angle * Math.PI / 180;
  const u = { x: Math.cos(a), y: Math.sin(a) }, n = { x: -u.y, y: u.x };
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) =>
    ({ x: x + u.x * halfW * i + n.x * halfH * j, y: y + u.y * halfW * i + n.y * halfH * j }));
};

const range = (from, to) => {
  const step = from <= to ? 1 : -1;
  const out = [];
  for (let v = from; v !== to + step; v += step) out.push(v);
  return out;
};

// Each selector's numerals, in drawn order, with their size and each
// numeral's center: placed out from the midpoint of its cell's span along
// the edge, along the edge's outward normal (level: straight right), so
// the rank and file numerals each follow the edge's slope.
const SELECTORS = [
  {
    field: "level", values: range(LEVEL_MAX, 1), font: NUM_FONT, box: NUM_BOX,
    center: (v) => offset(project(0, v - 0.5, FILE_MAX), NUM_GAP, 0),
  },
  {
    field: "rank", values: range(RANK_MAX, 1), font: RANK_FONT, box: RANK_BOX,
    center: (v) => along(project(v - 0.5, 0, 0), RANK_OUT, RANK_GAP),
  },
  {
    field: "file", values: range(1, FILE_MAX), font: NUM_FONT, box: NUM_BOX,
    center: (v) => along(project(RANK_MAX, LEVEL_MAX, v - 0.5), FILE_OUT, NUM_GAP),
  },
];

// Each label sits out from its edge's midpoint, along the edge's outward
// normal, rotated to match the edge (LEVEL: 90 degrees clockwise).
const LABELS = [
  { text: "LEVEL", angle: 90, ...offset(project(0, LEVEL_MAX / 2, FILE_MAX), LABEL_GAP + P * 0.15, 0) },
  { text: "RANK", angle: RANK_EDGE.angle, ...along(project(RANK_MAX / 2, 0, 0), RANK_OUT, LABEL_GAP) },
  { text: "FILE", angle: FILE_EDGE.angle, ...along(project(RANK_MAX, LEVEL_MAX, FILE_MAX / 2), FILE_OUT, LABEL_GAP) },
];

// One quad per visible cell face: its four corners as (r, l, f), and the
// cell (rank, level, file) it belongs to.
const faceSquares = () => {
  const squares = [];
  // Top (level LEVEL_MAX).
  for (let r = 0; r < RANK_MAX; r++) {
    for (let f = 0; f < FILE_MAX; f++) {
      squares.push({ corners: [[r, LEVEL_MAX, f], [r + 1, LEVEL_MAX, f], [r + 1, LEVEL_MAX, f + 1], [r, LEVEL_MAX, f + 1]],
        cell: [r + 1, LEVEL_MAX, f + 1] });
    }
  }
  // Left face (file 1).
  for (let r = 0; r < RANK_MAX; r++) {
    for (let l = 0; l < LEVEL_MAX; l++) {
      squares.push({ corners: [[r, l, 0], [r + 1, l, 0], [r + 1, l + 1, 0], [r, l + 1, 0]], cell: [r + 1, l + 1, 1] });
    }
  }
  // Front face (rank 1).
  for (let f = 0; f < FILE_MAX; f++) {
    for (let l = 0; l < LEVEL_MAX; l++) {
      squares.push({ corners: [[0, l, f], [0, l, f + 1], [0, l + 1, f + 1], [0, l + 1, f]], cell: [1, l + 1, f + 1] });
    }
  }
  return squares;
};

const pointsAttr = (pts) => pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");

export const buildCellIndicatorCube = (anchorX, anchorBottomY, { initial, checkerColors, edgeColor, isDarkCell }) => {
  const values = { ...initial };

  // Bounds before anchoring: the cube, every numeral box and every label.
  const cubeCorners = [
    project(RANK_MAX, LEVEL_MAX, 0), project(RANK_MAX, LEVEL_MAX, FILE_MAX), project(0, LEVEL_MAX, FILE_MAX),
    project(0, 0, FILE_MAX), project(0, 0, 0), project(RANK_MAX, 0, 0),
  ];
  const boundPts = [...cubeCorners];
  for (const { values: vs, center, box } of SELECTORS) {
    for (const v of vs) {
      const c = center(v);
      boundPts.push(offset(c, -box / 2, -box / 2), offset(c, box / 2, box / 2));
    }
  }
  for (const label of LABELS) boundPts.push(...labelCorners(label));
  const local = {
    minX: Math.min(...boundPts.map((p) => p.x)), maxX: Math.max(...boundPts.map((p) => p.x)),
    minY: Math.min(...boundPts.map((p) => p.y)), maxY: Math.max(...boundPts.map((p) => p.y)),
  };
  const dx = anchorX - local.minX;
  const dy = anchorBottomY - local.maxY;

  const g = svgEl("g", { id: "cell-indicator-cube" });
  // Everything is drawn in unanchored coordinates inside this group.
  const inner = svgEl("g", { transform: `translate(${dx.toFixed(2)}, ${dy.toFixed(2)})` });
  g.appendChild(inner);

  // Colored by restyle, which knows the selected level, rank and file.
  const faces = svgEl("g", { id: "cell-indicator-cube-faces" });
  const faceEls = [];
  for (const { corners, cell } of faceSquares()) {
    const el = svgEl("polygon", { points: pointsAttr(corners.map(([r, l, f]) => project(r, l, f))) });
    faces.appendChild(el);
    faceEls.push({ el, cell });
  }
  inner.appendChild(faces);

  // The outline, plus the three edges meeting at the near top corner.
  const nearTop = project(0, LEVEL_MAX, 0);
  const edgeAttrs = { fill: "none", stroke: edgeColor, "stroke-width": EDGE_WIDTH, "stroke-linejoin": "round" };
  inner.appendChild(svgEl("polygon", { points: pointsAttr(cubeCorners), ...edgeAttrs }));
  for (const end of [project(RANK_MAX, LEVEL_MAX, 0), project(0, LEVEL_MAX, FILE_MAX), project(0, 0, 0)]) {
    inner.appendChild(svgEl("polyline", { points: pointsAttr([nearTop, end]), ...edgeAttrs }));
  }

  for (const { text, angle, x, y } of LABELS) {
    const el = svgEl("text", {
      x, y,
      transform: `rotate(${angle} ${x.toFixed(2)} ${y.toFixed(2)})`,
      "text-anchor": "middle",
      "dominant-baseline": "central",
      "font-size": LABEL_FONT,
      ...TEXT_STYLE,
      "letter-spacing": LABEL_SPACING,
      opacity: 0.7,
    });
    el.textContent = text;
    inner.appendChild(el);
  }

  const numerals = [];
  for (const { field, values: vs, center, font, box } of SELECTORS) {
    const group = svgEl("g", { id: `cell-indicator-cube-${field}` });
    for (const v of vs) {
      const c = center(v);
      const x0 = c.x - box / 2, y0 = c.y - box / 2;
      const highlight = svgEl("rect", {
        x: x0, y: y0, width: box, height: box, rx: 4, ry: 4,
        fill: "rgba(255,255,255,0.15)",
      });
      group.appendChild(highlight);
      const text = svgEl("text", {
        x: c.x, y: c.y,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "font-size": font,
        ...TEXT_STYLE,
      });
      text.textContent = String(v);
      group.appendChild(text);
      group.appendChild(makeHitRect(x0, y0, box, box, () => {
        if (values[field] === v) return;
        values[field] = v;
        restyle();
        emitDisplayChange(g, field, v);
      }));
      numerals.push({ field, value: v, highlight, text });
    }
    inner.appendChild(group);
  }

  const restyle = () => {
    for (const { field, value, highlight, text } of numerals) {
      const selected = values[field] === value;
      highlight.setAttribute("display", selected ? "inline" : "none");
      text.setAttribute("opacity", selected ? 1 : 0.6);
    }
    for (const { el, cell } of faceEls) {
      const [rank, level, file] = cell;
      const key = (level === values.level ? "L" : "") + (rank === values.rank ? "R" : "")
        + (file === values.file ? "F" : "");
      const colors = HIGHLIGHT_COLORS[key] ?? checkerColors;
      el.setAttribute("fill", colors[isDarkCell(...cell) ? "dark" : "light"]);
    }
  };
  restyle();

  const setValue = ({ level, rank, file }) => {
    Object.assign(values, { level, rank, file });
    restyle();
  };

  return {
    el: g, setValue,
    minX: local.minX + dx, minY: local.minY + dy, maxX: local.maxX + dx, maxY: local.maxY + dy,
  };
};
