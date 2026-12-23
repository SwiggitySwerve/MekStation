/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Ray, Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  applyFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStripMesh } from '../gallery/stripMesh';

import { pairedCappedRack } from '../gallery/cappedRack';
import { readGalleryJobs } from '../gallery/inputs';
import { plateRoll } from '../gallery/pods';
import { readGalleryRoster } from '../gallery/rosters';
import { HEEL_INSET } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { checkedGalleryUnit } from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** The rack is the Victor's; its tonnage sets every gun's size. */
const SIZING = {
  tonnage: checkedGalleryUnit('victor-vtr-9b', C.BIPED).tonnage,
};

function depth(mesh: IStripMesh, at: Vector3, normal: Vector3) {
  const ray = new Ray(
    at.clone().addScaledVector(normal, 0.1),
    normal.clone().negate(),
  );
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  const { indices, positions } = mesh;
  let distance = Infinity;
  for (let i = 0; i < indices.length; i += 3)
    if (
      ray.intersectTriangle(
        a.fromArray(positions, indices[i] * 3),
        b.fromArray(positions, indices[i + 1] * 3),
        c.fromArray(positions, indices[i + 2] * 3),
        false,
        hit,
      )
    )
      distance = Math.min(distance, normal.dot(at) - normal.dot(hit));
  return distance;
}

function fittedRack(
  podFace: NonNullable<ISeatHardpoint['podFace']>,
  rest: ISeatHardpoint['anchor']['rest'],
  level: MountLevel,
) {
  const seat: ISeatHardpoint = {
    id: 'lt-front',
    location: L.LEFT_TORSO,
    section: SectionId.LEFT_TORSO,
    group: G.Upper,
    facing: HardpointFacing.FRONT,
    anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'lt-front', rest },
    podFace,
    emptyCover: { width: podFace.width, height: podFace.height, depth: 1 },
  };
  const style = weaponModuleStyle({ name: 'SRM 4', equipmentId: 'srm-4' })!;
  return seatHardware(seat, [style], level, SIZING).weapons;
}

it.each(LEVELS)(
  'keeps the dark floors visible over a shallow capped web at %s',
  (level) => {
    const wells = [-0.75, 0.75].flatMap((x) =>
      [-0.75, 0.75].map((z) => ({ x, z, radius: 0.55 })),
    );
    const front = HEEL_INSET + 0.12;
    const profile = {
      outline: [
        [-1.5, -1.5],
        [1.5, -1.5],
        [1.5, 1.5],
        [-1.5, 1.5],
      ] as const,
      wells,
    };
    const [parts] = fittedRack(
      { width: 3, height: 3, front, profile },
      IDENTITY_FRAME,
      level,
    );
    const bounds = groupBounds(parts, G.Upper);
    expect(bounds.hi[1]).toBeCloseTo(front, 5);
    expect(bounds.lo[1]).toBeCloseTo(front - 1, 5);
    const mesh = stripMesh(parts, G.Upper);
    for (const { x, z } of wells) {
      const sample = (dx: number) =>
        depth(mesh, new Vector3(x + dx, front, z), new Vector3(0, 1, 0));
      expect(sample(0)).toBeGreaterThan(0.01);
      expect(sample(0)).toBeLessThan(front - HEEL_INSET);
      expect(sample(0.61)).toBeCloseTo(0, 5);
    }
  },
);

itWithModels(
  'pairs the Victor cap without deleting the mixed armor panel',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['victor-vtr-9b']);
    const rosters = new Map();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    expect(pick.asset.id).toBe('victor-vtr-9d');
    for (const [part, removedTriangles, capTriangles] of [
      [pick.studio, 621, 51],
      [pick.board, 73, 21],
    ] as const) {
      const raw = part.strip.removals.find((r) => r.kind === 'wells')!;
      expect(raw).toMatchObject({
        openings: 4,
        removedTriangles,
        capTriangles,
      });
      expect(raw.face).toBeUndefined();
      const fit = part.paired.find((r) => r.kind === 'wells')!;
      expect(fit.face?.wells).toHaveLength(4);
      expect(fit.reach).toBeCloseTo(0.121, 2);
      const face = fit.face!;
      expect(face.width).toBeCloseTo(2.981, 2);
      expect((plateRoll(face.outline) * 180) / Math.PI).toBeCloseTo(3.709, 1);
      const n = new Vector3(...face.frame.forward);
      expect((Math.atan2(n.x, n.y) * 180) / Math.PI).toBeCloseTo(-11.031, 1);
      expect((Math.asin(n.z) * 180) / Math.PI).toBeCloseTo(10.574, 1);
      const clean = stripMesh(part.strip.surfaces, G.Upper);
      const front = HEEL_INSET + fit.reach!;
      const rest = {
        ...face.frame,
        origin: applyFrame(face.frame, [0, -front, 0]),
      };
      const [parts] = fittedRack(
        { width: face.width, height: face.height, front, profile: face },
        rest,
        part === pick.board ? MountLevel.Board : MountLevel.Studio,
      );
      const weapon = stripMesh(parts, G.Upper);
      for (const well of face.wells!) {
        const point = new Vector3(
          ...applyFrame(face.frame, [well.x, 0, well.z]),
        );
        const room = depth(clean, point, n);
        expect(room).toBeGreaterThan(0.07);
        expect(room).toBeLessThan(0.14);
        // Coarse caps can slope up from the web. Check the actual end of the
        // sleeve against the repaired armor, not just the nominal lip height.
        for (const dx of [-0.5, 0, 0.5]) {
          const at = new Vector3(
            ...applyFrame(face.frame, [well.x + dx * well.radius, 0, well.z]),
          );
          expect(depth(weapon, at, n)).toBeLessThan(depth(clean, at, n));
        }
      }
    }
    expect(pick.studio.paired.find((r) => r.kind === 'wells')!.face).toEqual(
      pick.board.paired.find((r) => r.kind === 'wells')!.face,
    );
    const board = pick.board.strip.removals.find((r) => r.kind === 'wells')!;
    const studio = pick.studio.strip.removals.find((r) => r.kind === 'wells')!;
    const low = board.cappedRack!;
    expect(low.ledge).toBeUndefined();
    expect(
      pairedCappedRack({ ...board, width: board.width * 1.1 }, studio),
    ).toBeUndefined();
    expect(
      pairedCappedRack({ ...board, height: board.height * 0.9 }, studio),
    ).toBeUndefined();
    const noCorners = low.holes.map((w) => ({
      ...w,
      rim: w.rim.map((p) =>
        new Vector3(...p).lerp(new Vector3(...w.mouth), 0.1).toArray(),
      ),
    }));
    expect(
      pairedCappedRack(
        { ...board, cappedRack: { ...low, holes: noCorners } },
        studio,
      ),
    ).toBeUndefined();
  },
  60000,
);

itWithModels.each([
  ['werewolf-wer-lf-004', 6, 25, 0, 0.821],
  ['thunderbolt-iic-unknown', 15, 0, 32, 0.532],
] as const)(
  'retains the tilted face and recesses the web to the original floor on %s',
  async (referenceId, count, roll, pitch, reach) => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([referenceId]);
    const rosters = new Map();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    for (const { strip, paired, original } of [pick.studio, pick.board]) {
      const root = strip.removals.find((r) => r.kind === 'wells')!;
      expect(root?.face?.wells).toHaveLength(count);
      expect(root.reach).toBeCloseTo(reach, 2);
      const face = root.face!;
      expect(isPodProfile(face)).toBe(true);
      expect((plateRoll(face.outline) * 180) / Math.PI).toBeCloseTo(roll, 0);
      const normal = new Vector3(...face.frame.forward);
      expect((Math.asin(normal.z) * 180) / Math.PI).toBeCloseTo(pitch, 0);
      const stripped = stripMesh(strip.surfaces, G.Upper),
        artist = stripMesh(original, G.Upper);
      const point = (x: number, z: number) =>
        new Vector3(...applyFrame(face.frame, [x, 0, z]));
      for (const well of face.wells!) {
        const at = point(well.x, well.z);
        expect(depth(artist, at, normal)).toBeCloseTo(reach, 2);
        expect(depth(stripped, at, normal)).toBeCloseTo(reach, 2);
      }
      const [first] = face.wells!;
      expect(
        depth(stripped, point(first.x * 0.5, first.z * 0.5), normal),
      ).toBeCloseTo(reach, 2);
      expect(paired.find((r) => r.kind === 'wells')?.face?.wells).toHaveLength(
        count,
      );
    }
  },
  60000,
);
