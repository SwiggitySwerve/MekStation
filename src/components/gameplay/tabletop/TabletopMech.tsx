/**
 * A fitted miniature, or a flat tactical marker while there is none, inside
 * the existing SVG token group so the wrapper keeps clicks, tweens and overlays.
 *
 * Everything here sits under `projection.upright`, so it is screen-aligned
 * at the unit's lifted centre. Fogged contacts get a neutral base only.
 *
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
  standsOnPoint,
  TABLETOP_DEPTH,
} from '@/components/gameplay/HexMapDisplay/projection';
import {
  useTabletopOccupied,
  useTabletopScale,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { miniaturePalette } from '@/components/gameplay/sprites/mechMiniatureProfiles';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { useBattleMiniatures } from '../battleMiniatures/BattleMiniatures';
import { miniaturePose } from '../battleMiniatures/pose';
import { useSideLook } from '../battleSidesContext';
import { FrontMarker } from '../UnitToken/FrontMarker';
import { sculptPalette } from './mechPalette';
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
          halves={projection.halfClearances(position)}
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

  const { profile, kit, posture, radius } = tabletopMiniature(token, destroyed);
  const { headingSteps: facing, twistSteps: twist } = miniaturePose(
    token,
    posture,
  );
  const headingSteps = cameraSteps + facing;
  const occupied = useTabletopOccupied();
  const shown = headingSteps % 6;
  const facesForegroundUnit =
    shown > 2 &&
    shown < 4 &&
    occupied.has(coordToKey(hexNeighbors(token.position)[facing % 6]));
  const fitted = useBattleMiniatures().get(token.unitId);
  const zoom = useTabletopScale();
  const { paint, tone } = useSideLook(token.side);
  const team = miniaturePalette({
    side: paint,
    isDestroyed: destroyed,
  });

  const image = useMiniatureImage(
    fitted?.parts,
    { headingSteps, twistSteps: twist, posture },
    // The fitted palette already follows the viewer. A destruction event can
    // precede the fitted model's next token snapshot.
    destroyed || !fitted ? sculptPalette(paint, destroyed) : fitted.palette,
    projectTabletopVertex,
    { step: cameraSteps, scale: zoom },
  );
  // Only the painted figure yields to a neighbour's plinth. Its own
  // ground anchor, team base and heading stay at full size on the hex.
  // Behind a hex on its point the two neighbours stand off to the sides.
  const onPoint = standsOnPoint(cameraSteps);
  const rear = onPoint
    ? null
    : hexNeighbors(token.position)[(6 - cameraSteps) % 6];
  let artScale = 1;
  if (rear && image && image.y < 0 && occupied.has(coordToKey(rear))) {
    const gap = projection.screen(token.position).y - projection.screen(rear).y;
    // On a steep rise keep at least half the figure legible.
    artScale = Math.max(
      0.5,
      Math.min(1, (gap - BASE_RADIUS * TABLETOP_DEPTH) / -image.y),
    );
  }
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
      transform={projection.upright}
    >
      <TabletopMechBase
        clipId={clipId}
        clearance={clearance}
        halves={projection.halfClearances(token.position)}
        radius={radius}
        shape={
          tone === 'side'
            ? TabletopBaseShape.Square
            : tone === 'opposing'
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
        transform={artScale < 1 ? `scale(${artScale})` : undefined}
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
              <path
                d={raisedArtYieldClipPath(covers)}
                clipRule="evenodd"
                transform={artScale < 1 ? `scale(${1 / artScale})` : undefined}
              />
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
          points={tabletopWedge(
            radius,
            headingSteps,
            clearance,
            facesForegroundUnit,
            onPoint,
          )
            .map(({ x, y }) => `${x},${y}`)
            .join(' ')}
          fill={team.accent}
          outline={team.keyline}
        />
      )}
    </g>
  );
}
