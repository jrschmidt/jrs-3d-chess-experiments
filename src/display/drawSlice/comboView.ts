import type { DisplayState } from '../displayState.ts';
import type { ViewController } from '../viewController.ts';
import { svgEl } from '../render/svg.ts';
import { ACTIVE_CYCLE, createAnimationLoop, explodeAt, type ExplodePose } from './explodeAnimation.ts';

// Combo View: Front, Top and Side in one view. In active it plays one full
// cycle of each view's animation in turn, switching while the slabs are
// closed (all three close into the same cube, in the same place, so only the
// face carrying pieces changes). Otherwise it shows Top View's closed cube;
// it is never open (see changeView and the scene's refreshDisplay).

// A slice view that Combo shows and poses; it doesn't animate itself.
export interface ComboChild extends ViewController {
  name: 'front' | 'top' | 'side';
  setPose(pose: ExplodePose): void;
}

// `children` are played in order. Their elements are Combo's own, not the
// other views'. The root's `data-combo-view` names the one shown.
export const buildComboView = (children: ComboChild[]): ViewController => {
  const el: SVGGElement = svgEl('g', { id: 'combo-view', display: 'none' });
  for (const child of children) el.appendChild(child.el);
  const resting = children.find((child) => child.name === 'top') ?? children[0];

  const show = (shown: ComboChild) => {
    if (el.getAttribute('data-combo-view') === shown.name) return;
    el.setAttribute('data-combo-view', shown.name);
    for (const child of children) child.el.setAttribute('display', child === shown ? 'inline' : 'none');
  };

  const drawFrame = (ms: number) => {
    const child = children[Math.floor(ms / ACTIVE_CYCLE) % children.length];
    child.setPose(explodeAt(ms));
    show(child);
  };
  const loop = createAnimationLoop(drawFrame);

  // The children's own refresh leaves them closed in active, so the one
  // shown is put back where the animation has it before anything is painted.
  const refresh = (state: DisplayState) => {
    for (const child of children) child.refresh(state);
    loop.sync(state.view === 'combo' && state.viewMode === 'active');
    const ms = loop.elapsed();
    if (ms === null) show(resting);
    else drawFrame(ms);
  };

  return { el, refresh };
};
