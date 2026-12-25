/**
 * A fitted miniature or its procedural fallback, inside the existing SVG
 * token group so the wrapper keeps clicks, tweens and overlays.
 *
 * Everything here sits under `projection.upright`, so it is screen-aligned
 * at the unit's lifted centre. Fogged contacts get a neutral base only.
 *
 *        §Homemade Silhouette Sprite Catalog
 *        §Side Tint and Selection Ring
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
  useHexPlaces,
  useTabletopSpacing,
  useTabletopScale,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { isExtraSide } from '@/components/gameplay/sideLook';
import { miniaturePalette } from '@/components/gameplay/sprites/mechMiniatureProfiles';
import { GameSide } from '@/types/gameplay';

import { useBattleMiniatures } from '../battleMiniatures/BattleMiniatures';
import { miniaturePose } from '../battleMiniatures/pose';
import { FrontMarker } from '../UnitToken/FrontMarker';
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

/** Crisp non-miniature tactical chevron projected onto the plinth when no
 * artist model is loaded, pointing where the front marker points. Never draws a blocky procedural robot. */
function tacticalMarkerPath(radius: number, headingSteps: number): string {
  const tip = projectTabletopVertex(0, -radius * 0.62, 4, headingSteps);
  const left = projectTabletopVertex(
    -radius * 0.44,
    radius * 0.34,
    4,
    headingSteps,
  );
  const notch = projectTabletopVertex(0, radius * 0.12, 4, headingSteps);
  const right = projectTabletopVertex(
    radius * 0.44,
    radius * 0.34,
    4,
    headingSteps,
  );
  const pt = (p: { x: number; y: number }) =>
    `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  return `M${pt(tip)} L${pt(right)} L${pt(notch)} L${pt(left)} Z`;
}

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

  const spacing = useTabletopSpacing().get(token.unitId) ?? 0;
  // The whole token already stands at its place in a shared hex.
  const shift = useHexPlaces().has(token.unitId) ? 0 : spacing;
  const { profile, kit, posture, radius } = tabletopMiniature(token, destroyed);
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
  const outline = React.useMemo(
    () => (image ? image.outline : tacticalMarkerPath(radius, headingSteps)),
    [image, radius, headingSteps],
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
          isExtraSide(token.side)
            ? TabletopBaseShape.Square
            : token.side === GameSide.Opponent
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
        data-tactical-marker={image ? undefined : 'true'}
      >
        <path
          d={outline}
          fill={image ? team.keyline : team.accent}
          stroke={team.keyline}
          strokeWidth={image ? MINIATURE_KEYLINE : 1.6}
          strokeLinejoin="round"
          pointerEvents={paintedHits}
        />
        {image && <MiniatureImage image={image} />}
        {yields && (
          <>
            <clipPath id={`${clipId}-yield`} clipPathUnits="userSpaceOnUse">
              <path d={raisedArtYieldClipPath(covers)} clipRule="evenodd" />
            </clipPath>
            <path
              data-testid={RAISED_ART_HIT_PROXY_TEST_ID}
              d={outline}
              fill="transparent"
              pointerEvents="fill"
              clipPath={`url(#${clipId}-yield)`}
              aria-hidden="true"
            />
          </>
        )}
      </g>
      {!destroyed && (
        <FrontMarker
          testId="tabletop-mech-wedge"
          points={tabletopWedge(radius, headingSteps, { clearance, shift })
            .map(({ x, y }) => `${x},${y}`)
            .join(' ')}
          fill={team.accent}
          outline={team.keyline}
        />
      )}
    </g>
  );
}
