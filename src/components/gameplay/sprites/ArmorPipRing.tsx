/**
 * ArmorPipRing — renders the 6/8 armor-pip dots around a mech sprite.
 *
 * Layout choice by archetype:
 *   - humanoid / lam: 8 pip groups → Head, CT, LT, RT, LA, RA, LL, RL
 *     arranged clockwise from the head around the silhouette.
 *   - quad:           6 pip groups → Head, CT, Front-Left, Front-Right,
 *                      Rear-Left, Rear-Right.
 *
 * The pips ride a hexagonal track inside the unit's own flat-top hex, and the
 * vertical axis stays clear: the side marker owns 12 o'clock and the
 * designation owns 6 o'clock, so the head sits at 1 and the centre torso at 7.
 *
 * Each pip group is ONE dot; state controls fill/outline/pattern. This
 * keeps the ring legible at 80% hex diameter (~64px total) where 3 sub-
 * pips per location would smear into a blur.
 *
 * Colorblind rule: `structure` state adds a diagonal stripe pattern so
 * it is distinguishable from `partial` (yellow) by shape as well as hue,
 * matching the accessibility requirement.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Armor Pip Damage Overlay
 */

import React from 'react';

import type {
  ArmorPipState,
  BipedPipLocation,
  PipLocationState,
  QuadPipLocation,
} from '@/types/gameplay';

import {
  MECH_HEX_INRADIUS_IN_VIEWBOX,
  MECH_SPRITE_VIEWBOX_SCALE,
} from './spriteGeometry';

// =============================================================================
// Geometry — pip positions (in viewBox units, centered on sprite)
// =============================================================================

/** Pip dot radius — two-ish pixels at hex scale, readable at zoom 1.0. */
const PIP_RADIUS = 7;

/** Outline width of a destroyed pip — the widest stroke any pip paints. */
const DESTROYED_PIP_STROKE_WIDTH = 2.5;

/**
 * Gap between a pip's painted edge and its hex edge (~1.3 map units at zoom
 * 1.0), so pips of units in adjacent hexes never touch across the shared edge.
 */
const PIP_HEX_EDGE_CLEARANCE = 4;

/**
 * Inradius of the hexagonal pip track (≈96 viewBox units): the unit's hex
 * inradius less the widest painted pip and the edge clearance. It stays
 * outside the silhouette, which is padded to ~90 units from the centre.
 */
const PIP_TRACK_INRADIUS =
  MECH_HEX_INRADIUS_IN_VIEWBOX -
  PIP_RADIUS -
  DESTROYED_PIP_STROKE_WIDTH / 2 -
  PIP_HEX_EDGE_CLEARANCE;

/**
 * Point on the pip track at a clock bearing in degrees (0 = 12 o'clock,
 * clockwise), in viewBox units centred on the sprite. The track is concentric
 * with the flat-top hex: edge midpoints lie at 0°, 60°, … and corners at
 * 30°, 90°, … sit further out, so every pip keeps the same clearance to its
 * nearest edge.
 */
function onPipTrack(clockDeg: number): { x: number; y: number } {
  const offEdgeNormalDeg = ((((clockDeg + 30) % 60) + 60) % 60) - 30;
  const distance =
    PIP_TRACK_INRADIUS / Math.cos((offEdgeNormalDeg * Math.PI) / 180);
  const rad = (clockDeg * Math.PI) / 180;
  return { x: distance * Math.sin(rad), y: -distance * Math.cos(rad) };
}

/**
 * Biped pip positions, clockwise from the head. Limbs and torsos are mirrored
 * pairs at 2/10, 3/9 and 4/8 o'clock; the head (1 o'clock) and centre torso
 * (7 o'clock) step off the vertical axis to clear the side marker and the
 * designation. The ring's <g> scales these viewBox units to token-local units
 * by `MECH_SPRITE_VIEWBOX_SCALE`.
 */
const BIPED_POSITIONS: Readonly<
  Record<BipedPipLocation, { x: number; y: number }>
> = {
  head: onPipTrack(30), // 1
  rightArm: onPipTrack(60), // 2
  rightTorso: onPipTrack(90), // 3
  rightLeg: onPipTrack(120), // 4
  centerTorso: onPipTrack(210), // 7
  leftLeg: onPipTrack(240), // 8
  leftTorso: onPipTrack(270), // 9
  leftArm: onPipTrack(300), // 10
};

/**
 * Quad pip positions: the biped head/CT slots, with the front legs in the
 * arm slots (2/10) and the rear legs in the leg slots (4/8).
 */
const QUAD_POSITIONS: Readonly<
  Record<QuadPipLocation, { x: number; y: number }>
> = {
  head: BIPED_POSITIONS.head, // 1
  frontRightLeg: BIPED_POSITIONS.rightArm, // 2
  rearRightLeg: BIPED_POSITIONS.rightLeg, // 4
  centerTorso: BIPED_POSITIONS.centerTorso, // 7
  rearLeftLeg: BIPED_POSITIONS.leftLeg, // 8
  frontLeftLeg: BIPED_POSITIONS.leftArm, // 10
};

// =============================================================================
// State → visual mapping
// =============================================================================

/**
 * Pip fill color by state. Colors are accessibility-considered:
 *   full      → green  (damage-free)
 *   partial   → yellow (armor breached but holding)
 *   structure → orange (internals exposed)
 *   destroyed → red outline only, no fill
 *   missing   → not rendered
 *
 * Colors intentionally chosen for contrast against a grey-tinted sprite
 * background; the stripe pattern on `structure` adds a shape cue.
 */
const PIP_FILL: Record<
  Exclude<PipLocationState, 'destroyed' | 'missing'>,
  string
> = {
  full: '#16a34a',
  partial: '#facc15',
  structure: '#f97316',
};

/**
 * Shared stable ID for the stripe pattern. We expose it as a function so
 * callers with multiple rings on the same map each get a uniquely-scoped
 * pattern and SVG <defs> stacking never collides.
 */
function stripePatternId(keySuffix: string): string {
  return `armor-pip-stripe-${keySuffix}`;
}

// =============================================================================
// Component
// =============================================================================

export interface ArmorPipRingProps {
  /**
   * Per-location armor state for this unit. When omitted the ring assumes
   * every location is `full` — useful before the gameplay store wires
   * real armor projection in.
   */
  readonly state?: ArmorPipState;
  /**
   * Current map zoom level. Below 0.6 the ring simplifies (still shows a
   * single dot per location but suppresses stripes). Below 0.35 the ring
   * is hidden entirely (too small to read).
   */
  readonly zoom?: number;
  /**
   * Unique suffix for the SVG pattern def — typically the unit id. Keeps
   * multiple rings on the same map from stomping each other's <pattern>.
   */
  readonly patternKey: string;
}

/**
 * Render a ring of small pip dots, one per hit location.
 *
 * Returns `null` when `zoom < 0.35` — the ring is too small to read, and
 * the spec says "ring rendering SHALL be suppressed entirely below zoom
 * 0.35x".
 */
export const ArmorPipRing = React.memo(function ArmorPipRing({
  state,
  zoom = 1,
  patternKey,
}: ArmorPipRingProps): React.ReactElement | null {
  if (zoom < 0.35) return null;

  // Low-zoom simplification: hide the stripe pattern since it won't read.
  // We still render the dots themselves per spec "each location SHALL
  // collapse to a single aggregate dot" — our layout is already one dot
  // per location, so the only simplification is dropping the stripe.
  const simplified = zoom < 0.6;

  const locations = resolveLocations(state);
  const stripeId = stripePatternId(patternKey);

  // Pip geometry is authored in sprite-viewBox units; map it to token-local
  // units with the same factor the silhouette uses so the ring hugs its unit.
  return (
    <g
      data-testid="armor-pip-ring"
      aria-hidden="true"
      pointerEvents="none"
      transform={`scale(${MECH_SPRITE_VIEWBOX_SCALE})`}
    >
      {/* <defs> scope is local to this <g> — pattern fill resolves via url(#id). */}
      {!simplified && (
        <defs>
          <pattern
            id={stripeId}
            patternUnits="userSpaceOnUse"
            width="4"
            height="4"
            patternTransform="rotate(45)"
          >
            <rect width="4" height="4" fill={PIP_FILL.structure} />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="4"
              stroke="#7c2d12"
              strokeWidth="2"
            />
          </pattern>
        </defs>
      )}

      {locations.map(({ name, pos, pipState }) => (
        <PipDot
          key={name}
          location={name}
          cx={pos.x}
          cy={pos.y}
          state={pipState}
          stripeId={stripeId}
          simplified={simplified}
        />
      ))}
    </g>
  );
});

// =============================================================================
// Internals — location resolution + single pip primitive
// =============================================================================

interface ResolvedPip {
  readonly name: string;
  readonly pos: { x: number; y: number };
  readonly pipState: PipLocationState;
}

/**
 * Project the optional `ArmorPipState` into an ordered list of pips. When
 * no state is provided, every biped location renders as `full`.
 */
function resolveLocations(state: ArmorPipState | undefined): ResolvedPip[] {
  if (!state) {
    return Object.entries(BIPED_POSITIONS).map(([name, pos]) => ({
      name,
      pos,
      pipState: 'full' as const,
    }));
  }
  if (state.archetype === 'quad') {
    return Object.entries(QUAD_POSITIONS)
      .map(([name, pos]) => {
        const s = state.locations[name as QuadPipLocation];
        return { name, pos, pipState: s };
      })
      .filter((p) => p.pipState !== 'missing');
  }
  // humanoid + lam both use the biped layout.
  return Object.entries(BIPED_POSITIONS)
    .map(([name, pos]) => {
      const s = state.locations[name as BipedPipLocation];
      return { name, pos, pipState: s };
    })
    .filter((p) => p.pipState !== 'missing');
}

interface PipDotProps {
  readonly location: string;
  readonly cx: number;
  readonly cy: number;
  readonly state: PipLocationState;
  readonly stripeId: string;
  readonly simplified: boolean;
}

/**
 * One pip dot. `destroyed` renders as an outline-only circle with a red
 * stroke — no fill — so the location reads as "gone" even at small sizes.
 */
function PipDot({
  location,
  cx,
  cy,
  state,
  stripeId,
  simplified,
}: PipDotProps): React.ReactElement | null {
  if (state === 'missing') return null;

  if (state === 'destroyed') {
    return (
      <circle
        cx={cx}
        cy={cy}
        r={PIP_RADIUS}
        fill="none"
        stroke="#dc2626"
        strokeWidth={DESTROYED_PIP_STROKE_WIDTH}
        data-pip-location={location}
        data-pip-state="destroyed"
      />
    );
  }

  // `structure` uses a stripe pattern for colorblind distinction — unless
  // we're in simplified (low-zoom) mode, where we just use the flat orange.
  const fill =
    state === 'structure' && !simplified
      ? `url(#${stripeId})`
      : PIP_FILL[state as 'full' | 'partial' | 'structure'];

  return (
    <circle
      cx={cx}
      cy={cy}
      r={PIP_RADIUS}
      fill={fill}
      stroke="#1e293b"
      strokeWidth={1}
      data-pip-location={location}
      data-pip-state={state}
    />
  );
}
