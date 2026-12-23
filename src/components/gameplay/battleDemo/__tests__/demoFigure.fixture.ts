/** Synthetic fitted parts with known geometry for demo effect anchors.
 * Every part is a skinned unit cube, so the mean of its vertices is its
 * centre. Expected points come from placeOnGround's own part centres, not
 * from the code under test.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type { IBattleMiniature } from '@/components/gameplay/battleMiniatures/types';
import type { IMechToken } from '@/types/gameplay';

import { miniaturePose } from '@/components/gameplay/battleMiniatures/pose';
import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
  type Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';
import {
  MechPosture,
  placeOnGround,
} from '@/components/gameplay/tabletop/mechMeshGround';
import { tabletopMiniature } from '@/components/gameplay/tabletop/tabletopMiniature';

const CORNERS = [
  [-0.5, -0.5, -0.5],
  [0.5, -0.5, -0.5],
  [0.5, 0.5, -0.5],
  [-0.5, 0.5, -0.5],
  [-0.5, -0.5, 0.5],
  [0.5, -0.5, 0.5],
  [0.5, 0.5, 0.5],
  [-0.5, 0.5, 0.5],
].flat();
const FACES = [
  [0, 2, 1, 0, 3, 2],
  [4, 5, 6, 4, 6, 7],
  [0, 1, 5, 0, 5, 4],
  [2, 3, 7, 2, 7, 6],
  [1, 2, 6, 1, 6, 5],
  [3, 0, 4, 3, 4, 7],
].flat();

function cube(
  id: string,
  center: Vec3,
  size: Vec3,
  group: MechPartGroup,
  material: MechPartMaterial,
  section?: SectionId,
): IMechPart {
  return {
    id,
    center,
    size,
    group,
    material,
    section,
    bevel: 0,
    assetId: 'synthetic',
    skin: {
      positions: new Float32Array(CORNERS),
      normals: new Float32Array(CORNERS.length),
      indices: new Uint32Array(FACES),
    },
  };
}

const { Upper, Lower } = MechPartGroup;
const { Armor, Helmet, Eye, Weapon } = MechPartMaterial;

/** A small humanoid: model +y is forward, model left is negative x. The
 * right-arm gun projects forward to y = 10. */
export const SEGMENTED: readonly IMechPart[] = [
  cube('leg-l', [-4, 0, 9], [5, 5, 18], Lower, Armor, SectionId.LEFT_SHIN),
  cube('leg-r', [4, 0, 9], [5, 5, 18], Lower, Armor, SectionId.RIGHT_SHIN),
  cube('torso', [0, 0, 26], [12, 9, 16], Upper, Armor, SectionId.CENTER_TORSO),
  cube('head', [0, 0, 37], [6, 6, 6], Upper, Helmet, SectionId.HEAD),
  cube('visor', [0, 3, 37], [4, 1, 2], Upper, Eye, SectionId.HEAD),
  cube('arm-l', [-10, 0, 26], [5, 5, 16], Upper, Armor, SectionId.LEFT_FOREARM),
  cube('arm-r', [10, 0, 26], [5, 5, 16], Upper, Armor, SectionId.RIGHT_FOREARM),
  cube('gun', [10, 6, 22], [3, 8, 3], Upper, Weapon, SectionId.RIGHT_FOREARM),
];

/** The same surfaces merged without sections, as a whole-body asset. */
export const MERGED: readonly IMechPart[] = SEGMENTED.map(
  ({ section: _section, ...part }) => part,
);

/** An assault-sized print, wider and taller than the marker's plinth box,
 * so a layout that reserved only the marker would overlap it. */
export function scaledPrint(
  parts: readonly IMechPart[],
  k: number,
): readonly IMechPart[] {
  return parts.map((part) => ({
    ...part,
    center: [part.center[0] * k, part.center[1] * k, part.center[2] * k],
    size: [part.size[0] * k, part.size[1] * k, part.size[2] * k],
  }));
}

export const ASSAULT_MERGED = scaledPrint(MERGED, 2.2);
export const ASSAULT_SEGMENTED = scaledPrint(SEGMENTED, 2.2);

/** Front face centre of the gun, in model space. */
export const MUZZLE_FACE: Vec3 = [10, 10, 22];

/** Screen offset of a model point carried like `partId`'s group, measured
 * through the painted figure's own pose for this token and camera turn. */
export function paintedOffset(
  parts: readonly IMechPart[],
  token: IMechToken,
  rotationStep: number,
  partId: string,
  at?: Vec3,
): { x: number; y: number } {
  const template = parts.find((p) => p.id === partId)!;
  const probe: IMechPart = at
    ? { ...template, id: 'probe', center: at, skin: undefined }
    : template;
  const { posture } = tabletopMiniature(token);
  const pose = miniaturePose(token, posture);
  const model = placeOnGround(
    [probe],
    { ...pose, headingSteps: rotationStep + pose.headingSteps },
    projectTabletopVertex,
  );
  const [x, y] = model.toScreen(model.parts[0]!.centre);
  return { x, y };
}

/** Screen box of one part as painted. */
export function paintedBox(
  parts: readonly IMechPart[],
  token: IMechToken,
  rotationStep: number,
  partId: string,
) {
  const part = parts.find((p) => p.id === partId)!;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < CORNERS.length; i += 3) {
    const corner: Vec3 = [
      part.center[0] + CORNERS[i]! * part.size[0],
      part.center[1] + CORNERS[i + 1]! * part.size[1],
      part.center[2] + CORNERS[i + 2]! * part.size[2],
    ];
    const p = paintedOffset(parts, token, rotationStep, partId, corner);
    xs.push(p.x);
    ys.push(p.y);
  }
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

/** Scenario-only artist prints keyed by unit, as the board supplies them. */
export function prints(
  byUnit: Readonly<Record<string, readonly IMechPart[]>>,
): ReadonlyMap<string, IBattleMiniature> {
  const palette = Object.fromEntries(
    Object.values(MechPartMaterial).map((m) => [m, '#808080']),
  ) as IBattleMiniature['palette'];
  return new Map(
    Object.entries(byUnit).map(([id, parts]) => [
      id,
      {
        parts,
        palette,
        pose: { headingSteps: 0, twistSteps: 0, posture: MechPosture.Standing },
      },
    ]),
  );
}
