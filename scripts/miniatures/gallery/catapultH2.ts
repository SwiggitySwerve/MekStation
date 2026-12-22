/**
 * The H2 has angled, independently removable 20-rocket plates. The taller
 * cheek castings and the chin lasers overlap the usual pod and cockpit cuts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Vector3 } from 'three';

import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionCutMode,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IMeasuredMouth } from './stockPieces';
import type { IStripMesh } from './stripMesh';

import { barrelFaces, firstHit, type Face } from './barrelAxis';
import { retainedPanel } from './blankPanel';
import { BODY_SIDES } from './bodySides';
import {
  CATAPULT_H2,
  boreBasis,
  catapultSeat,
  measuredSeat,
  prepareCatapultCarrier,
  type ICatapultCandidate,
  type ICatapultCarrier,
  type ICatapultSocket,
} from './catapultCarrier';
import { envelope } from './repairArm';

const rocket = 'rocket.s3.r20';

function sockets(level: MountLevel): readonly ICatapultSocket[] {
  // Board splits the right cheek plate from its casting. All subsequent
  // shell ordinals shift by one. Detach both cheeks as complete castings.
  const board = level === MountLevel.Board;
  const i = Number(board);
  const bank = (
    id: string,
    location: L,
    support: number,
    ...shells: number[]
  ): ICatapultSocket => ({
    id,
    location,
    style: rocket,
    support,
    shells,
    flange: shells[shells.length - 1],
  });
  return [
    {
      id: 'left-ppc',
      location: L.LEFT_ARM,
      style: 'ppc.s2',
      support: 13,
      flange: 30 + i,
      shells: [30 + i, 34 + i, 35 + i],
    },
    bank('left-outboard', L.LEFT_ARM, 18, 27 + i),
    bank('right-outboard', L.RIGHT_ARM, 17, 26 + i),
    bank('right-upper', L.RIGHT_ARM, 15, 32 + i),
    bank('right-lower', L.RIGHT_ARM, 15, 33 + i),
    bank('left-roof', L.LEFT_TORSO, 9, 24),
    bank('left-cheek', L.LEFT_TORSO, 0, 11, 25 + i),
    bank('right-roof', L.RIGHT_TORSO, 8, 23),
    bank('right-cheek', L.RIGHT_TORSO, 0, 10, ...(board ? [25] : [])),
    {
      id: 'left-chin',
      location: L.CENTER_TORSO,
      style: 'laser.s2',
      support: 1,
      shells: [22],
    },
    {
      id: 'right-chin',
      location: L.CENTER_TORSO,
      style: 'laser.s2',
      support: 2,
      shells: [21],
    },
  ];
}

/** The cheek backing is the same welded shell as the protected visor.
 * Read its triangles for contact only. It is never a removal candidate. */
function backing(mesh: IStripMesh, shell: number): Face[] {
  const point = (n: number) =>
    new Vector3().fromArray(mesh.positions, 3 * mesh.indices[n]);
  return mesh.shells[shell].triangles.map(
    (t): Face => [point(3 * t), point(3 * t + 1), point(3 * t + 2)],
  );
}

function measure(
  mesh: IStripMesh,
  slot: ICatapultSocket,
  reference: ISeatHardpoint | undefined,
  level: MountLevel,
): { seat: ISeatHardpoint; mouths?: readonly IMeasuredMouth[] } {
  if (slot.style !== rocket)
    return { seat: measuredSeat(mesh, slot, reference) };
  const { forward, right, up } = boreBasis(mesh, slot, reference);
  const faces = barrelFaces(mesh, { kind: 'shell', shell: slot.flange! }, 1);
  const points = [...new Set(faces.flat())].map(
    (p) => new Vector3(p.dot(right), p.dot(forward), p.dot(up)),
  );
  const front = new Box3().setFromPoints(points).max.y;
  const lip = points.filter((p) => front - p.y < 0.001);
  const bounds = new Box3().setFromPoints(lip);
  const { x: width, z: height } = bounds.getSize(new Vector3());
  const { x, z } = bounds.getCenter(new Vector3());
  const tip = forward
    .clone()
    .multiplyScalar(front)
    .addScaledVector(right, x)
    .addScaledVector(up, z);
  const back = forward.clone().negate();
  const wall = backing(mesh, slot.support);
  const reach = firstHit(new Ray(tip, back), wall);
  const retained = slot.support !== 0;
  const frame = {
    origin: tip.toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  const seat = catapultSeat(slot, { frame, width, height, reach });

  // The plates are quarter-turned on the outboard and cheek mounts.
  // Recover the radius from the median rim vertex across the whole grid.
  const [columns, rows] = width > height ? [5, 4] : [4, 5];
  const dx = width / columns,
    dz = height / rows;
  const radii = lip
    .map((p) =>
      Math.hypot(
        ((p.x - bounds.min.x) % dx) - dx / 2,
        ((p.z - bounds.min.z) % dz) - dz / 2,
      ),
    )
    .filter((r) => r < Math.min(dx, dz) / 2)
    .sort((a, b) => a - b);
  const radius = radii[Math.floor(radii.length / 2)];
  if (!(radius > 0)) throw Error('H2 missing rocket rim ' + slot.id);
  const mouths: IMeasuredMouth[] = [];
  for (let i = 0; i < columns; i++)
    for (let j = 0; j < rows; j++) {
      const origin = tip
        .clone()
        .addScaledVector(right, (i + 0.5) * dx - width / 2)
        .addScaledVector(up, (j + 0.5) * dz - height / 2);
      // Check every Studio bore before registering the same firing pattern
      // on Board, where simplification collapsed some of the original wells.
      if (level === MountLevel.Studio) {
        const start = origin.clone().addScaledVector(forward, radius);
        const inset = firstHit(new Ray(start, back), faces) - radius;
        if (!(inset > radius / 2 && inset < radius * 2 && inset < reach))
          throw Error('H2 missing rocket well ' + slot.id);
      }
      // A closed housing must back the center and rim of every port.
      // Simplified corners may recess by a fraction of the port radius.
      if (retained) {
        const samples = 16;
        for (let k = -1; k < samples; k++) {
          const angle = (k * 2 * Math.PI) / samples;
          const r = k < 0 ? 0 : radius;
          const at = origin
            .clone()
            .addScaledVector(right, r * Math.cos(angle))
            .addScaledVector(up, r * Math.sin(angle));
          const depth = firstHit(new Ray(at, back), wall);
          if (!(depth > 0 && Math.abs(depth - reach) < radius))
            throw Error('H2 unsupported rocket panel ' + slot.id);
        }
      }
      mouths.push({
        origin: origin.toArray(),
        direction: frame.forward,
        radius,
      });
    }
  // The cheek casting detaches as a unit. The six other sockets keep
  // their original back panels and accept replacement launchers there.
  return {
    seat: retained
      ? retainedPanel(seat)
      : {
          ...seat,
          barrelFit: { ...seat.barrelFit!, sleeveWells: mouths.length },
        },
    mouths,
  };
}

/** Arm pods detach outside the center hull. Each torso also takes its
 * rear plates, roof housing and outer hull, leaving the chin collars. */
function adjustCuts(
  mesh: IStripMesh,
  cuts: readonly ISectionCut[],
  slots: readonly ICatapultSocket[],
): ISectionCut[] {
  const { shells } = mesh;
  const support = (id: string) =>
    shells[slots.find((s) => s.id === id)!.support];
  const chins = ['left-chin', 'right-chin'].map(
    (id) => slots.find((s) => s.id === id)!,
  );
  const chin = envelope(chins.map((s) => shells[s.support]));
  // The hip tops. The hand-over moves them to the legs; here they only set
  // how far down the arm and torso cuts reach.
  const hips = envelope([shells[19], shells[20]]);
  const upper = envelope(shells);
  const gap = upper.hi[2] / 500;
  const floor = hips.hi[2] + gap;
  // The torso wall stands just outboard of all the hull that reaches below
  // that floor, so it leaves no strip hanging.
  const inboard = chins
    .flatMap((slot) => [slot.support, ...slot.shells])
    .map((n) => shells[n]);
  const wall = (sign: number) => {
    let reach = 0;
    const p = mesh.positions;
    for (const t of shells[0].triangles)
      for (let i = 0; i < 3; i++) {
        const a = 3 * mesh.indices[3 * t + i],
          b = 3 * mesh.indices[3 * t + ((i + 1) % 3)];
        if (p[a + 2] <= floor) reach = Math.max(reach, sign * p[a]);
        // An edge can cross the floor further out than any corner under it.
        if ((p[a + 2] - floor) * (p[b + 2] - floor) < 0) {
          const at = (floor - p[a + 2]) / (p[b + 2] - p[a + 2]);
          reach = Math.max(reach, sign * (p[a] + at * (p[b] - p[a])));
        }
      }
    const x = reach + gap;
    if (inboard.some((s) => Math.max(-s.lo[0], s.hi[0]) >= x))
      throw Error('H2 torso wall would cut the chin');
    return x;
  };
  return cuts.flatMap((cut): ISectionCut[] => {
    if (cut.group !== G.Upper) return [cut];
    const { section } = cut;
    if (section === S.HEAD && cut.bounds) {
      const { lo, hi } = cut.bounds;
      return [{ ...cut, bounds: { lo: [lo[0], lo[1], chin.hi[2] + gap], hi } }];
    }
    const side = BODY_SIDES.find(
      (s) => s.arm === section || s.torso === section,
    );
    if (!side) return [cut];
    const { name, sign } = side;
    const arm = section === side.arm,
      right = sign > 0;
    const roof = support(name + '-roof');
    const hull = right ? shells[0].hi[0] : shells[0].lo[0];
    const inner = right ? roof.lo[0] : roof.hi[0];
    const x = arm ? hull : inner / 2;
    const edge = arm ? hull : 0;
    const detach: ISectionCut = {
      section,
      group: G.Upper,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point: [x, 0, 0], normal: [sign, 0, 0] },
      bounds: {
        lo: [right ? edge : upper.lo[0], upper.lo[1], floor],
        hi: [
          right ? upper.hi[0] : edge,
          arm ? upper.hi[1] : chin.lo[1] - gap,
          upper.hi[2],
        ],
      },
    };
    if (arm) return [detach];
    const at = sign * wall(sign);
    const trim: ISectionCut = {
      section,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [at, 0, 0], normal: [sign, 0, 0] },
      bounds: {
        lo: [right ? at : upper.lo[0], upper.lo[1], floor],
        hi: [right ? upper.hi[0] : at, upper.hi[1], upper.hi[2]],
      },
      // Keeps the hull below the floor whole, and closes both cut faces.
      clipBounds: true,
    };
    return [detach, trim];
  });
}

const carrier: ICatapultCarrier = {
  id: CATAPULT_H2,
  reviewed: {
    board: '0bd65b55696fc570a88de77650a1a9ad61455c2a2427a7e58945791ff1ce639e',
    studio: '8db0adfa9d1d3927d118144659eba28891f3791451622d2e129bcb03e30a1823',
  },
  sockets,
  measure,
  adjustCuts,
};

export function prepareCatapultH2(
  asset: IMiniatureAsset,
  stockId: string,
  directory?: string,
): Promise<ICatapultCandidate> {
  return prepareCatapultCarrier(carrier, asset, stockId, directory);
}
