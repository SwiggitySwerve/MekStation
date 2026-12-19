/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import React, { memo, useEffect, useMemo, useState } from 'react';

import { getWeightClass } from '@/types/enums/WeightClass';
import { GameSide, TokenUnitType, Facing } from '@/types/gameplay';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IWorkshopItem } from './catalog';
import type { IMiniatureLoadout } from './loadout/types';

import { boardScale } from '../battleMiniatures/boardScale';
import { projectTabletopVertex } from '../HexMapDisplay/tabletopProjection';
import { miniaturePalette } from '../sprites/mechMiniatureProfiles';
import { buildMechModel } from '../tabletop/mechKit';
import {
  MechPosture,
  projectMechModel,
  type IMechMeshBounds,
} from '../tabletop/mechMesh';
import { mechMaterialPalette, sculptPalette } from '../tabletop/mechPalette';
import {
  useMiniatureCanvas,
  useMiniatureImage,
  MiniatureImage,
} from '../tabletop/miniatureRendering/miniatureImage';
import { studioCamera } from '../tabletop/miniatureRendering/studioCamera';
import { BASE_RADIUS, tabletopMiniature } from '../tabletop/tabletopMiniature';
import { buildWorkshopModel } from './buildModel';
import {
  buildEquippedModel,
  type IEquippedPart,
} from './loadout/equippedModel';
import { DEFAULT_MINIATURE_ANGLE } from './loadout/view';
import { buildSculpture } from './sculpture/buildSculpture';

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

function original(item: IWorkshopItem) {
  const current = tabletopMiniature({
    name: item.chassis,
    weightClass: getWeightClass(item.tonnage),
    unitId: item.id,
    isQuad: item.configuration === MechConfiguration.QUAD,
    isLAM: item.configuration === MechConfiguration.LAM,
    unitType: TokenUnitType.Mech,
    side: GameSide.Player,
    designation: item.variant,
    position: { q: 0, r: 0 },
    isSelected: false,
    isDestroyed: false,
    isValidTarget: false,
    facing: Facing.North,
  });
  return buildMechModel({ ...current, scale: 1 });
}

/** Use the same curved profiles while dragging. Refine the lighting and
 * sampling when rotation settles, without queuing the intervening views. */
function useStudioDensity(angle: number, compact: boolean) {
  const [settled, setSettled] = useState(angle);
  useEffect(() => {
    if (compact || angle === settled) return;
    const timer = setTimeout(() => setSettled(angle), 110);
    return () => clearTimeout(timer);
  }, [angle, settled, compact]);
  return compact ? 3 : settled === angle ? 11 : 4;
}

interface ISculptProps {
  readonly item: IWorkshopItem;
  readonly loadout?: IMiniatureLoadout;
  readonly fixed?: readonly IEquippedPart[];
  readonly angle?: number;
  readonly posture?: MechPosture;
  readonly tabletop?: boolean;
  readonly current?: boolean;
  readonly side?: GameSide;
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
  posture = MechPosture.Standing,
  tabletop = false,
  current = false,
  side = GameSide.Player,
  silhouette = false,
  mapScale,
}: ISculptProps) {
  const { equipment, detail, showInternals, selectedInstanceId } = current
    ? {}
    : (loadout ?? {});
  const paintAvailable = useMiniatureCanvas();
  const imported =
    paintAvailable && !showInternals && !selectedInstanceId ? fixed : undefined;
  const body = useMemo<readonly IEquippedPart[]>(() => {
    if (imported) return imported;
    if (current) return original(item);
    const fit =
      equipment && detail ? { equipment, detail, showInternals } : undefined;
    if (paintAvailable) return buildSculpture(item.model, fit);
    return fit
      ? buildEquippedModel(item.model, fit)
      : buildWorkshopModel(item.model);
  }, [
    current,
    item,
    equipment,
    detail,
    showInternals,
    paintAvailable,
    imported,
  ]);
  const scaleForMap = (!!mapScale && !current) || (current && !!imported);
  const parts = useMemo(
    () => (scaleForMap ? boardScale(body, item.tonnage) : body),
    [body, scaleForMap, item.tonnage],
  );
  const exterior = useMemo(
    () => (showInternals ? parts.filter((p) => !p.style?.internal) : parts),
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
    hasTintOverride: false,
  });
  const paints = useMemo(
    () =>
      current && !imported
        ? mechMaterialPalette(palette)
        : sculptPalette(side, posture === MechPosture.Wrecked),
    [current, imported, palette, side, posture],
  );
  const pose = useMemo(
    () => ({ headingSteps: angle / 60, posture, twistSteps: 0 }),
    [angle, posture],
  );
  const density = useStudioDensity(angle, !!mapScale || !loadout || current);
  const image = useMiniatureImage(
    current && !imported ? undefined : exterior,
    pose,
    paints,
    camera,
    density,
  );
  const mesh = useMemo(() => {
    // Imported skin bounds describe paint regions. They are never fallback solids.
    if (!image)
      return projectMechModel(
        imported ? original(item) : parts,
        pose,
        paints,
        camera,
      );
    const { x, y, width, height, outline } = image;
    // Only inspection overlays need vector geometry. The shaded image and
    // silhouette both follow the visible surface, including gaps between legs.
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
  }, [image, parts, pose, paints, camera, mounted, silhouette, imported, item]);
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
    'data-detail': imported ? undefined : detail,
    'data-parts': parts.length,
    'data-triangles':
      image && parts[0]?.skin
        ? parts.reduce((sum, p) => sum + (p.skin?.indices.length ?? 0) / 3, 0)
        : undefined,
  };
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
        {image ? (
          <>
            <g display="none">{outer}</g>
            <MiniatureImage image={image} />
          </>
        ) : (
          outer
        )}
      </g>
      {inner.length > 0 && <g strokeLinejoin="round">{inner}</g>}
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
