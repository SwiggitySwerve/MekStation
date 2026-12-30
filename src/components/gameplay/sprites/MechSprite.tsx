/**
 * MechSprite — renders a homemade top-down mech miniature for a unit token.
 *
 * Responsibilities (per tasks 3, 4, 7, 8 of add-mech-silhouette-sprite-set):
 *   - Resolve the archetype × weight bucket via `selectSprite`, then draw the
 *     matching `MechMiniature` (silhouette family by weight, or by chassis
 *     family when the display name names one)
 *   - Apply a side-derived tint via CSS `color` (silhouettes fill with
 *     `currentColor`)
 *   - Rotate the sprite by `facing * 60deg` about its center
 *   - Smoothly animate facing changes over 150ms ease-out, snapping instantly
 *     when the player prefers reduced motion (system or app setting)
 *   - Render a selection ring when the unit is selected
 *   - Overlay a colorblind-safe shape marker (circle/diamond) keyed
 *     by side so adjacent opponents are distinguishable without color
 *
 * Shape of rendered output: this component emits SVG children (a `<g>` with
 * the silhouette plus optional selection ring and shape overlay). It is
 * meant to be composed inside the parent hex-cell `<g transform="translate"/>`.
 */

import React from 'react';

import type { IMechToken } from '@/types/gameplay';

import { MECH_SPRITE_DIAMETER } from '@/constants/hexMap';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { hex6ToRotationDeg } from '@/lib/battle-session/facingRules';
import { GameSide } from '@/types/gameplay';
import { selectSprite } from '@/utils/sprites/spriteSelector';

import { useSideLook } from '../battleSidesContext';
import { freeForAllName, sideColor, type ISideLook } from '../sideLook';
import { SideSymbol } from '../SideSymbol';
import { MechMiniature, miniatureLayout } from './MechMiniature';
import {
  miniaturePalette,
  resolveMiniatureProfile,
} from './mechMiniatureProfiles';
import { MECH_SPRITE_VIEWBOX_SCALE } from './spriteGeometry';

// =============================================================================
// Constants
// =============================================================================

/**
 * Ring radius when the sprite is selected. A bit larger than the sprite
 * half-diameter so the ring sits clear of the silhouette's outline.
 */
const SELECTION_RING_RADIUS = MECH_SPRITE_DIAMETER * 0.62;

/** Shape-overlay marker size (diameter in SVG user units). */
const SHAPE_OVERLAY_SIZE = 10;

/**
 * Side → tint color. Tinted via CSS `color` → `currentColor` fills in SVG.
 * Matches HEX_COLORS but kept local so the sprite palette can diverge
 * from the original flat-disc marker palette without forcing other callers
 * to re-theme.
 *
 * @why Sides three to eight take their hue from `sideLook`.
 */
function sideTint(side: GameSide): string {
  return sideColor(side, '#3b82f6', '#ef4444'); // blue, red
}

// =============================================================================
// Side shape overlay (colorblind safety)
// =============================================================================

interface SideShapeProps {
  readonly side: GameSide;
  readonly look: ISideLook;
  readonly tint: string;
}

function SideShape({ side, look, tint }: SideShapeProps): React.ReactElement {
  const { tone } = look;
  const cy = -MECH_SPRITE_DIAMETER * 0.46;
  const commonProps = {
    fill: tint,
    stroke: '#0f172a',
    strokeWidth: 1,
    'data-testid': `sprite-side-shape-${side}`,
    'aria-hidden': true,
    pointerEvents: 'none' as const,
  };
  return (
    <>
      <SideSymbol
        tone={tone}
        cx={0}
        cy={cy}
        r={SHAPE_OVERLAY_SIZE * (tone === 'side' ? 0.65 : 0.5)}
        {...commonProps}
      />
      {tone === 'side' && (
        <text
          x={0}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={SHAPE_OVERLAY_SIZE * 0.9}
          fontWeight={700}
          fill="#0f172a"
          aria-hidden="true"
          pointerEvents="none"
        >
          {freeForAllName(side).charAt(0)}
        </text>
      )}
    </>
  );
}

// =============================================================================
// Component
// =============================================================================

export interface MechSpriteProps {
  /**
   * The token being rendered. `weightClass`, `chassisArchetype`, `isQuad`,
   * and `isLAM` feed the sprite selector; absent values default to
   * humanoid-medium.
   */
  readonly token: Pick<
    IMechToken,
    | 'weightClass'
    | 'chassisArchetype'
    | 'isQuad'
    | 'isLAM'
    | 'facing'
    | 'side'
    | 'isDestroyed'
  > &
    Partial<Pick<IMechToken, 'name'>>;
  /** Whether the unit is currently selected — drives the ring. */
  readonly isSelected?: boolean;
}

/**
 * Render a mech silhouette token with facing rotation, side tint and selection
 * ring.
 *
 * Layout contract: emits an SVG fragment assuming the parent has already
 * translated to the hex center. All internal coordinates are viewBox-local
 * and centered at (0, 0).
 */
export const MechSprite = React.memo(function MechSprite({
  token,
  isSelected = false,
}: MechSpriteProps): React.ReactElement {
  const bundle = selectSprite({
    weightClass: token.weightClass,
    chassisArchetype: token.chassisArchetype,
    isQuad: token.isQuad,
    isLAM: token.isLAM,
  });

  const rotationDeg = hex6ToRotationDeg(token.facing);
  const reducedMotion = usePrefersReducedMotion();

  // CSS transition — the <g> that holds the silhouette rotates; animation
  // is disabled when reduced motion is requested (spec scenario "Facing
  // change animates" + "prefers-reduced-motion users SHALL see an instant
  // snap").
  const rotateTransform = `rotate(${rotationDeg})`;
  const rotateStyle: React.CSSProperties = {
    transformBox: 'fill-box',
    transformOrigin: 'center',
    transition: reducedMotion ? 'none' : 'transform 150ms ease-out',
  };

  const look = useSideLook(token.side);
  const { paint } = look;
  const tint = token.isDestroyed ? '#6b7280' : sideTint(paint);

  const profile = resolveMiniatureProfile({
    name: token.name,
    weight: bundle.weight,
    archetype: bundle.archetype,
  });
  const palette = miniaturePalette({
    side: paint,
    isDestroyed: Boolean(token.isDestroyed),
  });
  const { span } = miniatureLayout(bundle.archetype, bundle.weight, profile);

  return (
    <g
      data-testid="mech-sprite"
      data-sprite-id={bundle.spriteId}
      data-facing={token.facing}
    >
      {/* Selection ring — painted BEHIND the silhouette so it reads as a halo. */}
      {isSelected && (
        <circle
          data-testid="mech-sprite-selection-ring"
          r={SELECTION_RING_RADIUS}
          fill="none"
          stroke="#fbbf24"
          strokeWidth={3}
          pointerEvents="none"
          aria-hidden="true"
        />
      )}

      {/* Rotating silhouette group. Anchor is sprite center (0,0). */}
      <g
        data-testid="mech-sprite-rotator"
        data-rotation-deg={rotationDeg}
        data-reduced-motion={reducedMotion ? 'true' : 'false'}
        transform={rotateTransform}
        style={rotateStyle}
      >
        <g
          data-testid="mech-sprite-body"
          data-archetype={bundle.archetype}
          data-weight={bundle.weight}
          data-mini-profile={profile}
          data-mini-span={span}
          // The miniature is drawn in the 200×200 sprite viewBox with center at
          // (100,100). Translate so center is at (0,0), then scale to target
          // diameter.
          transform={`translate(${-MECH_SPRITE_DIAMETER / 2}, ${-MECH_SPRITE_DIAMETER / 2}) scale(${MECH_SPRITE_VIEWBOX_SCALE})`}
          style={{ color: tint }}
        >
          <MechMiniature
            archetype={bundle.archetype}
            weight={bundle.weight}
            profile={profile}
            palette={palette}
            rotationDeg={rotationDeg}
          />
        </g>
      </g>

      {/* Colorblind-safe shape overlay. Lives ABOVE the rotator so it does
          NOT rotate with the sprite — it is a side cue, not a facing cue. */}
      <SideShape side={token.side} look={look} tint={tint} />
    </g>
  );
});
