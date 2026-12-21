/**
 * A high flank gun can pull its torso wall inside the joint of a separate
 * leg. Keep the entire connected hip casting below the two armor plates.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { crosses } from '../mounts/checks';
import { legContacts } from './cutsLegSeams';
import { stripMesh, type IStripMesh } from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

function hipAssembly(mesh: IStripMesh, waist: number) {
  const caps = mesh.shells.filter((s) => s.lo[2] === waist);
  const center = caps.find((s) => s.lo[0] < 0 && s.hi[0] > 0);
  if (caps.length !== 3 || !center) return;
  const top = Math.max(...caps.map((s) => s.hi[2]));
  const pelvis = legContacts(mesh).component(
    center,
    mesh.shells.filter((s) => s.hi[2] <= top),
  );
  if (caps.every((s) => pelvis.includes(s))) return { caps, top, pelvis };
}

export function protectHipBridge(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] {
  const gun = paired.find((r) => r.location === L.RIGHT_TORSO);
  if (
    !gun ||
    paired.some((r) => r.rear || !r.axis || r.kind !== 'shell') ||
    ![L.LEFT_ARM, L.RIGHT_ARM].every(
      (location) => paired.filter((r) => r.location === location).length === 2,
    )
  )
    return cuts;

  const waist = groupBounds(body, G.Lower).hi[2];
  const upper = stripMesh(body, G.Upper);
  const assembly = hipAssembly(upper, waist);
  if (!assembly || gun.center[2] - gun.height / 2 <= assembly.top) return cuts;
  const { caps, top, pelvis } = assembly;

  const lower = stripMesh(body, G.Lower);
  const check = createSectionGeometryCheck(body);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const [section, arm, sign] of [
    [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
    [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
  ] as const) {
    const walls = cuts.filter(
      (c) => c.section === section && c.mode === Mode.CLIP_AND_CAP,
    );
    const [wall] = walls;
    const shoulder = cuts.find((c) => c.section === arm);
    if (
      walls.length !== 1 ||
      !wall.bounds ||
      !wall.clipBounds ||
      wall.group !== G.Upper ||
      wall.plane.normal[0] !== sign ||
      wall.bounds.lo[2] >= waist ||
      !shoulder ||
      shoulder.group !== G.Upper ||
      shoulder.plane.normal[0] !== sign
    )
      return cuts;

    const inside = (s: Shell) => (sign > 0 ? s.lo[0] : -s.hi[0]);
    const outside = (s: Shell) => (sign > 0 ? s.hi[0] : -s.lo[0]);
    const edge = sign * wall.plane.point[0],
      limit = sign * shoulder.plane.point[0];
    const hip = caps.find((s) => inside(s) > 0);
    const legs = lower.shells.filter((s) => s.hi[2] === waist && inside(s) > 0);
    if (
      !hip ||
      legs.length !== 1 ||
      edge <= 0 ||
      edge >= outside(hip) ||
      outside(hip) >= limit ||
      (section === S.RIGHT_TORSO && edge >= inside(hip)) ||
      !crosses(shellTree(upper, hip.id), shellTree(lower, legs[0].id))
    )
      return cuts;

    // The forearms hang below the waist, outside the shoulder. Inside it
    // there must be clear air between the whole hip and the first flank.
    const plate = Math.min(
      ...upper.shells
        .filter(
          (s) => !pelvis.includes(s) && outside(s) > edge && inside(s) < limit,
        )
        .map((s) => s.lo[2]),
    );
    if (!(plate > top && plate < gun.center[2])) return cuts;
    const { lo, hi } = wall.bounds;
    const candidate: ISectionCut = {
      ...wall,
      bounds: { lo: [lo[0], lo[1], (top + plate) / 2], hi },
    };
    if (check(candidate).length) return cuts;
    changes.set(wall, candidate);
  }

  const fitted = cuts.map((c) => changes.get(c) ?? c);
  for (const { section, plane } of changes.values()) {
    const omitted = sectionSubtree(section, C.BIPED);
    const selected = fitted.filter((c) => omitted.includes(c.section));
    const { surfaces } = segmentBodySurfaces(body, omitted, selected);
    const mesh = stripMesh(surfaces, G.Upper);
    // Clipping the lateral plane can subdivide retained triangles below
    // the floor. Check the whole joint's span and contacts, not face counts.
    const kept = hipAssembly(mesh, waist)?.pelvis;
    if (!kept || countOpenSeams(body, surfaces, selected)) return cuts;
    const x = Math.fround(plane.point[0]);
    if (
      mesh.shells.some(
        (s) => !kept.includes(s) && (x > 0 ? s.hi[0] > x : s.lo[0] < x),
      )
    )
      return cuts;
    if (
      kept.length !== pelvis.length ||
      pelvis.some(
        (s) =>
          !kept.some((t) =>
            s.lo.every((v, i) => v === t.lo[i] && s.hi[i] === t.hi[i]),
          ),
      )
    )
      return cuts;
  }
  return fitted;
}
