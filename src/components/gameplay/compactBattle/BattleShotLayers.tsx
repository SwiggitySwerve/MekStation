import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import { useSideLook } from '../battleSidesContext';
import { ReviewedShotMarker } from '../effects/ReviewedShotMarker';
import { isTokenVisibleToViewer } from '../fogVisibility';
import { CoverShotPreview } from '../HexMapDisplay/CoverShotPreview';
import { shotReticleRadius } from '../HexMapDisplay/CoverShotPreview.layout';
import { LOSLine } from '../HexMapDisplay/Overlays';
import {
  overlayHexCenter,
  ScreenSizedOverlay,
  useOverlayTabletopProjection,
} from '../HexMapDisplay/Overlays.tabletopAnchor';
import {
  useTabletopScale,
  useTabletopSpacing,
} from '../HexMapDisplay/TabletopContext';
import { useBattleSurface, type IBattleSurface } from './BattleSurface';

/** An aimed roll always describes the same mount as the comparison strip.
 * Keep the real obstruction if no shot is possible for this contact. */
function aimCombat(surface: IBattleSurface | null) {
  const aim = surface?.aim;
  const id = aim?.intent.focusedTargetId;
  const shooting = surface?.shooting;
  if (!shooting || !id) return aim?.combat;
  return (
    shooting.choices.get(id)?.combat ??
    (aim?.combat?.losState === 'blocked' ? aim.combat : undefined)
  );
}

/** The line is drawn below the miniatures. It never continues past a blocker. */
export function BattleAimLine(): React.ReactElement | null {
  const surface = useBattleSurface();
  if (surface?.strafeTargets) return null;
  const aim = surface?.aim;
  const combat = aimCombat(surface);
  if (!aim || !combat || combat.indirectFireAvailable) return null;
  const end = combat.attackable
    ? combat.hex
    : combat.losState === 'blocked'
      ? combat.lineOfSightBlocker?.hex
      : undefined;
  return end ? (
    <LOSLine from={aim.origin} to={end} hasLOS={combat.attackable} aiming />
  ) : null;
}

/** While Strafe is open it owns the sights, even with no shots planned. */
export function BattleShotMarkers({
  tokens,
  mapId,
}: {
  readonly tokens: readonly IUnitToken[];
  readonly mapId: string;
}): React.ReactElement | null {
  const surface = useBattleSurface();
  if (!surface) return null;
  const { strafeTargets } = surface;
  if (!strafeTargets) {
    if (surface.panel === 'log' && surface.volley?.current)
      return (
        <ReviewedShotMarker
          result={surface.volley.current}
          tokens={tokens}
          mapId={mapId}
        />
      );
    if (surface.shooting?.facingStep?.pending) return null;
    if (!surface.shooting && !surface.aim) return null;
  }
  const visible = tokens.filter(
    (t) => isTokenVisibleToViewer(t) && !t.isDestroyed,
  );
  if (strafeTargets)
    return (
      <>
        {visible
          .filter((token) => strafeTargets.has(token.unitId))
          .map((token) => (
            <TargetReticle key={token.unitId} token={token} ring="strafe" />
          ))}
      </>
    );
  const focused = surface.aim?.intent.focusedTargetId;
  const splitTargets = visible.flatMap(({ unitId: id, position }) => {
    const number = surface.shooting?.targetNumbers?.get(id);
    return number === undefined ? [] : [{ id, position, number }];
  });
  const preview = (focused || splitTargets.length > 0) && (
    <CoverShotPreview
      combat={focused ? aimCombat(surface) : undefined}
      occupied={visible.map((t) => t.position)}
      splitTargets={splitTargets}
    />
  );
  if (focused) {
    const token = visible.find((t) => t.unitId === focused);
    if (!token) return null;
    return (
      <>
        <TargetReticle token={token} />
        {preview}
      </>
    );
  }
  if (!surface.shooting || surface.panel) return null;
  const reach = Array.from(surface.shooting.reach.values());
  return (
    <>
      {visible
        .filter((t) =>
          reach.some((mount) => (mount.get(t.unitId)?.chance ?? 0) > 0),
        )
        .map((token) => (
          <TargetReticle
            key={token.unitId}
            token={token}
            ring={
              surface.shooting?.browsedTarget === token.unitId
                ? 'browsed'
                : 'eligible'
            }
          />
        ))}
      {preview}
    </>
  );
}
/** Show the chosen miniature itself inside the sights. The full name lives
 * on the target button, even if a map label would have been abbreviated. */
function TargetReticle({
  token,
  ring,
}: {
  readonly token: IUnitToken;
  readonly ring?: 'eligible' | 'browsed' | 'strafe';
}): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const scale = useTabletopScale();
  const offset = (useTabletopSpacing().get(token.unitId) ?? 0) * scale;
  const { ink } = useSideLook(token.side);
  const radius = shotReticleRadius(scale);
  const reach = Math.round(radius * 0.46);
  const strafe = ring === 'strafe';
  return (
    <g
      data-testid={
        strafe
          ? undefined
          : ring
            ? 'eligible-target-' + token.unitId
            : 'compact-target-reticle'
      }
      data-strafe-target-id={strafe ? token.unitId : undefined}
      data-hex={coordToKey(token.position)}
      pointerEvents="none"
      aria-hidden="true"
    >
      <ScreenSizedOverlay
        projection={projection}
        anchor={overlayHexCenter(projection, token.position)}
      >
        {({ x, y }) => (
          <g
            transform={`translate(${x + offset} ${y - radius * 0.25})`}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {ring ? (
              <circle
                r={radius}
                stroke={strafe ? 'var(--tactical-danger)' : ink}
                strokeDasharray={ring === 'eligible' ? '4 4' : undefined}
                strokeWidth={ring === 'eligible' ? 2 : 3}
              />
            ) : (
              [0, 90, 180, 270].map((angle) => {
                const d = `M${-radius} ${reach - radius}v${-reach}h${reach}`;
                return (
                  <g key={angle} transform={`rotate(${angle})`}>
                    <path
                      d={d}
                      stroke="var(--tactical-surface)"
                      strokeWidth={4}
                    />
                    <path
                      d={d}
                      stroke="var(--tactical-primary)"
                      strokeWidth={2.25}
                    />
                  </g>
                );
              })
            )}
          </g>
        )}
      </ScreenSizedOverlay>
    </g>
  );
}
