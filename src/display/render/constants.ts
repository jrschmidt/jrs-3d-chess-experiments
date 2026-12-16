// Rendering constants for the isometric view of the 5x5x8 cube. The board
// size (LEVEL_MAX, RANK_MAX, FILE_MAX) and coordinate conventions live in
// src/gameState/gameState.ts.

export const PITCH = 70;         // world-unit distance between adjacent cell coordinates

export const TILT_DEGREES = 20;  // tilt of the projection that sets the view area (the slabs' angles are in drawSlice.ts)

// The page background; must match the body background in src/style.css.
export const BACKGROUND_COLOR = "#2f3f4f";

// Light and dark variants of green (level), red (rank) and blue (file), their
// pairwise mixes, plus a cell highlight color. Unused for now: kept as the
// color convention for marking a level, rank or file, last used by the cell
// indicator cube (see docs/removed-widgets.md).
export const LIGHT_GREEN = "#339933";
export const DARK_GREEN = "#336633";
export const LIGHT_RED = "#993333";
export const DARK_RED = "#663333";
export const LIGHT_BLUE = "#333399";
export const DARK_BLUE = "#333366";
export const GREEN_RED = "#999933";
export const RED_BLUE = "#993399";
export const GREEN_BLUE = "#339999";
export const CELL_HIGHLIGHT = "#ff8000";
