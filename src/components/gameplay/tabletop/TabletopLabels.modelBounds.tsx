/**
 * Silhouette box of a tabletop miniature for tag placement, measured from
 * the same geometry and vertex projection as the painted figure.
 *
 * The box is the union over all six headings and every torso twist, so a tag
 * never jumps when the unit turns. Results are cached per (profile, kit,
 * archetype, weight, posture); only fog-visible tokens reach this module.
 */
import type { IUnitToken } from '@/types/gameplay';

import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { TokenUnitType } from '@/types/gameplay';

import type { IMechPart } from './mechKitParts';

import { proneTagBounds } from '../UnitToken/TokenStatusMarkers';
import {
  DEFAULT_LABEL_MODEL_BOUNDS,
  type ILabelModelBounds,
} from './labelLayout';
import { MechPosture, measureMechModelBounds } from './mechMesh';
import { tabletopWedge } from './TabletopMech.base';
import { MINIATURE_KEYLINE, tabletopMiniature } from './tabletopMiniature';

const KEYLINE_HALF = MINIATURE_KEYLINE / 2;
const equippedBounds = new WeakMap<
  readonly IMechPart[],
  Map<MechPosture, ILabelModelBounds>
>();

function measure(
  parts: readonly IMechPart[],
  posture: MechPosture,
): ILabelModelBounds {
  let top = 0;
  let bottom = 0;
  let halfWidth = 0;
  // The six whole-body turns already include each possible orientation of
  // each part. A twist pairs one of those upper poses with another lower one.
  // Grounding happens before yaw, so the union is unchanged by these pairings.
  for (let headingSteps = 0; headingSteps < 6; headingSteps += 1) {
    const bounds = measureMechModelBounds(
      parts,
      { headingSteps, twistSteps: 0, posture },
      projectTabletopVertex,
    );
    if (!Number.isFinite(bounds.minY)) continue;
    top = Math.min(top, bounds.minY);
    bottom = Math.max(bottom, bounds.maxY);
    halfWidth = Math.max(halfWidth, -bounds.minX, bounds.maxX);
  }
  return {
    top: top - KEYLINE_HALF,
    bottom: bottom + KEYLINE_HALF,
    halfWidth: halfWidth + KEYLINE_HALF,
  };
}

/** Silhouette box for a visible token; without an artist miniature, uses
 * the clean tactical-base headroom box instead of a blocky procedural robot. */
export function tabletopLabelModelBounds(
  token: IUnitToken,
  rotationStep: number,
  fitted?: readonly IMechPart[],
  scale = 1,
): ILabelModelBounds {
  const bounds = figureBounds(token, rotationStep, fitted);
  if (!token.isProne || token.isDestroyed) return bounds;
  // The Prone tag belongs to the unit: no name may cover it.
  const tag = proneTagBounds(scale);
  return {
    top: Math.min(bounds.top, tag.top),
    bottom: bounds.bottom,
    halfWidth: Math.max(bounds.halfWidth, tag.halfWidth),
  };
}

function figureBounds(
  token: IUnitToken,
  rotationStep: number,
  fitted?: readonly IMechPart[],
): ILabelModelBounds {
  if (token.unitType !== TokenUnitType.Mech) return DEFAULT_LABEL_MODEL_BOUNDS;
  const { posture, radius } = tabletopMiniature(token);
  let bounds: ILabelModelBounds | undefined;
  if (fitted) {
    let byPosture = equippedBounds.get(fitted);
    if (!byPosture) {
      byPosture = new Map();
      equippedBounds.set(fitted, byPosture);
    }
    bounds = byPosture.get(posture);
    if (!bounds) {
      bounds = measure(fitted, posture);
      byPosture.set(posture, bounds);
    }
  } else {
    const projectedBack = projectTabletopVertex(0, -radius, 4, 0).y;
    bounds = {
      top: Math.min(projectedBack - KEYLINE_HALF, -radius * 0.72),
      bottom: projectTabletopVertex(0, radius, 0, 0).y + 4,
      halfWidth: radius + 1.2,
    };
  }
  // Reserve the plinth and the actual heading dart too. Neither should
  // disappear underneath its own plate or a neighbour's offset chip.
  const wedge = token.isDestroyed
    ? []
    : tabletopWedge(radius, rotationStep + token.facing);
  return {
    top: Math.min(bounds.top, ...wedge.map((p) => p.y - 1)),
    bottom: Math.max(
      bounds.bottom,
      projectTabletopVertex(0, radius, 0, 0).y + 4,
      ...wedge.map((p) => p.y + 1),
    ),
    halfWidth: Math.max(
      bounds.halfWidth,
      radius + 1.2,
      ...wedge.map((p) => Math.abs(p.x) + 1),
    ),
  };
}
