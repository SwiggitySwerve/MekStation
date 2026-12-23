/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { isDeepStrictEqual } from 'node:util';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedArmClusters } from '../gallery/armClusters';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const cases = [
  {
    ref: 'scarecrow-ucu-f4',
    model: 'scarecrow-ucu-f4r-hobbled-scarecrow',
    bilateral: true,
    paired: 10,
    requested: 12,
    count: 2,
    // Probe guns without a clear place, at each level.
    probes: { board: [], studio: [] },
  },
  {
    ref: 'juggernaut-jg-r9t1',
    model: 'juggernaut-build-1',
    bilateral: false,
    paired: 19,
    requested: 26,
    count: 4,
    // The table lens is wider than the printed hole; only the board mesh
    // stands in front of it.
    probes: { board: ['blocked:la-front-3[0]'], studio: [] },
  },
];
for (const sample of cases) {
  itWithModels(
    sample.ref +
      ' requires complete arm sleeves and matching support at both levels',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([sample.ref]);
      const rosters = new Map<string, IGalleryRoster>();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, C.BIPED));
      const print = selectGalleryPrint(job, recipes, rosters, directory);
      const { geometry, score } = print;
      const { roster, status } = print.stock.find(
        (s) => s.id === print.stockId,
      )!;
      const high = print.studio.original,
        low = print.board.original;
      const strip = (surfaces: typeof low) =>
        stripGalleryWeapons(surfaces, geometry, roster.loadout);
      const highStrip = strip(high),
        lowStrip = strip(low);
      const check = (board: typeof low, requirements = status) => {
        return pairedArmClusters(
          { high: highStrip, low: board === low ? lowStrip : strip(board) },
          {
            studio: high,
            board,
            geometry,
            roster,
            status: requirements,
            identified: score.identified,
          },
        );
      };
      const before = [surfaceDigest(high), surfaceDigest(low)];
      const observed = check(low);
      expect(!!observed).toBe(true);
      if (sample.bilateral) {
        for (const [original, bare] of [
          [high, observed!.high],
          [low, observed!.low],
        ] as const) {
          const chin = bare.removals.find((r) => r.location === L.HEAD);
          expect(chin?.axis).toBeDefined();
          const [x, y, z] = chin!.center;
          const beforeMesh = stripMesh(original, G.Upper),
            afterMesh = stripMesh(bare.surfaces, G.Upper);
          expect(
            frontFace(beforeMesh, undefined, x, z, 1).depth,
          ).toBeGreaterThan(y + 1.5);
          expect(frontFace(afterMesh, undefined, x, z, 1).depth).toBeCloseTo(
            y,
            4,
          );
          expect(frontFace(beforeMesh, undefined, 0, 40, 1).depth).toBeCloseTo(
            frontFace(afterMesh, undefined, 0, 40, 1).depth,
            6,
          );
          // The artist's chin housing extends below the barrel. A sealed
          // cut through its floor can leave a floating cap in front of CT.
          const cuts = galleryCutPlan(bare.surfaces, geometry).refined;
          const headless = segmentBodySurfaces(bare.surfaces, [S.HEAD], cuts);
          const remainder = stripMesh(headless.surfaces, G.Upper);
          const fragment = remainder.shells.filter(
            (s) => s.lo[0] > -2 && s.hi[0] < 2 && s.lo[1] > 10 && s.hi[2] > 36,
          );
          expect(fragment.map((s) => s.triangles.length)).toEqual([]);
          expect(
            frontFace(remainder, undefined, 0, 36.7, 1).depth,
          ).toBeLessThan(10);
        }
        const shiftedChin = low.map((s) => {
          if (s.group !== G.Upper) return s;
          const positions = s.positions.slice();
          for (let i = 0; i < positions.length; i += 3) {
            if (
              Math.abs(positions[i]) < 1.11 &&
              positions[i + 1] > 16.1 &&
              positions[i + 2] < 39
            )
              positions[i] += 0.35;
          }
          return { ...s, positions };
        });
        const rejected = check(shiftedChin);
        expect(
          rejected?.high.removals.filter((r) => r.location === L.HEAD),
        ).toEqual([]);
        expect(rejected?.high.warnings).toContain(
          'strip-ambiguous:Head:front:3/1',
        );
        const reversed = check(low, {
          ...status,
          weapons: status.weapons.map((w) =>
            w.location === L.HEAD ? { ...w, isRearMounted: true } : w,
          ),
        });
        expect(
          reversed?.low.removals.filter((r) => r.location === L.HEAD),
        ).toEqual([]);
      }
      if (!sample.bilateral) {
        // The original board pass removed a finger segment and both
        // levels cut into the blank right forearm. Keep every vertex
        // of the hand and the armored opposite forearm in both prints.
        const protectedCorners = (body: typeof low, hand: boolean) => {
          const { indices, positions } = stripMesh(body, G.Upper);
          const points: number[] = [];
          for (const v of indices) {
            const i = 3 * v;
            const x = positions[i],
              y = positions[i + 1],
              z = positions[i + 2];
            if (hand ? x < -13 && y > 17 : x > 13 && z < 31)
              points.push(x, y, z);
          }
          return points;
        };
        for (const [original, bare] of [
          [high, observed!.high.surfaces],
          [low, observed!.low.surfaces],
        ] as const) {
          for (const hand of [true, false]) {
            const originalPoints = protectedCorners(original, hand);
            expect(originalPoints.length).toBeGreaterThan(0);
            expect(
              isDeepStrictEqual(protectedCorners(bare, hand), originalPoints),
            ).toBe(true);
          }
        }
      }
      expect(
        check(low, {
          ...status,
          weapons: [
            ...status.weapons,
            status.weapons.find((w) => w.location === L.LEFT_ARM)!,
          ],
        }) === undefined,
      ).toBe(true);
      const protectedArm = low.map((s) =>
        s.group === G.Upper && s.material === M.Weapon
          ? { ...s, material: M.Glint }
          : s,
      );
      expect(check(protectedArm) === undefined).toBe(true);
      const shifted = low.map((s) => {
        if (s.group !== G.Upper) return s;
        const positions = s.positions.slice();
        for (let j = 2; j < positions.length; j += 3) positions[j] += 0.5;
        return { ...s, positions };
      });
      expect(check(shifted) === undefined).toBe(true);
      expect([surfaceDigest(high), surfaceDigest(low)]).toEqual(before);
    },
    90000,
  );
  itWithModels(
    sample.ref +
      ' recovers the actual recessed arm bank and leaves unsupported armor intact',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([sample.ref]);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe(sample.model);
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        paired: sample.paired,
        requested: sample.requested,
        removals: false,
        geometry: false,
        sections: true,
        custom: sample.probes.board.length === 0,
      });
      expect(record.variants).toHaveLength(sample.count);
      await expectListedGaps(record);
      for (const level of ['board', 'studio'] as const) {
        const { table, removals, warnings, registrationIssues, damage } =
          record.levels[level];
        const { customIssues, probeIssues } = record.levels[level];
        expect(customIssues).toEqual(sample.probes[level]);
        expect(probeIssues).toEqual(sample.probes[level]);
        expect(damage.lost).toContain('probe-Left Arm-front');
        expect(damage.surviving).toContain('probe-Right Arm-front');
        if (sample.bilateral) {
          expect(warnings).toEqual([
            'strip-launcher:Left Leg:front:0/1',
            'strip-launcher:Right Leg:front:0/1',
          ]);
          expect(registrationIssues).toEqual([]);
          expect(record.checks.registration).toBe(true);
          const matches = record.alignment.filter(
            (a) => a.level === level && a.source === 'Measured barrel',
          );
          expect(matches).toHaveLength(10);
          const depth = (item: string) =>
            matches.find((a) => a.instanceId?.includes(item))!.depth!;
          expect(depth('Head:er-flamer')).toBeCloseTo(
            level === 'studio' ? 2.106 : 2.118,
            2,
          );
          expect(depth('Center Torso:er-flamer')).toBeGreaterThan(7);
          expect(depth('Center Torso:er-medium-laser')).toBeLessThan(2.1);
          // Both B-pods are previews. The shin plates have different
          // inclinations, so a mirrored or horizontal bracket misses one.
          const shins = table.hardpoints.filter((s) =>
            [L.LEFT_LEG, L.RIGHT_LEG].includes(s.location),
          );
          expect(shins).toHaveLength(2);
          for (const seat of shins) {
            const left = seat.location === L.LEFT_LEG;
            const { forward, scale } = seat.anchor.rest;
            const yaw = Math.atan2(forward[0], forward[1]);
            expect((yaw * 180) / Math.PI).toBeCloseTo(left ? 10 : 20, 2);
            expect((Math.asin(forward[2]) * 180) / Math.PI).toBeCloseTo(
              left ? 25 : 10,
              2,
            );
            expect(scale).toBeCloseTo(shins[0].anchor.rest.scale, 6);
            expect(scale).toBeGreaterThan(0.6);
            const [x, y, z] = seatContact(seat);
            const expected = left
              ? level === 'studio'
                ? [-6.0497, 5.3019, 12.4346]
                : [-6.0817, 5.3299, 12.5003]
              : level === 'studio'
                ? [10.7142, 9.1733, 11.1939]
                : [10.7724, 9.2261, 11.2278];
            for (const [i, v] of [x, y, z].entries())
              expect(v).toBeCloseTo(expected[i], 3);
          }
        }
        for (const location of [L.LEFT_ARM, L.RIGHT_ARM]) {
          const roots = removals.filter((r) => r.location === location);
          if (!sample.bilateral && location === L.RIGHT_ARM) {
            expect(roots).toHaveLength(0);
            expect(warnings).toContain('strip-unresolved:Right Arm:front:0/2');
            continue;
          }
          expect(roots).toHaveLength(3);
          expect(
            roots.every(
              (r) => r.kind === 'shell' && r.axis && r.capTriangles === 0,
            ),
          ).toBe(true);
          expect(warnings.some((w) => w.includes(location))).toBe(false);
          expect(registrationIssues.some((w) => w.includes(location))).toBe(
            false,
          );
          const slots = table.hardpoints.filter((s) => s.location === location);
          expect(slots).toHaveLength(3);
          if (!sample.bilateral) {
            const mounts = slots.map(
              (s) =>
                record.alignment.find(
                  (a) => a.level === level && a.seat === s.id,
                )!,
            );
            expect(mounts[0].depth!).toBeGreaterThan(mounts[2].depth!);
            expect(mounts[1].depth!).toBeGreaterThan(mounts[2].depth!);
          }
          for (const slot of slots) {
            const placed = record.alignment.filter(
              (s) => s.level === level && s.seat === slot.id,
            );
            expect(placed).toHaveLength(1);
            const [gun] = placed;
            expect(gun.source).toBe('Measured barrel');
            expect(gun.width).toBeGreaterThan(sample.bilateral ? 1.8 : 1.4);
            expect(gun.depth).toBeGreaterThan(0.15);
            expect(gun.depth).toBeLessThan(0.5);
            expect(gun.pitch).toBeCloseTo(sample.bilateral ? 0 : -4.42, 1);
            expect(damage.omittedSections.includes(slot.section)).toBe(
              location === L.LEFT_ARM,
            );
          }
        }
      }
    },
    90000,
  );
}
