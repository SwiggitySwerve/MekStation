/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { makeSeat } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { steppedBankMouths } from '../gallery/tripodBanks';
import { pairedTripodRacks } from '../gallery/tripodRacks';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function loadPrint() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs(['ares-ars-v1-zeus']);
  const rosters = new Map<string, IGalleryRoster>();
  for (const variant of job.body.variantIds)
    rosters.set(variant, await readGalleryRoster(variant, C.TRIPOD));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  return { print, roster: rosters.get('ares-ars-v1b-hades')! };
}
let cached: ReturnType<typeof loadPrint> | undefined;
const hades = () => (cached ??= loadPrint());

itWithModels(
  'rechecks all sixteen Hades launcher mouths on the matching original, never the cockpit between them',
  async () => {
    const { print } = await hades();
    for (const { original, strip, paired } of [print.studio, print.board]) {
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      let count = 0;
      for (const root of paired.filter(
        (r) => r.openings === 5 || r.openings === 2,
      )) {
        const section =
          root.location === L.CENTER_TORSO
            ? S.CENTER_TORSO
            : root.location === L.LEFT_TORSO
              ? S.LEFT_TORSO
              : S.RIGHT_TORSO;
        const seat = makeSeat({
          sample: {
            at: root.center,
            group: G.Upper,
            section,
            location: root.location,
            incidence: 1,
            pixel: 0,
          },
          scale: 0.54,
          score: 0,
          forward: [0, 1, 0],
          up: [0, 0, 1],
        });
        const mouths = steppedBankMouths(root, seat, before);
        expect(mouths).toHaveLength(root.openings!);
        for (const {
          origin: [x, y, z],
          direction,
          radius,
        } of mouths!) {
          expect(direction).toEqual([0, 1, 0]);
          expect(radius).toBeCloseTo(0.203, 2);
          expect(Math.abs(x)).toBeGreaterThan(2.5);
          for (const [dx, dz] of [
            [0, 0],
            [radius / 2, 0],
            [-radius / 2, 0],
            [0, radius / 2],
            [0, -radius / 2],
          ]) {
            expect(
              frontFace(after, undefined, x + dx, z + dz, 1).depth,
            ).toBeLessThan(y);
          }
          count++;
        }
        expect(
          steppedBankMouths(
            { ...root, stockPiece: { ...root.stockPiece!, style: 'laser.s2' } },
            seat,
            before,
          ),
        ).toBeUndefined();
        expect(
          steppedBankMouths(
            {
              ...root,
              center: [root.center[0], root.center[1] + 1, root.center[2]],
            },
            seat,
            before,
          ),
        ).toBeUndefined();
        expect(steppedBankMouths(root, seat, after)).toBeUndefined();
      }
      expect(count).toBe(16);
    }
  },
  60000,
);

itWithModels(
  'lifts replacements to the printed lip only where coarse torso armor closes the measured insert',
  async () => {
    const { print } = await hades();
    for (const { paired } of [print.studio, print.board]) {
      const lips = paired.filter((r) => r.opticRim);
      expect(lips).toHaveLength(5);
      let affected = 0;
      for (const root of lips) {
        expect(root.opticRim!.extension).toBeCloseTo(0.21, 2);
        const style =
          Math.abs(root.center[0]) > 5 ? 'laser.er.s2' : 'laser.er.s1';
        const blocked =
          root.location === L.CENTER_TORSO ||
          (root.location === L.RIGHT_TORSO && style === 'laser.er.s2') ||
          (root.location === L.LEFT_TORSO && style === 'laser.er.s1');
        expect(root.opticRim!.styles.includes(style)).toBe(blocked);
        if (blocked) affected++;
      }
      expect(affected).toBe(3);
    }
  },
  60000,
);

itWithModels(
  'pairs five real Hades chest laser inserts with their original support, preserving the glass',
  async () => {
    const { print } = await hades();
    for (const { paired, strip } of [print.studio, print.board]) {
      expect(paired).toHaveLength(14);
      const after = stripMesh(strip.surfaces, G.Upper);
      for (const [location, xs] of [
        [L.LEFT_TORSO, [-5.77, -3.94]],
        [L.RIGHT_TORSO, [5.76, 3.93]],
        [L.CENTER_TORSO, [0]],
      ] as const) {
        const outlets = paired.filter(
          (r) => r.location === location && !r.openings,
        );
        expect(outlets).toHaveLength(xs.length);
        for (const x of xs) {
          const root = outlets.find((r) => Math.abs(r.center[0] - x) < 0.1)!;
          if (paired === print.studio.paired)
            expect(root.stockPiece?.style).toMatch(/^laser\.er\.s/);
          expect(root.axis?.frame.forward[1]).toBeGreaterThan(0.999);
          expect(Math.abs(root.center[2] - 30.52)).toBeLessThan(0.13);
          const [a, b, c] = root.center;
          expect(frontFace(after, undefined, a, c, 1).depth).toBeCloseTo(b, 3);
        }
      }
    }
  },
  60000,
);

itWithModels(
  'measures the stepped 5 + 2 side racks and split center pair without guessing a flat chest',
  async () => {
    const { print } = await hades();
    for (const { original, strip, paired } of [print.studio, print.board]) {
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      for (const [location, side] of [
        [L.LEFT_TORSO, -1],
        [L.RIGHT_TORSO, 1],
      ] as const) {
        const racks = paired.filter(
          (r) => r.location === location && r.openings,
        );
        expect(racks.map((r) => r.openings).sort()).toEqual([2, 5]);
        for (const [xs, z] of [
          [[3.94, 5.02, 6.11, 7.2, 8.28], 33.92],
          [[4.38, 5.46], 28.83],
        ] as const) {
          const backing = xs.map(
            (x) => frontFace(after, undefined, x * side, z, 1).depth,
          );
          expect(backing[0] - backing[backing.length - 1]).toBeGreaterThan(
            xs.length === 5 ? 5 : 0.85,
          );
          for (const [i, x] of xs.entries()) {
            expect(
              frontFace(before, undefined, x * side, z, 1).depth,
            ).toBeGreaterThan(backing[i] + 0.38);
          }
        }
      }
      expect(
        paired.filter((r) => r.location === L.CENTER_TORSO && r.openings === 2),
      ).toHaveLength(1);
      for (const x of [-2.55, 2.55])
        expect(
          frontFace(before, undefined, x, 32.9, 1).depth -
            frontFace(after, undefined, x, 32.9, 1).depth,
        ).toBeGreaterThan(0.4);
    }
  },
  60000,
);

itWithModels(
  'keeps the Hades wrist and both high launchers separate through a detail switch',
  async () => {
    const { print } = await hades();
    for (const { paired, strip } of [print.studio, print.board]) {
      const optic = paired.find(
        (r) => r.location === L.RIGHT_ARM && !r.openings,
      );
      expect(optic?.stockPiece?.style).toBe('ppc.emp.s3');
      expect(optic?.axis).toBeDefined();
      expect(optic!.center[0]).toBeGreaterThan(25);
      expect(optic!.center[2]).toBeCloseTo(25.57, 0);
      const [x, y, z] = optic!.center;
      expect(
        frontFace(stripMesh(strip.surfaces, G.Upper), undefined, x, z, 1).depth,
      ).toBeCloseTo(y, 3);
      const bare = stripMesh(strip.surfaces, G.Upper);
      for (let i = 0; i < 8; i++) {
        const theta = (i * Math.PI) / 4;
        expect(
          frontFace(
            bare,
            undefined,
            x + 0.24 * Math.cos(theta),
            z + 0.24 * Math.sin(theta),
            1,
          ).depth,
        ).toBeCloseTo(y, 2);
      }
      expect(
        paired.find((r) => r.location === L.LEFT_ARM && !r.openings)?.stockPiece
          ?.style,
      ).toBe('autocannon.ultra.s2.r10');
    }
  },
  60000,
);

itWithModels(
  'matches both Hades MRM-20s to the raised, inward-rolled shoulder plates at both detail levels',
  async () => {
    const { print } = await hades();
    expect(print.asset.id).toBe('ares-ars-v1b-hades');
    for (const { original, strip, paired } of [print.studio, print.board]) {
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      const racks = paired.filter((r) => r.openings === 20);
      expect(racks).toHaveLength(2);
      expect(
        strip.warnings.some((w) => w.startsWith('strip-launcher:Left Torso')),
      ).toBe(false);
      expect(
        strip.warnings.some((w) => w.includes('strip-launcher:Left Arm')),
      ).toBe(false);
      expect(surfaceDigest(original.filter((s) => s.material === M.Eye))).toBe(
        surfaceDigest(strip.surfaces.filter((s) => s.material === M.Eye)),
      );
      for (const [location, side] of [
        [L.LEFT_ARM, -1],
        [L.RIGHT_ARM, 1],
      ] as const) {
        const root = racks.find((r) => r.location === location)!;
        expect(root.kind).toBe('wells');
        const { face } = root;
        expect(face?.wells).toHaveLength(20);
        expect(root.reach).toBeCloseTo(0.34, 1);
        expect(face!.frame.up[0]).toBeCloseTo(side * 0.284, 2);
        expect(face!.frame.up[2]).toBeCloseTo(0.959, 2);
        expect(face!.frame.forward[1]).toBeCloseTo(1, 3);
        expect(root.center[0]).toBeCloseTo(side * 16.18, 1);
        expect(root.center[1]).toBeCloseTo(-3.057, 2);
        expect(Math.abs(root.center[2] - 39.94)).toBeLessThan(0.03);
        let observed = 0;
        for (const well of face!.wells!) {
          const [x, , z] = applyFrame(face!.frame, [well.x, 0, well.z]);
          const source = frontFace(before, undefined, x, z, 1).depth;
          if (source < root.center[1] - 0.08) observed++;
          expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(
            root.center[1],
            1,
          );
        }
        expect(observed).toBeGreaterThanOrEqual(
          original === print.studio.original ? 20 : 10,
        );
      }
    }
  },
  60000,
);

itWithModels(
  'seats the left Ultra on the complete twin-mouth casting instead of its small upper insert',
  async () => {
    const { print } = await hades();
    for (const { original, strip, paired } of [print.studio, print.board]) {
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      const gun = paired.find((r) => r.location === L.LEFT_ARM && !r.openings)!;
      expect(gun.width).toBeGreaterThan(4.5);
      const [x, y, z] = gun.center;
      expect(x).toBeCloseTo(-16.57, 1);
      expect(z).toBeCloseTo(27.8, 1);
      expect(frontFace(before, undefined, x, z, 1).depth).toBeGreaterThan(11.3);
      expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
      expect(y).toBeGreaterThan(9.6);
      expect(y).toBeLessThan(9.9);
      expect(gun.reach! + y).toBeCloseTo(12.196, 2);
      expect(
        strip.removals.reduce(
          (sum, r) =>
            sum +
            r.removedTriangles -
            r.capTriangles +
            (r.wristRepair?.removedTriangles ?? 0) -
            (r.wristRepair?.capTriangles ?? 0) -
            2 * (r.restoredEdges ?? 0),
          0,
        ),
      ).toBe((before.indices.length - after.indices.length) / 3);
    }
  },
  60000,
);

itWithModels(
  'declines a rear launcher or displaced board shoulder without modifying either input',
  async () => {
    const { print, roster } = await hades();
    const status = rosterStatus(roster, false);
    const strip = (s: typeof print.studio.original) =>
      stripGalleryWeapons(s, print.geometry, roster.loadout);
    const high = strip(print.studio.original),
      low = strip(print.board.original);
    const before = [high, low].map((r) => surfaceDigest(r.surfaces));
    const originals = [print.studio.original, print.board.original] as const;
    expect(
      pairedTripodRacks(high, low, print.geometry, status, ...originals),
    ).toBeDefined();
    const weapons = status.weapons.map((w) =>
      w.location === L.RIGHT_ARM ? { ...w, isRearMounted: true } : w,
    );
    expect(
      pairedTripodRacks(
        high,
        low,
        print.geometry,
        { ...status, weapons },
        ...originals,
      ),
    ).toBeUndefined();
    const shifted = low.surfaces.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) =>
        i % 3 === 0 && v > 10 && s.positions[i + 2] > 36 ? v + 1 : v,
      ),
    }));
    expect(
      pairedTripodRacks(
        high,
        { ...low, surfaces: shifted },
        print.geometry,
        status,
        ...originals,
      ),
    ).toBeUndefined();
    expect([high, low].map((r) => surfaceDigest(r.surfaces))).toEqual(before);
  },
  60000,
);
