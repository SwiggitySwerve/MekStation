/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { barrelFaces } from '../gallery/barrelAxis';
import { fitBarrels } from '../gallery/barrels';
import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { registerFlankPlates } from '../gallery/cutsFlankPlates';
import { selectsExactly } from '../gallery/cutsShell';
import { registerPodShoulders } from '../gallery/podBounds';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 100;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const titan = galleryPrintFixture('titan-ti-1a', undefined, 'titan-ti-1aj');
const second = galleryPrintFixture(
  'titan-ii-ti-2p',
  undefined,
  'titan-ii-ti-2pa',
);

async function prepare(load: typeof titan) {
  const { studio, board, geometry } = await load();
  return [studio, board].map(({ strip: { surfaces, removals }, paired }) => {
    const { refined } = galleryCutPlan(surfaces, geometry);
    const flanks = registerTorsoCollars(
      surfaces,
      refined,
      paired,
      geometry.configuration,
    );
    const shoulders = registerPodShoulders(surfaces, flanks, paired);
    const cuts = registerFlankPlates(
      surfaces,
      shoulders,
      paired,
      geometry.configuration,
    );
    const mesh = stripMesh(surfaces, G.Upper);
    return {
      surfaces,
      paired,
      cuts,
      mesh,
      geometry,
      shoulders,
      flanks,
      removals,
    };
  });
}

const prepared = new Map<typeof titan, ReturnType<typeof prepare>>();
async function* fitted(load: typeof titan) {
  if (!prepared.has(load)) prepared.set(load, prepare(load));
  yield* await prepared.get(load)!;
}

const vertices = (body: IStripMesh, shell: number) =>
  barrelFaces(body, { kind: 'shell', shell }, 1)
    .flat()
    .map((v) => v.toArray().join(','));

function expectAttachedBar(mesh: IStripMesh, after: IStripMesh) {
  const bar = (body: IStripMesh) =>
    body.shells.filter(
      (p) => p.lo[2] > 49 && p.hi[1] < 0 && p.lo[0] < -14 && p.hi[0] > 14,
    );
  const before = bar(mesh);
  const kept = bar(after);
  expect(before).toHaveLength(1);
  expect(kept).toHaveLength(1);
  const survived = new Set(vertices(after, kept[0].id));
  expect(vertices(mesh, before[0].id).every((v) => survived.has(v))).toBe(true);
  const neighbors = new ShellContacts(after).neighbors(kept[0].id);
  expect(neighbors.some((id) => after.shells[id].lo[2] < 35)).toBe(true);
  return kept[0];
}

for (const [name, load] of [
  ['Titan', titan],
  ['Titan II', second],
] as const) {
  itWithModels(
    'stands the table-size stock laser out of the simplified roof sleeve for ' +
      name,
    async () => {
      const { board, geometry } = await load();
      const { surfaces, removals } = board.strip;
      const { refined } = galleryCutPlan(surfaces, geometry);
      const seats = fitBarrels(
        board.paired,
        fitGallerySeats(surfaces, geometry, refined, removals),
      );
      const seat = seats.find((s) => s.id === 'hd-front')!;
      const { frame, reach } = board.paired.find(
        (r) => r.location === L.HEAD,
      )!.axis!;
      const [x, , z] = applyFrame(frame, [0, -reach, 0]);
      const mesh = stripMesh(surfaces, G.Upper);
      const shell = frontFace(mesh, undefined, x, z, 1).shell!;
      const roof = barrelFaces(mesh, { kind: 'shell', shell }, 1);
      const local = invertFrame({ ...seat.anchor.rest, scale: 1 });
      const span = (points: readonly (readonly number[])[], axis: number) => {
        const values = points.map((p) => p[axis]);
        return Math.max(...values) - Math.min(...values);
      };
      const sleeve = roof
        .flat()
        .map((v) => applyFrame(local, v.toArray() as [number, number, number]));
      const gun = seatHardware(
        seat,
        ['laser.s2'],
        MountLevel.Board,
        SIZING,
      ).weapons[0].flatMap(({ positions }) =>
        Array.from({ length: positions.length / 3 }, (_, i) =>
          applyFrame(local, [
            positions[3 * i],
            positions[3 * i + 1],
            positions[3 * i + 2],
          ]),
        ),
      );
      const size = gunExtents('laser.s2', MountLevel.Board, SIZING);
      expect(span(gun, 0)).toBeCloseTo(size.width, 4);
      expect(span(gun, 2)).toBeCloseTo(size.height, 4);
      // The sleeve is printed armour. It no longer sets the gun's thickness.
      expect(size.width).toBeGreaterThan(span(sleeve, 0));
      expect(size.height).toBeGreaterThan(span(sleeve, 2));
    },
    90000,
  );

  itWithModels(
    'keeps the inboard forearm laser when only the hand is lost for ' + name,
    async () => {
      for await (const { cuts, paired } of fitted(load)) {
        for (const [arm, hand] of [
          [L.LEFT_ARM, S.LEFT_HAND],
          [L.RIGHT_ARM, S.RIGHT_HAND],
        ] as const) {
          const wrist = cuts.find((c) => c.section === hand)!;
          const contacts = paired
            .filter((r) => r.location === arm)
            .map((r) => r.center[1]);
          expect(contacts.length).toBeGreaterThan(1);
          expect(wrist.plane.point[1]).toBeGreaterThan(Math.max(...contacts));
        }
      }
    },
    90000,
  );
  itWithModels(
    'keeps the complete rear roof bar attached to the spine on head loss for ' +
      name,
    async () => {
      for await (const { surfaces, paired, cuts, mesh } of fitted(load)) {
        const result = segmentBodySurfaces(surfaces, [S.HEAD], cuts);
        const after = stripMesh(result.surfaces, G.Upper);
        expectAttachedBar(mesh, after);
        const {
          center: [x, y, z],
        } = paired.find((r) => r.location === L.HEAD)!;
        expect(frontFace(after, undefined, x, z, 1).depth).toBeLessThan(
          y - 0.25,
        );
        expect(after.protectedFaces.size).toBe(0);
      }
    },
    90000,
  );

  itWithModels(
    'keeps the intact rear torso sockets seated below the crossbar for ' + name,
    async () => {
      for await (const {
        surfaces,
        cuts,
        geometry,
        shoulders,
        flanks,
        removals,
      } of fitted(load)) {
        const torso = [S.LEFT_TORSO, S.RIGHT_TORSO];
        // Register damage only after fitting the two measured patches.
        const intact = shoulders
          .filter((c) => !torso.includes(c.section))
          .concat(flanks.filter((c) => torso.includes(c.section)));
        const rear = (plan: typeof shoulders) =>
          fitGallerySeats(surfaces, geometry, plan, removals).filter(
            (s) => s.id === 'lt-rear' || s.id === 'rt-rear',
          );
        const seats = rear(shoulders);
        expect(seats).toHaveLength(2);
        expect(seats).toEqual(rear(intact));
        for (const side of torso) {
          const loss = segmentBodySurfaces(
            surfaces,
            sectionSubtree(side),
            cuts,
          );
          const after = stripMesh(loss.surfaces, G.Upper);
          for (const seat of seats) {
            const [x, y, z] = seatContact(seat);
            const hit = frontFace(after, undefined, x, z, -1);
            if (seat.section === side) expect(hit.shell).toBeUndefined();
            else expect(hit.depth).toBeCloseTo(-y, 3);
          }
        }
      }
    },
    90000,
  );

  itWithModels(
    'keeps the full center-supported crossbar above either or both lost flanks for ' +
      name,
    async () => {
      for await (const { surfaces, cuts, mesh } of fitted(load)) {
        for (const sides of [
          [S.LEFT_TORSO],
          [S.RIGHT_TORSO],
          [S.LEFT_TORSO, S.RIGHT_TORSO],
        ]) {
          const omitted = sides.flatMap((id) => sectionSubtree(id));
          const result = segmentBodySurfaces(surfaces, omitted, cuts);
          const after = stripMesh(result.surfaces, G.Upper);
          const bar = expectAttachedBar(mesh, after);
          for (const side of sides) {
            const { plane } = cuts.find((c) => c.section === side)!;
            const sign = plane.normal[0];
            const outside = after.shells.filter(
              (p) =>
                sign * ((sign > 0 ? p.hi[0] : p.lo[0]) - plane.point[0]) > 1e-5,
            );
            expect(outside.map((p) => p.id)).toEqual([bar.id]);
          }
          const active = cuts.filter((c) => omitted.includes(c.section));
          expect(countOpenSeams(surfaces, result.surfaces, active)).toBe(0);
        }
      }
    },
    90000,
  );
}

itWithModels(
  'removes the separate fixture in front of the Titan II crossbar only with the right torso',
  async () => {
    for await (const { surfaces, cuts, mesh } of fitted(second)) {
      const dome = mesh.shells.filter(
        (s) => s.lo[0] > 3 && s.lo[1] > -2 && s.lo[2] > 46 && s.hi[2] > 51,
      );
      expect(dome).toHaveLength(1);
      const original = vertices(mesh, dome[0].id);
      expect(original.length).toBeGreaterThan(0);
      for (const side of [S.LEFT_TORSO, S.RIGHT_TORSO, S.HEAD]) {
        const result = segmentBodySurfaces(
          surfaces,
          sectionSubtree(side),
          cuts,
        );
        const after = stripMesh(result.surfaces, G.Upper);
        const points = new Set<string>();
        for (let i = 0; i < after.positions.length; i += 3)
          points.add(after.positions.subarray(i, i + 3).join(','));
        expect(original.filter((p) => points.has(p)).length).toBe(
          side === S.RIGHT_TORSO ? 0 : original.length,
        );
      }
    }
  },
  90000,
);

itWithModels(
  'removes all twelve fingers and palm shells of each Titan fist without touching adjacent forearm mounts',
  async () => {
    for await (const { surfaces, cuts, mesh } of fitted(titan)) {
      for (const [sign, upper, elbow, hand] of [
        [-1, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND],
        [1, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, S.RIGHT_HAND],
      ] as const) {
        const arm = mesh.shells.filter(
          (s) => sign * (sign < 0 ? s.hi[0] : s.lo[0]) > 8,
        );
        const forearm = arm.filter((s) => s.hi[2] < 38);
        const fist = forearm.filter((s) => s.lo[1] > 11);
        expect([arm.length, forearm.length, fist.length]).toEqual([15, 14, 12]);
        for (const [section, shells] of [
          [upper, arm],
          [elbow, forearm],
          [hand, fist],
        ] as const) {
          const cut = cuts.find((c) => c.section === section)!;
          expect(selectsExactly(surfaces, mesh, cut, shells)).toBe(true);
        }
      }
    }
  },
  90000,
);
