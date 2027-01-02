import React, { memo, useEffect, useMemo, useState } from 'react';

import { GameSide } from '@/types/gameplay';

import type { IWeaponFit } from '../miniatureSwaps/fitWeapons';
import type { IWorkshopItem } from './catalog';
import type { IEquippedPart } from './loadout/equippedModel';
import type { IMiniatureLoadout } from './loadout/types';

import { boardScale } from '../battleMiniatures/boardScale';
import { projectTabletopVertex } from '../HexMapDisplay/tabletopProjection';
import { type MiniaturePaint, TEAM_PAINT } from '../miniatureAssets/paint';
import { miniaturePalette } from '../sprites/mechMiniatureProfiles';
import {
  MechPosture,
  projectMechModel,
  type IMechMeshBounds,
} from '../tabletop/mechMesh';
import { placeOnGround } from '../tabletop/mechMeshGround';
import { paintedPalette } from '../tabletop/mechPalette';
import {
  useMiniatureCanvas,
  useMiniatureImage,
  MiniatureImage,
} from '../tabletop/miniatureRendering/miniatureImage';
import { studioCamera } from '../tabletop/miniatureRendering/studioCamera';
import { BASE_RADIUS } from '../tabletop/tabletopMiniature';
import {
  DEFAULT_MINIATURE_ANGLE,
  DEFAULT_MINIATURE_DETAIL,
  mountLabel,
} from './loadout/view';

/** Keep the base and the studio scale stable. Only enlarge the frame when
 * the actual projection would clip a newly placed part or its keyline. */
function frame(bounds: IMechMeshBounds, down: boolean, tabletop: boolean) {
  const radius = down ? 42 : tabletop ? 38 : 37;
  const mid = down ? -12 : tabletop ? -14 : -21;
  const half = Math.max(
    radius,
    Math.ceil(
      Math.max(
        -bounds.minX,
        bounds.maxX,
        mid - bounds.minY,
        bounds.maxY - mid,
      ) + 1,
    ),
  );
  return {
    viewBox: [-half, mid - half, half * 2, half * 2].join(' '),
    width: 2 * half,
  };
}

const EMPTY_BOUNDS: IMechMeshBounds = {
  minX: -BASE_RADIUS,
  maxX: BASE_RADIUS,
  minY: -BASE_RADIUS,
  maxY: BASE_RADIUS,
};

/** Use the same curved profiles while dragging. Refine the lighting and
 * sampling when rotation settles, without queuing the intervening views. */
function useStudioDensity(
  angle: number,
  compact: boolean,
  detail = DEFAULT_MINIATURE_DETAIL,
) {
  const [settled, setSettled] = useState(angle);
  useEffect(() => {
    if (compact || angle === settled) return;
    const timer = setTimeout(() => setSettled(angle), 110);
    return () => clearTimeout(timer);
  }, [angle, settled, compact]);
  if (compact) return 3;
  const density = Math.ceil((11 * detail) / DEFAULT_MINIATURE_DETAIL);
  return settled === angle ? density : Math.min(4, density);
}

interface ISculptProps {
  readonly item: IWorkshopItem;
  readonly loadout?: IMiniatureLoadout;
  readonly fixed?: readonly IEquippedPart[];
  readonly drawnFit?: IWeaponFit;
  readonly angle?: number;
  readonly posture?: MechPosture;
  readonly tabletop?: boolean;
  readonly current?: boolean;
  readonly side?: GameSide;
  readonly paint?: MiniaturePaint;
  /** One flat ink for body and plinth, so the authored shape reads without paint. */
  readonly silhouette?: boolean;
  /** Draw at a fixed size of this many px per world unit instead of filling the box. */
  readonly mapScale?: number;
}

export const Sculpt = memo(function Sculpt({
  item,
  angle = DEFAULT_MINIATURE_ANGLE,
  loadout,
  fixed,
  drawnFit,
  posture = MechPosture.Standing,
  tabletop = false,
  current = false,
  side = GameSide.Player,
  paint = TEAM_PAINT,
  silhouette = false,
  mapScale,
}: ISculptProps) {
  const { detail, showInternals, selectedInstanceId } = current
    ? {}
    : (loadout ?? {});
  const paintAvailable = useMiniatureCanvas();
  const imported = paintAvailable && fixed?.length ? fixed : undefined;
  const body = useMemo<readonly IEquippedPart[]>(
    () => imported ?? [],
    [imported],
  );
  const scaleForMap = (!!mapScale && !current) || (current && !!imported);
  const parts = useMemo(
    () => (scaleForMap ? boardScale(body, item.tonnage) : body),
    [body, scaleForMap, item.tonnage],
  );
  const exterior = useMemo(
    () =>
      showInternals && parts.some((p) => p.style?.internal)
        ? parts.filter((p) => !p.style?.internal)
        : parts,
    [parts, showInternals],
  );
  const mounted = useMemo(
    () =>
      new Map(
        parts.filter((part) => part.mount).map((part) => [part.id, part]),
      ),
    [parts],
  );
  const camera = tabletop ? projectTabletopVertex : studioCamera;
  const palette = miniaturePalette({
    side,
    isDestroyed: posture === MechPosture.Wrecked,
  });
  const paints = paintedPalette(
    side,
    posture === MechPosture.Wrecked,
    silhouette || !imported ? TEAM_PAINT : paint,
  );
  const pose = useMemo(
    () => ({ headingSteps: angle / 60, posture, twistSteps: 0 }),
    [angle, posture],
  );
  const density = useStudioDensity(
    angle,
    !!mapScale || !loadout || current,
    silhouette ? undefined : detail,
  );
  const image = useMiniatureImage(
    exterior.length ? exterior : undefined,
    pose,
    paints,
    camera,
    density,
  );
  const mesh = useMemo(() => {
    // Never substitute a blocky procedural robot when no artist model is loaded.
    if (!image) {
      return { bounds: EMPTY_BOUNDS, outline: '', faces: [] };
    }
    const { x, y, width, height, outline } = image;
    const faces =
      mounted.size && !silhouette
        ? projectMechModel(parts, pose, paints, camera, (part) =>
            mounted.has(part.id),
          ).faces
        : [];
    return {
      bounds: { minX: x, minY: y, maxX: x + width, maxY: y + height },
      outline,
      faces,
    };
  }, [image, parts, pose, paints, camera, mounted, silhouette]);
  const radius = BASE_RADIUS;
  const depth = camera(0, radius, 0, 0).y;
  const down = posture !== MechPosture.Standing;
  const { viewBox, width } = frame(mesh.bounds, down, tabletop);
  const size = mapScale && width * mapScale;
  const identity = {
    'data-sculpt': current ? 'current' : 'candidate',
    'data-posture': posture,
    'data-model-id': current ? undefined : item.model.referenceId,
    'data-miniature-asset': image ? imported?.[0]?.assetId : undefined,
    'data-tactical-placeholder': image ? undefined : 'true',
    'data-detail': imported ? undefined : detail,
    'data-parts': parts.length,
    'data-triangles':
      image && parts[0]?.skin
        ? parts.reduce((sum, p) => sum + (p.skin?.indices.length ?? 0) / 3, 0)
        : undefined,
  };
  // A fitted mesh combines weapons by material. Mark the actual connection
  // point, even when a neighboring section is between it and the camera.
  const selectedGun =
    image && !silhouette && !mapScale && selectedInstanceId
      ? drawnFit?.weapons.find(
          ({ mount }) => mount.instanceId === selectedInstanceId,
        )
      : undefined;
  const point = useMemo(
    () =>
      selectedGun &&
      placeOnGround(exterior, pose, camera).projectPoint(
        selectedGun.seat.origin,
      ),
    [selectedGun, exterior, pose, camera],
  );
  if (silhouette)
    return (
      <svg
        {...identity}
        data-silhouette="true"
        viewBox={viewBox}
        width={size || undefined}
        height={size || undefined}
        className={
          (size ? 'block shrink-0' : 'block size-full') +
          ' text-tactical-text-strong'
        }
        aria-hidden="true"
      >
        <ellipse
          rx={radius}
          ry={depth}
          fill="none"
          stroke="currentColor"
          strokeWidth={0.9}
          opacity={0.35}
        />
        <path
          d={mesh.outline}
          fill="currentColor"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      </svg>
    );
  const outer: React.ReactElement[] = [];
  const inner: React.ReactElement[] = [];
  const highlight: string[] = [];
  for (const [i, face] of mesh.faces.entries()) {
    const part = mounted.get(face.partId);
    const inside = part?.style?.internal;
    const selected =
      part?.mount !== undefined && part.mount.instanceId === selectedInstanceId;
    if (selected) highlight.push(face.d);
    (inside ? inner : outer).push(
      <path
        key={i}
        d={face.d}
        fill={face.fill}
        stroke={face.fill}
        strokeWidth={detail === 4 ? 0.105 : detail === 2 ? 0.16 : 0.26}
        data-instance-id={part?.mount?.instanceId}
        data-family={part?.style?.family}
        data-location={part?.mount?.location}
        data-rear={part?.mount?.isRearMounted || undefined}
        data-highlighted={selected || undefined}
      />,
    );
  }
  return (
    <svg
      {...identity}
      viewBox={viewBox}
      width={size || undefined}
      height={size || undefined}
      className={size ? 'block shrink-0' : 'block size-full'}
      aria-hidden="true"
    >
      <ellipse
        rx={radius + 0.4}
        ry={depth + 0.7}
        cy={3}
        fill={palette.keyline}
      />
      <ellipse rx={radius} ry={depth} cy={2} fill={palette.accent} />
      <ellipse
        rx={radius}
        ry={depth}
        fill={palette.base}
        stroke={palette.accent}
        strokeWidth={0.9}
      />
      <ellipse
        rx={16}
        ry={depth * 0.61}
        fill={palette.keyline}
        opacity={0.78}
      />
      <g strokeLinejoin="round" opacity={inner.length ? 0.34 : 1}>
        <path
          d={mesh.outline}
          fill={palette.keyline}
          stroke={palette.keyline}
          strokeWidth={image && !mapScale ? 0.42 : 1.6}
        />
        {image && (
          <>
            <g display="none">{outer}</g>
            <MiniatureImage image={image} />
          </>
        )}
      </g>
      {inner.length > 0 && <g strokeLinejoin="round">{inner}</g>}
      {selectedGun && point && (
        <g
          data-instance-id={selectedGun.mount.instanceId}
          data-highlighted="true"
          fill="none"
          pointerEvents="none"
        >
          <title>{mountLabel(selectedGun.mount)}</title>
          <circle
            cx={point[0]}
            cy={point[1]}
            r={3.4}
            stroke="#10151e"
            strokeWidth={1.8}
          />
          <circle
            cx={point[0]}
            cy={point[1]}
            r={3.4}
            stroke="#ffcf65"
            strokeWidth={0.9}
          />
        </g>
      )}
      {highlight.length > 0 && (
        <path
          d={highlight.join('')}
          fill="#ffbd47"
          fillOpacity={0.42}
          stroke="#ffcf65"
          strokeWidth={0.21}
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
});
