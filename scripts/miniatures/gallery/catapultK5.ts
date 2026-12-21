/**
 * The K5 has two independent MRM face inserts and paired CT pulse lenses.
 * Its open doors, hinges and closed backing plates stay on the empty hull.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { IPodWell } from '@/components/gameplay/miniatureHierarchy/podProfile';

import { launcherOpenings } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { barrelFaces, firstHit } from './barrelAxis';
import { retainedPanel } from './blankPanel';
import {
  CATAPULT_K5,
  measuredSeat,
  prepareCatapultCarrier,
  type ICatapultCandidate,
  type ICatapultCarrier,
} from './catapultCarrier';
import { launcherOutline } from './launcherOutline';
import { envelope } from './repairArm';

// Pivot, housing, raised door and hinge. Both pinned conversions preserve
// these shell ordinals. A planar arm cut leaves the inner wall and door.
const leftPod = [9, 10, 11, 28] as const;
const rightPod = [12, 13, 14, 29] as const;

const adjustCuts: NonNullable<ICatapultCarrier['adjustCuts']> = (
  mesh,
  cuts,
  sockets,
) => {
  const collars = sockets.filter((s) => s.location === L.CENTER_TORSO);
  const top = Math.max(...collars.map((s) => mesh.shells[s.support].hi[2]));
  let visor = Infinity;
  for (const t of mesh.protectedFaces)
    for (let i = 0; i < 3; i++)
      visor = Math.min(visor, mesh.positions[3 * mesh.indices[t * 3 + i] + 2]);
  if (!Number.isFinite(visor) || !(top < visor))
    throw Error('K5 pulse collars overlap the visor');
  return cuts.map((cut): ISectionCut => {
    if (cut.section === S.HEAD && cut.bounds) {
      // Both pulse collars belong to CT, just below the cockpit glass.
      const { lo, hi } = cut.bounds;
      return { ...cut, bounds: { lo: [lo[0], lo[1], (top + visor) / 2], hi } };
    }
    const parts =
      cut.section === S.LEFT_UPPER_ARM
        ? leftPod
        : cut.section === S.RIGHT_UPPER_ARM
          ? rightPod
          : undefined;
    if (!parts) return cut;
    const bounds = envelope(parts.map((n) => mesh.shells[n]));
    return {
      group: cut.group,
      section: cut.section,
      mode: SectionCutMode.REMOVE_SHELLS,
      bounds,
      plane: { point: bounds.lo, normal: [0, 1, 0] },
    };
  });
};

/** Decimation joins some rims on the left board insert. Register the
 * studio holes in each measured socket, then require a recessed floor
 * ahead of the retained wall at every center on both original meshes. */
function measureSockets(): NonNullable<ICatapultCarrier['measure']> {
  const studio = new Map<string, readonly IPodWell[]>();
  return (mesh, slot, reference) => {
    const seat = measuredSeat(mesh, slot, reference);
    if (slot.location === L.CENTER_TORSO) return { seat };
    const shell = slot.shells[0],
      expected = launcherOpenings(slot.style);
    const wells = reference
      ? studio.get(slot.id)
      : launcherOutline(mesh, shell, 1, expected)?.wells;
    if (wells?.length !== expected)
      throw Error('K5 incomplete launcher ' + slot.id);
    if (!reference) studio.set(slot.id, wells);
    const panel = retainedPanel(seat);
    const fit = panel.podFace!;
    const source = reference?.podFace ?? fit;
    const sx = fit.width / source.width,
      sz = fit.height / source.height;
    const frame = seat.anchor.rest,
      direction = frame.forward;
    const inward = new Vector3(...direction).negate();
    const faces = barrelFaces(mesh, { kind: 'shell', shell }, 1);
    const wall = barrelFaces(mesh, { kind: 'shell', shell: slot.support }, 1);
    const mouths = wells.map((w) => {
      const radius = w.radius * Math.min(sx, sz);
      const origin = applyFrame(frame, [sx * w.x, fit.front, sz * w.z]);
      const ray = new Ray(new Vector3(...origin), inward);
      const depth = firstHit(ray, faces);
      const backing = firstHit(ray, wall);
      if (
        !(
          depth > radius / 2 &&
          depth < backing &&
          Math.abs(backing - (fit.front - HEEL_INSET)) < 0.001
        )
      )
        throw Error('K5 missing launcher recess ' + slot.id);
      return { origin, direction, radius };
    });
    // The original insert measures the opening. A replacement launcher
    // occupies that face and leaves the existing back wall visible on removal.
    return { seat: panel, mouths };
  };
}

const carrier: ICatapultCarrier = {
  id: CATAPULT_K5,
  reviewed: {
    board: '430baf9e0faf565de51ea34371fc04954e65bcdc54b9d958d372c95c115e1710',
    studio: '3795e4ef78dba2a0994c24310075df38782be3abc323a415cb9f402e808753f5',
  },
  sockets: () => [
    {
      id: 'left-pod',
      location: L.LEFT_ARM,
      support: leftPod[1],
      shells: [30],
      style: 'missile.mrm.s3.r30',
    },
    {
      id: 'right-pod',
      location: L.RIGHT_ARM,
      support: rightPod[1],
      shells: [31],
      style: 'missile.mrm.s3.r30',
    },
    {
      id: 'left-chin',
      location: L.CENTER_TORSO,
      support: 1,
      shells: [19],
      style: 'pulse.s2',
    },
    {
      id: 'right-chin',
      location: L.CENTER_TORSO,
      support: 2,
      shells: [18],
      style: 'pulse.s2',
    },
  ],
  adjustCuts,
};

export function prepareCatapultK5(
  asset: IMiniatureAsset,
  stockId: string,
  directory?: string,
): Promise<ICatapultCandidate> {
  return prepareCatapultCarrier(
    { ...carrier, measure: measureSockets() },
    asset,
    stockId,
    directory,
  );
}
