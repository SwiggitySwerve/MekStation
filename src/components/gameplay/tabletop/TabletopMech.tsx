/**
 * A fitted miniature or its procedural fallback, inside the existing SVG
 * token group so the wrapper keeps clicks, tweens and overlays.
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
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
import {
  RAISED_ART_HIT_PROXY_TEST_ID,
  raisedArtYieldClipPath,
  useRaisedArtCover,
} from '@/components/gameplay/HexMapDisplay/HexMapDisplay.raisedArtHitPriority';
import {
  useTabletopSpacing,
  useTabletopScale,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { miniaturePalette } from '@/components/gameplay/sprites/mechMiniatureProfiles';
import { GameSide } from '@/types/gameplay';

import { useBattleMiniatures } from '../battleMiniatures/BattleMiniatures';
import { miniaturePose } from '../battleMiniatures/pose';
import { buildMechModel } from './mechKit';
import { projectMechModel } from './mechMesh';
import { mechMaterialPalette, sculptPalette } from './mechPalette';
import {
  MiniatureImage,
  useMiniatureImage,
} from './miniatureRendering/miniatureImage';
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
  const covers = useRaisedArtCover();
  const yields = covers.length > 0;
  const paintedHits = yields ? 'none' : undefined;

  const shift = useTabletopSpacing().get(token.unitId) ?? 0;
  const { profile, kit, archetype, scale, posture, radius } = tabletopMiniature(
    token,
    destroyed,
  );
  const { headingSteps: facing, twistSteps: twist } = miniaturePose(
    token,
    posture,
  );
  const headingSteps = cameraSteps + facing;
  const fitted = useBattleMiniatures().get(token.unitId);
  const zoom = useTabletopScale();
  const team = miniaturePalette({
    side: token.side,
    isDestroyed: destroyed,
    hasTintOverride: false,
  });

  const palette = React.useMemo(() => mechMaterialPalette(team), [team]);
  const image = useMiniatureImage(
    fitted?.parts,
    { headingSteps, twistSteps: twist, posture },
    fitted ? sculptPalette(token.side, destroyed) : palette,
    projectTabletopVertex,
    zoom > 2.5 ? 5 : zoom > 1.15 ? 3 : 2,
  );
  const mesh = React.useMemo(
    () =>
      image
        ? { outline: image.outline, faces: [] }
        : projectMechModel(
            buildMechModel({ profile, kit, archetype, scale }),
            { headingSteps, twistSteps: twist, posture },
            palette,
            projectTabletopVertex,
          ),
    [
      image,
      profile,
      kit,
      archetype,
      scale,
      headingSteps,
      twist,
      posture,
      palette,
    ],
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
      <g
        data-testid="tabletop-mech-model"
        data-miniature-asset={image ? fitted?.parts[0]?.assetId : undefined}
      >
        <path
          d={mesh.outline}
          fill={team.keyline}
          stroke={team.keyline}
          strokeWidth={MINIATURE_KEYLINE}
          strokeLinejoin="round"
          pointerEvents={paintedHits}
        />
        {image && <MiniatureImage image={image} />}
        {mesh.faces.map((face, i) => (
          <path
            key={`${face.partId}-${i}`}
            d={face.d}
            fill={face.fill}
            stroke={face.fill}
            strokeWidth={0.35}
            strokeLinejoin="round"
            pointerEvents={paintedHits}
          />
        ))}
        {yields && (
          <>
            <clipPath id={`${clipId}-yield`} clipPathUnits="userSpaceOnUse">
              <path d={raisedArtYieldClipPath(covers)} clipRule="evenodd" />
            </clipPath>
            <path
              data-testid={RAISED_ART_HIT_PROXY_TEST_ID}
              d={mesh.outline}
              fill="transparent"
              pointerEvents="fill"
              clipPath={`url(#${clipId}-yield)`}
              aria-hidden="true"
            />
          </>
        )}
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
