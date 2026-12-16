/**
 * Tag sizing for the tabletop layout: plate metrics, the fallback silhouette,
 * zoom thresholds, plate width (measured or estimated) and chip size.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type {
  ILabelModelBounds,
  ILabelPlateMetrics,
  LabelTextMeasure,
} from './labelTypes';

/** Tag text size floor (accessibility); compact plates sit on it. */
export const LABEL_MIN_FONT_PX = 11;
/** Smallest direction well: the arrow inside spans at least 10×10 CSS px. */
export const LABEL_MIN_WELL_PX = 14;
/** Clear CSS px between a head-slot plate and its own model's top. */
export const LABEL_HEADROOM_PX = 5;

/** Normal zoom: 13px bold name on a 24px plate with a 20px arrow well. */
export const LABEL_PLATE_NORMAL: ILabelPlateMetrics = {
  height: 24,
  fontPx: 13,
  charPx: 7.6,
  wellPx: 20,
  wellInset: 2,
  glyphCx: 31,
  glyphHalf: 4,
  textLeft: 40,
  rightPad: 8,
  radius: 7,
};

/** Crowded: 11px bold name on a 20px plate with a 16px arrow well. */
export const LABEL_PLATE_COMPACT: ILabelPlateMetrics = {
  height: 20,
  fontPx: LABEL_MIN_FONT_PX,
  charPx: 6.6,
  wellPx: 16,
  wellInset: 2,
  glyphCx: 26,
  glyphHalf: 3.5,
  textLeft: 34,
  rightPad: 7,
  radius: 6,
};

/** Chip size cap at normal zoom. */
const CHIP_MAX_PX = 20;
/** Px a tag keeps inside the visible edge, so its keyline is not cut. */
export const LABEL_VIEWPORT_INSET_PX = 2;

/**
 * Fallback silhouette box: the tallest, widest standing kit measured across
 * every profile, kit, weight, archetype, heading and twist (assault missile
 * carrier, top -66.4; widest standing 34.2), plus the 1.1 keyline.
 * Evidence: .review/phase6/delivery/tabletop-headroom/bounds.txt
 */
export const DEFAULT_LABEL_MODEL_BOUNDS: ILabelModelBounds = {
  top: -67.5,
  bottom: 16.5,
  halfWidth: 35.5,
};
/** Nearest neighbour centre spacing on screen at native size (world units). */
const NEIGHBOUR_SPACING = 52.65;

/** Below this zoom only selected, active and target units keep a name. */
export const LABEL_NAME_MIN_SCALE = 0.5;

export function estimateTextWidth(
  text: string,
  plate: ILabelPlateMetrics = LABEL_PLATE_NORMAL,
): number {
  return Math.ceil(text.length * plate.charPx);
}

export function plateWidth(
  text: string,
  plate: ILabelPlateMetrics = LABEL_PLATE_NORMAL,
  measureText?: LabelTextMeasure | null,
): number {
  const measured = measureText ? measureText(text, plate) : Number.NaN;
  const textWidth =
    Number.isFinite(measured) && measured > 0
      ? Math.ceil(measured)
      : estimateTextWidth(text, plate);
  return plate.textLeft + textWidth + plate.rightPad;
}

/** Chip size: one well, shrunk at extreme overview to the unit spacing. */
export function chipSize(scale: number): number {
  const spacing = NEIGHBOUR_SPACING * scale * 0.9;
  return Math.max(LABEL_MIN_WELL_PX, Math.min(CHIP_MAX_PX, spacing));
}
