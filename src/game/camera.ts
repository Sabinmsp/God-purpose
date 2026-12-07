/**
 * Camera maths for the explorable scenes, kept free of Phaser so it can be
 * unit tested. The canvas always fills the screen; on a phone the HUD covers
 * the top and the thumb controls the bottom, so the "safe" band between them
 * is where the player is kept and where a small world is centred.
 */

export const ZOOM_KEY = "fw-zoom";
/** The player's own zoom, multiplied onto each scene's comfortable default. */
export const USER_ZOOM = { min: 0.5, max: 3, step: 1.25 } as const;
export const MAX_ZOOM = 7;

export const clampUserZoom = (z: number) => (Number.isFinite(z) ? Math.min(USER_ZOOM.max, Math.max(USER_ZOOM.min, Math.round(z * 100) / 100)) : 1);

export function loadUserZoom(): number {
  try {
    const raw = localStorage.getItem(ZOOM_KEY);
    return raw ? clampUserZoom(Number(raw)) : 1;
  } catch {
    return 1;
  }
}

export function saveUserZoom(z: number) {
  try {
    localStorage.setItem(ZOOM_KEY, String(clampUserZoom(z)));
  } catch {
    /* the zoom still applies for this visit */
  }
}

export interface View {
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
  /** Pixels covered by the HUD (top) and the controls (bottom). */
  top: number;
  bottom: number;
}

/** Zoom that shows the whole world inside the safe band. */
export function fitAllZoom(view: View, world: { w: number; h: number }) {
  const h = Math.max(120, view.height - view.top - view.bottom);
  return Math.min(view.width / world.w, h / world.h);
}

/**
 * The zoom actually used: the scene's default times the player's zoom, never
 * smaller than "whole world in view" (zooming out further only adds empty
 * space) and never absurdly large. Map view shows the whole world.
 */
export function chooseZoom(base: number, user: number, view: View, world: { w: number; h: number }, map = false) {
  const all = fitAllZoom(view, world);
  const z = map ? all : Math.min(MAX_ZOOM, Math.max(all, base * user));
  return Math.floor(z * 100) / 100;
}

/**
 * Camera bounds and follow offset for a zoom. A world smaller than the screen
 * is centred in the safe band (not pinned to the top-left corner); a larger one
 * can scroll far enough that its edges come out from under the HUD and controls.
 */
export function frame(view: View, world: { w: number; h: number }, zoom: number) {
  const vw = view.width / zoom;
  const vh = view.height / zoom;
  const t = view.top / zoom;
  const b = view.bottom / zoom;
  const safeH = vh - t - b;
  const x = world.w <= vw ? { x: -(vw - world.w) / 2, w: vw } : { x: 0, w: world.w };
  const y = world.h <= safeH ? { y: -(t + (safeH - world.h) / 2), h: vh } : { y: -t, h: world.h + t + b };
  return {
    bounds: { x: x.x, y: y.y, w: x.w, h: y.h },
    /** Phaser centres the camera on target − offset; this keeps the player in the middle of the safe band. */
    followOffsetY: (t - b) / 2,
  };
}
