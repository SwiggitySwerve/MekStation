/**
 * Compact minimap inset placement: the small translucent screen-in-screen
 * that sits top-left on a compact battle map.
 *
 * The compact HUD reserves three top zones the inset must never cover:
 * - a `COMPACT_RAIL_WIDTH` column on each side (left camera rail, right
 *   tool rail), owned by the host layout;
 * - a centred round/phase band `COMPACT_PHASE_BAND_HEIGHT` tall.
 *
 * The inset anchors just right of the left rail. When the host is too
 * narrow for it to clear the centred phase band it drops below the phase
 * line instead, and when even that leaves no readable room it yields.
 *
 * Design: .review/guided-battle-20261216/644-cover-and-controls (#mini).
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import {
  type IWorldBounds,
  MINIMAP_HOST_FRACTION,
  minimapFrameSize,
} from './minimapGeometry';

/** Width each compact side rail reserves at the top of the map. */
export const COMPACT_RAIL_WIDTH = 52;
/**
 * Height of the centred round/phase band at the top of the map: round, phase
 * and a battle goal that wraps to two lines.
 */
export const COMPACT_PHASE_BAND_HEIGHT = 68;
/**
 * Default width assumed for the centred round/phase band. Hosts that know
 * their band's measured width pass it instead.
 */
export const COMPACT_PHASE_BAND_WIDTH = 144;
/** Inset top edge when it clears the phase band beside it. */
export const COMPACT_INSET_TOP = 8;
/** Clear px kept between the inset and any reserved zone. */
export const COMPACT_INSET_GAP = 8;
export const COMPACT_INSET_LEFT = COMPACT_RAIL_WIDTH + COMPACT_INSET_GAP;
/** Designed inset box (landscape screen-in-screen), wide and narrow hosts. */
export const COMPACT_INSET_BOX = { width: 106, height: 76 } as const;
export const COMPACT_INSET_BOX_NARROW = { width: 92, height: 66 } as const;
/** Hosts at or below this width use the narrow box. */
export const COMPACT_NARROW_HOST_WIDTH = 640;
/** Below this box width the inset is unreadable and yields. */
export const COMPACT_INSET_MIN_WIDTH = 61;
/**
 * Width the rest of the top band needs beside the inset on the narrowest
 * hosts (both rails, the phase band's half and gaps), from the design's
 * `clamp(61px, 100cqw - 236px, 86px)`.
 */
const NARROW_HOST_RESERVE = 236;

export interface ICompactInsetPlacement {
  readonly left: number;
  readonly top: number;
  /** The inset frame (CSS px), the board's aspect fitted into the box. */
  readonly frame: { readonly width: number; readonly height: number };
  /** True when the inset dropped below the phase line to clear the band. */
  readonly belowPhase: boolean;
}

function insetBox(hostWidth: number): { width: number; height: number } {
  const designed =
    hostWidth > COMPACT_NARROW_HOST_WIDTH
      ? COMPACT_INSET_BOX
      : COMPACT_INSET_BOX_NARROW;
  const width = Math.min(designed.width, hostWidth - NARROW_HOST_RESERVE);
  const aspect = COMPACT_INSET_BOX.height / COMPACT_INSET_BOX.width;
  return { width, height: width * aspect };
}

/** The board's aspect fitted inside `box`, so the frame has no dead padding. */
function fitBoardInBox(
  bounds: IWorldBounds,
  box: { readonly width: number; readonly height: number },
): { width: number; height: number } {
  if (bounds.width <= 0 || bounds.height <= 0) return { ...box };
  const scale = Math.min(box.width / bounds.width, box.height / bounds.height);
  return minimapFrameSize(
    bounds,
    Math.max(bounds.width, bounds.height) * scale,
  );
}

/**
 * Where the compact inset sits in a host of `host` size, or `null` when it
 * must yield. Unmeasured hosts (jsdom) get the wide placement.
 */
export function compactInsetPlacement(
  bounds: IWorldBounds,
  host?: { readonly width: number; readonly height: number },
  phaseBandWidth: number = COMPACT_PHASE_BAND_WIDTH,
): ICompactInsetPlacement | null {
  if (!host || host.width <= 0 || host.height <= 0) {
    return {
      left: COMPACT_INSET_LEFT,
      top: COMPACT_INSET_TOP,
      frame: fitBoardInBox(bounds, COMPACT_INSET_BOX),
      belowPhase: false,
    };
  }
  const box = insetBox(host.width);
  if (box.width < COMPACT_INSET_MIN_WIDTH) return null;
  const frame = fitBoardInBox(bounds, box);

  // Must also stay clear of the right rail on any host.
  const rightLimit = host.width - COMPACT_RAIL_WIDTH - COMPACT_INSET_GAP;
  if (COMPACT_INSET_LEFT + frame.width > rightLimit) return null;

  const phaseLeft = host.width / 2 - phaseBandWidth / 2;
  const belowPhase =
    COMPACT_INSET_LEFT + frame.width + COMPACT_INSET_GAP > phaseLeft;
  const top = belowPhase
    ? COMPACT_INSET_TOP + COMPACT_PHASE_BAND_HEIGHT + COMPACT_INSET_GAP
    : COMPACT_INSET_TOP;
  if (top + frame.height > host.height * MINIMAP_HOST_FRACTION.height) {
    return null;
  }
  return { left: COMPACT_INSET_LEFT, top, frame, belowPhase };
}
