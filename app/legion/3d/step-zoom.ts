export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 8;

/** Buttons and keyboard share one reversible camera step. */
export function stepZoom(zoom: number, direction: 1 | -1) {
  const next = direction === 1 ? zoom * 1.1 : zoom / 1.1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
}
