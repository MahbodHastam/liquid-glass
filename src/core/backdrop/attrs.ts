export const LENS_ATTR = 'data-lg-lens'
/**
 * Marks a lens that renders from a <LiquidGlassBackdrop> snapshot. Only these are hidden from
 * the capture (otherwise they would refract their own image). Lenses with their own media
 * `source` are ordinary page content, so their content is part of the snapshot.
 */
export const SNAP_ATTR = 'data-lg-snap'
/** Set (to a layer id) on elements that are captured on their own because they move. */
export const LAYER_ATTR = 'data-lg-layer'
