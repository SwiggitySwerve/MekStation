/**
 * TabletopMech — an original, chunky faceted robot for the tabletop map.
 * Bevelled kit parts rotate with the unit's heading and the camera, are
 * projected through the shared tabletop projector, culled, depth-sorted and
 * shaded on the CPU, and drawn as plain SVG inside the unit's existing
 * token group so the wrapper keeps clicks, tweens and overlays.
 *
 * Everything here sits under `projection.upright`, so it is screen-aligned
 * at the unit's lifted centre. Fogged contacts get a neutral base only.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 *        §Side Tint and Selection Ring
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import React from 'react';

import type { ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import type { IMechToken } from '@/types/gameplay';

import {
  isTokenVisibleToViewer,
  viewerKnownTokenPosition,
} from '@/components/gameplay/fogVisibility';
import { useTabletopSpacing } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { miniaturePalette } from '@/components/gameplay/sprites/mechMiniatureProfiles';
import { GameSide } from '@/types/gameplay';

import { buildMechModel } from './mechKit';
import { MechPosture, projectMechModel } from './mechMesh';
import { mechMaterialPalette } from './mechPalette';
import {
  TabletopBaseShape,
  TabletopMechBase,
  tabletopWedge,
} from './TabletopMech.base';
import {
  BASE_RADIUS,
  MINIATURE_KEYLINE,
  tabletopMiniature,
} from './tabletopMiniature';
import { miniatureTransform } from './tabletopSpacing';

export interface ITabletopMechProps {
  readonly token: IMechToken;
  readonly projection: ITabletopProjection;
  readonly destroyed: boolean;
}

const NEUTRAL_RIM = '#94a3b8';
const NEUTRAL_FILL = '#1f2530';

/** Signed shortest turn from `from` to `to`, in (-3, 3] steps. */
function twistSteps(from: number, to: number): number {
  const d = (((to - from) % 6) + 6) % 6;
  return d > 3 ? d - 6 : d;
}

function clipIdFor(unitId: string, reactId: string): string {
  return `tabletop-mech-clip-${`${unitId}-${reactId}`.replace(/[^A-Za-z0-9_-]/g, '_')}`;
}

export const TabletopMech = React.memo(function TabletopMech({
  token,
  projection,
  destroyed,
}: ITabletopMechProps): React.ReactElement | null {
  const clipId = clipIdFor(token.unitId, React.useId());
  const position = viewerKnownTokenPosition(token);
  if (!position) return null;
  const clearance = projection.baseClearance(position);
  const cameraSteps = projection.rotationStep;
  if (!isTokenVisibleToViewer(token)) {
    return (
      <g
        data-testid="tabletop-mech"
        data-fog="neutral"
        transform={projection.upright}
      >
        <TabletopMechBase
          clipId={clipId}
          clearance={clearance}
          radius={BASE_RADIUS}
          shape={TabletopBaseShape.Round}
          cameraSteps={cameraSteps}
          rim={NEUTRAL_RIM}
          fill={NEUTRAL_FILL}
          keyline={NEUTRAL_FILL}
          selected={false}
          neutral
        />
      </g>
    );
  }

  return (
    <VisibleMiniature
      token={token}
      projection={projection}
      destroyed={destroyed}
      clipId={clipId}
      clearance={clearance}
    />
  );
});

function VisibleMiniature({
  token,
  projection,
  destroyed,
  clipId,
  clearance,
}: ITabletopMechProps & {
  readonly clipId: string;
  readonly clearance: number;
}): React.ReactElement {
  const cameraSteps = projection.rotationStep;

  const shift = useTabletopSpacing().get(token.unitId) ?? 0;
  const { profile, kit, archetype, scale, posture, radius } = tabletopMiniature(
    token,
    destroyed,
  );
  const facing = Number(token.facing);
  const headingSteps = cameraSteps + facing;
  const twist =
    posture === MechPosture.Standing && token.secondaryFacing !== undefined
      ? twistSteps(facing, Number(token.secondaryFacing))
      : 0;
  const team = miniaturePalette({
    side: token.side,
    isDestroyed: destroyed,
    hasTintOverride: false,
  });

  const mesh = React.useMemo(
    () =>
      projectMechModel(
        buildMechModel({
          profile,
          kit,
          archetype,
          scale,
        }),
        { headingSteps, twistSteps: twist, posture },
        mechMaterialPalette(team),
        projectTabletopVertex,
      ),
    [profile, kit, archetype, scale, headingSteps, twist, posture, team],
  );

  return (
    <g
      data-testid="tabletop-mech"
      data-profile={profile}
      data-kit={kit}
      data-posture={posture}
      data-heading-steps={headingSteps}
      transform={miniatureTransform(projection, shift)}
    >
      <TabletopMechBase
        clipId={clipId}
        clearance={clearance}
        radius={radius}
        shape={
          token.side === GameSide.Opponent
            ? TabletopBaseShape.Hex
            : TabletopBaseShape.Round
        }
        cameraSteps={cameraSteps}
        rim={team.accent}
        fill={team.base}
        keyline={team.keyline}
        selected={token.isSelected}
      />
      <g data-testid="tabletop-mech-model">
        <path
          d={mesh.outline}
          fill={team.keyline}
          stroke={team.keyline}
          strokeWidth={MINIATURE_KEYLINE}
          strokeLinejoin="round"
        />
        {mesh.faces.map((face, i) => (
          <path
            key={`${face.partId}-${i}`}
            d={face.d}
            fill={face.fill}
            stroke={face.fill}
            strokeWidth={0.35}
            strokeLinejoin="round"
          />
        ))}
      </g>
      {!destroyed && (
        <polygon
          data-testid="tabletop-mech-wedge"
          points={tabletopWedge(radius, headingSteps, { clearance, shift })
            .map(({ x, y }) => `${x},${y}`)
            .join(' ')}
          fill={team.accent}
          stroke={team.keyline}
          strokeWidth={1.7}
          strokeLinejoin="round"
          pointerEvents="none"
          aria-hidden="true"
        />
      )}
    </g>
  );
}
