// Display-only helpers. Pure: no DOM, no window.
// Selection (engine.ts compute()) always uses the real finger position;
// these only move where the hexes are drawn so the finger does not hide them.
import { HY } from "./geometry";
import type { Cell } from "./engine";

// How far (px) to draw the hexes above the touch point. 80 ~= 1.5 hex
// rows: the center hex's bottom edge then sits ~53px above the touch
// point, clear of a fingertip on a typical phone. Provisional, like
// DEFAULT_CONFIG; the demo slider lets real-device testing override it.
export const DEFAULT_LIFT = 80;

// The lift to actually apply this frame: `lift`, reduced so the topmost
// hex's top edge stays at or below `top` (the screen's top edge). Never
// negative, so the hexes are never drawn below the touch point.
export function clampLift(cells: readonly Pick<Cell, "y">[], lift: number, top = 0): number {
    if (!cells.length) return Math.max(0, lift);
    const minY = Math.min(...cells.map((c) => c.y));
    return Math.max(0, Math.min(lift, minY - HY - top));
}
