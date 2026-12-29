// @ts-nocheck
import { pieceAt, PIECE_NAMES, LEVEL_MAX } from '../gameState/gameState.ts';
import { PITCH } from './render/constants.ts';
import { svgEl } from './render/svg.ts';
import { emptyBounds, extendBounds, mergeBounds } from './render/bounds.ts';
import { boundaryCorners } from './render/isoProjection.ts';
import {
  CHECKER_COLORS, isDarkCell, DIAG_COLORS, diagForCell,
} from './render/cellColors.ts';
import { buildSliceViews } from './drawSlice/drawSlice.ts';
import { buildViewOption } from './widgets/viewOption.ts';
import { buildViewModePicker } from './widgets/viewModePicker.ts';
import { buildCellDisplay } from './widgets/cellDisplay.ts';
import {
  DISPLAY_CHANGE, TEXT_STYLE, buildSeparatorLine, buildHorizontalLine,
} from './widgets/widgetChrome.ts';
import {
  getDisplayState,
  changeView, setPerspective, setLevel, setRank, setFile, setViewMode,
} from './displayState.ts';

// The scene controller: builds the whole #scene SVG (the views, the
// controls, the cell display), lays it out, and keeps it in sync with
// displayState. Each view is built by drawSlice/drawSlice.ts and handed
// back as a ViewController (see viewController.ts); this module only
// shows, hides and refreshes them.

// Populated by buildScene: one ViewController per implemented view, keyed
// by view name. refreshDisplay shows the current view's, or the "THIS VIEW
// / NOT IMPLEMENTED" placeholder for a view that isn't drawn yet
// (front-black, side-black).
let views = {};
let notImplementedEl = null;

// Populated by buildControls; refreshDisplay resyncs them to displayState
// (refreshCellDisplay updates the cell display).
let cellDisplayEl = null;
let viewModePickerEl = null;

// Draws the pieces, once the game state is set up (see app.ts). The views
// draw their own pieces on every refresh.
export const renderPieceIcons = () => {
  refreshDisplay();
};

// Brings everything that depends on displayState up to date. Cheap enough
// to run in full after any change, rather than tracking which field moved.
const refreshDisplay = () => {
  const state = getDisplayState();
  for (const [view, controller] of Object.entries(views)) {
    controller.el.setAttribute("display", view === state.view ? "inline" : "none");
    controller.refresh(state);
  }
  notImplementedEl.setAttribute("display", state.view in views ? "none" : "inline");
  // A view change can reset fields other widgets own, so resync them.
  viewModePickerEl.setValue(state.viewMode);
  // Combo View has no open mode.
  viewModePickerEl.setDisabled(state.view === "combo" ? ["open"] : []);
  refreshCellDisplay(state);
};

// Shows the focus cell (level, rank, file) in the cell display: its focus
// checker color, its diagonal color when diagonals are on, and its piece.
const refreshCellDisplay = ({ level, rank, file, show3dDiagonals }) => {
  const isCell = level !== null && rank !== null && file !== null;
  const piece = isCell ? pieceAt({ level, rank, file }) : undefined;
  cellDisplayEl.update({
    level, rank, file,
    fill: isCell ? CHECKER_COLORS.focus[isDarkCell(rank, level, file) ? "dark" : "light"] : null,
    diagColor: isCell && show3dDiagonals ? DIAG_COLORS[diagForCell(rank, level, file)] : null,
    piece: piece ? { type: piece.type, color: piece.color, name: PIECE_NAMES[piece.type] } : null,
  });
};

// Every widget reports its changes as a display-change event {field, value}
// (see emitDisplayChange in widgets/widgetChrome.ts); this maps each field
// to the displayState setter that records it. A view change also resets
// the other fields, except the selected cell, when that view has an
// initial state (see changeView).
const SETTERS = {
  view: changeView,
  perspective: setPerspective,
  level: setLevel,
  rank: setRank,
  file: setFile,
  viewMode: setViewMode,
};

const onDisplayChange = (e) => {
  const { field, value } = e.detail;
  SETTERS[field](value);
  refreshDisplay();
};

const NOT_IMPLEMENTED_COLOR = "#33cc33";

// A thin green outline tracing the viewBox's edges: a layout aid while the
// big view's arrangement is reworked.
const MARGIN_COLOR = "#33cc33";
const MARGIN_STROKE_WIDTH = PITCH * 0.02;

// Two large green lines, "THIS VIEW" / "NOT IMPLEMENTED", centered on the
// view area (see viewAreaBounds; pass it before the widgets are merged in).
// Shown in place of a view, so the viewBox — and every widget's position —
// is the same in every view.
const buildNotImplemented = (bbox) => {
  const g = svgEl("g", { id: "not-implemented", display: "none" });
  const cx = (bbox.minX + bbox.maxX) / 2;
  const cy = (bbox.minY + bbox.maxY) / 2;
  const fontSize = PITCH * 0.8;
  ["THIS VIEW", "NOT IMPLEMENTED"].forEach((line, i) => {
    const text = svgEl("text", {
      x: cx, y: cy + fontSize * 0.6 * (i === 0 ? -1 : 1),
      "text-anchor": "middle",
      "dominant-baseline": "central",
      "font-size": fontSize,
      "font-weight": "bold",
      "font-family": TEXT_STYLE["font-family"],
      fill: NOT_IMPLEMENTED_COLOR,
    });
    text.textContent = line;
    g.appendChild(text);
  });
  return g;
};

// The gap on each side of the separator line between the view and the
// widget column.
const SEPARATOR_GAP = PITCH * 0.3;

// Moves widgets right by dx (their root groups have no transform of their
// own), keeping their bounds in step.
const shiftX = (widgets, dx) => {
  for (const w of widgets) {
    w.el.setAttribute("transform", `translate(${dx.toFixed(2)}, 0)`);
    w.minX += dx;
    w.maxX += dx;
  }
};

// The widget column, right of the view area (which every view fits in) and
// starting at colLeft: the cell display at the top; and halfway down, a row
// of the view selector and the view mode picker, left to right. Both rows
// are centered on the column's center line. (Below them, for now, each
// view's dock: see buildScene.)
// bbox must cover just the view area; the widgets are merged into it. Returns
// the widgets, to append, the column's x extent and the bottom of the
// selector row.
const buildControls = (bbox, colLeft, state) => {
  // Halfway down the page: the viewBox is centered vertically on the page,
  // and no widget extends the bbox vertically past the view area.
  const centerY = (bbox.minY + bbox.maxY) / 2;
  const gap = PITCH * 0.2;

  // Built at the column's left, then centered below.
  const cellDisplay = buildCellDisplay(colLeft, bbox.minY + PITCH * 0.4);
  const viewModePicker = buildViewModePicker(colLeft, centerY, { initial: state.viewMode });
  const viewOption = buildViewOption(viewModePicker.minX - gap, centerY, { initial: state.view });

  const rows = [[cellDisplay], [viewOption, viewModePicker]];
  const span = (row) => ({
    minX: Math.min(...row.map((w) => w.minX)), maxX: Math.max(...row.map((w) => w.maxX)),
  });
  const width = Math.max(...rows.map((row) => span(row).maxX - span(row).minX));
  const cx = colLeft + width / 2;
  for (const row of rows) {
    const { minX, maxX } = span(row);
    shiftX(row, cx - (minX + maxX) / 2);
    for (const w of row) mergeBounds(bbox, w);
  }

  cellDisplayEl = cellDisplay;
  viewModePickerEl = viewModePicker;
  return {
    widgets: rows.flat(), minX: colLeft, maxX: colLeft + width,
    rowBottom: Math.max(viewOption.maxY, viewModePicker.maxY),
  };
};

// The viewBox's padding around the bbox.
const VIEWBOX_PAD = PITCH * 0.6;

// Returns the viewBox rect.
const fitViewBox = (svg, bbox) => {
  const pad = VIEWBOX_PAD;
  const vbX = bbox.minX - pad, vbY = bbox.minY - pad;
  const vbW = (bbox.maxX - bbox.minX) + pad * 2, vbH = (bbox.maxY - bbox.minY) + pad * 2;
  svg.setAttribute("viewBox", `${vbX} ${vbY} ${vbW} ${vbH}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  return { x: vbX, y: vbY, width: vbW, height: vbH };
};

// The view area every view is centered on and fits inside: the screen
// bounds of the whole board in the isometric projection (every level's
// corners, floor of level 1 to the top of LEVEL_MAX).
const viewAreaBounds = () => {
  const bbox = emptyBounds();
  for (let i = 0; i <= LEVEL_MAX; i++) {
    extendBounds(bbox, Object.values(boundaryCorners(i)));
  }
  return bbox;
};

export const buildScene = () => {
  const svg = document.getElementById("scene");
  const state = getDisplayState();

  // The widget column first, since the views' docks go in it. The
  // separator line between the views and the column is the viewBox's full
  // height.
  const areaBbox = viewAreaBounds();
  const sepX = areaBbox.maxX + SEPARATOR_GAP;
  const bbox = { ...areaBbox };
  const column = buildControls(bbox, sepX + SEPARATOR_GAP, state);

  // For now each view's title, plane picker and flat slice are docked at
  // the bottom of the column, below a horizontal line under the selector
  // row, to leave the view area to the slabs (see buildSliceViews).
  const hLineY = column.rowBottom + SEPARATOR_GAP;
  const dock = { minX: column.minX, maxX: column.maxX, minY: hLineY + SEPARATOR_GAP, maxY: areaBbox.maxY };

  // The viewBox's vertical extent, known already: no widget extends the bbox
  // vertically past the view area (see buildControls). Top View's open stack
  // spans it (see buildSliceView).
  const outerY = { minY: areaBbox.minY - VIEWBOX_PAD, maxY: areaBbox.maxY + VIEWBOX_PAD };

  // Append order is paint order.
  views = buildSliceViews(areaBbox, state, dock, outerY);
  for (const controller of Object.values(views)) {
    svg.appendChild(controller.el);
  }

  notImplementedEl = buildNotImplemented(areaBbox);
  svg.appendChild(notImplementedEl);

  for (const w of column.widgets) svg.appendChild(w.el);
  const vb = fitViewBox(svg, bbox);
  // Inset by half the stroke so all of it shows inside the viewBox.
  const mw = MARGIN_STROKE_WIDTH;
  svg.appendChild(svgEl("rect", {
    id: "display-margin",
    x: vb.x + mw / 2, y: vb.y + mw / 2,
    width: vb.width - mw, height: vb.height - mw,
    fill: "none",
    stroke: MARGIN_COLOR,
    "stroke-width": mw,
    "pointer-events": "none",
  }));
  svg.appendChild(buildSeparatorLine(sepX, vb.y, vb.y + vb.height, "widget-separator"));
  svg.appendChild(buildHorizontalLine(sepX, vb.x + vb.width, hLineY, "widget-hseparator"));

  svg.addEventListener(DISPLAY_CHANGE, onDisplayChange);
  refreshDisplay();
};
