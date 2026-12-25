/**
 * Named tactical viewport breakpoints.
 *
 * Values map to screen-width bands derived from the canonical breakpoints in
 * `packages/engine/src/constants/layout.ts` (BREAKPOINTS.SM/MD/LG/XL/XXL). The
 * `constrained-height` variant is independent of width — it fires when the
 * viewport height falls below the tactical minimum (600 px).
 *
 * Per spec "Tactical HUD Responsive Slot Reallocation":
 *   - `phone`             < 768 px wide
 *   - `tablet`            768 px – 1023 px wide
 *   - `laptop`            1024 px – 1279 px wide
 *   - `desktop`           1280 px – 1535 px wide
 *   - `ultrawide`         >= 1536 px wide
 *   - `constrained-height`  height < 600 px (overrides width band)
 */
export type TacticalBreakpoint =
  | 'phone'
  | 'tablet'
  | 'laptop'
  | 'desktop'
  | 'ultrawide'
  | 'constrained-height';

/**
 * Minimum viewport height (px) that triggers `constrained-height` mode.
 *
 * Below this threshold, noncritical top-band details collapse into a compact
 * status menu per the spec's "Constrained height collapses nonessential chrome"
 * scenario.
 */
export const TACTICAL_MIN_HEIGHT_PX = 600;
