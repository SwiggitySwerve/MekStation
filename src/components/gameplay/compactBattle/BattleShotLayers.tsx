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

/** The foreground has room for either this actor's aim or the selected result. */
export function BattleShotMarkers({
  tokens,
  mapId,
}: {
  readonly tokens: readonly IUnitToken[];
  readonly mapId: string;
}): React.ReactElement | null {
  const surface = useBattleSurface();
  if (surface?.panel === 'log' && surface.volley?.current)
    return (
      <ReviewedShotMarker
        result={surface.volley.current}
        tokens={tokens}
        mapId={mapId}
      />
    );
  if (surface?.shooting?.facingStep?.pending) return null;
  if (!surface?.shooting && !surface?.aim) return null;
  const visible = tokens.filter(
    (t) => isTokenVisibleToViewer(t) && !t.isDestroyed,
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
            eligible
            highlighted={surface.shooting?.browsedTarget === token.unitId}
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
  eligible = false,
  highlighted = false,
}: {
  readonly token: IUnitToken;
  readonly eligible?: boolean;
  readonly highlighted?: boolean;
}): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const scale = useTabletopScale();
  const offset = (useTabletopSpacing().get(token.unitId) ?? 0) * scale;
  const { ink } = useSideLook(token.side);
  const radius = shotReticleRadius(scale);
  const reach = Math.round(radius * 0.46);
  return (
    <g
      data-testid={
        eligible ? 'eligible-target-' + token.unitId : 'compact-target-reticle'
      }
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
            {eligible ? (
              <circle
                r={radius}
                stroke={ink}
                strokeDasharray={highlighted ? undefined : '4 4'}
                strokeWidth={highlighted ? 3 : 2}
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
