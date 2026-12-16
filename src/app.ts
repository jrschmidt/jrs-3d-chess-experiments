// @ts-nocheck
import { initGameState, isLayoutName } from './gameState/gameState.ts';
import { buildScene, renderPieceIcons } from './display/scene.ts';

// ?layout=<name> in the URL picks the piece arrangement; without it (or with
// an unknown name) the board gets the default one.
const layout = new URLSearchParams(window.location.search).get('layout');
if (layout !== null && !isLayoutName(layout)) {
  console.warn(`Unknown layout "${layout}"; using the default`);
}

buildScene();
initGameState(layout !== null && isLayoutName(layout) ? layout : undefined);
renderPieceIcons();
