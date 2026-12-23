/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { barrelFaces, type Face } from '../gallery/barrelAxis';
import { pairedForearmLaser } from '../gallery/forearmLaser';
import { forearmLaserProfile } from '../gallery/forearmLaserProfile';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { galleryBounds, stripMesh } from '../gallery/stripMesh';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const cases = [
  {
    ref: 'cossack-c-sk1',
    print: 'cossack-standing',
    identified: false,
    arm: L.LEFT_ARM,
    section: S.LEFT_FOREARM,
    group: G.Upper,
    rack: 6,
    variants: 2,
    heel: [-4.51, 22.74, 35],
    tip: [-3.59, 25.22, 35.35],
    direction: [0.345, 0.929, 0.133],
    extent: 25.33,
    reach: 2.665,
  },
  {
    ref: 'hornet-hnt-151',
    print: 'hornet-hnt-171',
    identified: true,
    arm: L.RIGHT_ARM,
    section: S.RIGHT_UPPER_ARM,
    group: G.Lower,
    rack: 5,
    variants: 6,
    heel: [14.19, 9.064, 38.657],
    tip: [14.19, 10.86, 38.657],
    direction: [0, 1, 0],
    extent: 10.86,
    reach: 1.796,
  },
] as const;

for (const sample of cases) {
  itWithModels(
    sample.print + ' requires visible optical relief on the measured shaft',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs([sample.ref]);
      const asset = job.body.models.find((m) => m.id === sample.print)!;
      const source = readGalleryLevel(asset, 'studio', directory);
      const { height } = galleryBounds(source);
      const mesh = stripMesh(source, sample.group);
      const shell = frontFace(
        mesh,
        undefined,
        sample.tip[0],
        sample.tip[2],
        1,
      ).shell!;
      const faces = barrelFaces(mesh, { kind: 'shell', shell }, 1);
      const measure = (part: readonly Face[]) =>
        forearmLaserProfile(part, mesh.shells[shell].hi[1], height, true);
      const axis = measure(faces);
      expect(axis).toBeDefined();
      // The receiver and its shoulder still fit if a flat plate masks
      // the optical recess. That silhouette alone cannot establish a gun.
      const corner = (x: number, z: number) =>
        new Vector3().fromArray(
          applyFrame(axis!.frame, [
            x * axis!.width * 0.31,
            0,
            z * axis!.height * 0.31,
          ]),
        );
      const a = corner(-1, -1),
        b = corner(-1, 1),
        c = corner(1, 1),
        d = corner(1, -1);
      expect(measure([...faces, [a, b, c], [c, d, a]])).toBeUndefined();
    },
  );
  itWithModels(
    sample.print +
      ' keeps the carrier and rejects competing, shielded or shifted evidence',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([sample.ref]);
      const rows = new Map<string, IGalleryRoster>();
      for (const id of job.body.variantIds)
        rows.set(id, await readGalleryRoster(id, C.BIPED));
      const choice = selectGalleryPrint(job, recipes, rows, directory);
      const { roster, status } = choice.stock.find(
        (s) => s.id === choice.stockId,
      )!;
      const [high, low] = [choice.studio, choice.board].map(({ original }) =>
        stripGalleryWeapons(original, choice.geometry, roster.loadout),
      );
      const before = [high, low].map((r) => surfaceDigest(r.surfaces));
      const paired = pairedForearmLaser(high, low, choice.geometry, status);
      expect(paired).toBeDefined();
      for (const [base, result] of [
        [high, paired!.high],
        [low, paired!.low],
      ] as const) {
        expect(result.removals.slice(0, -1)).toEqual(base.removals);
        const shells = (r: typeof base) =>
          stripMesh(r.surfaces, sample.group).shells;
        const src = shells(base),
          bare = shells(result);
        expect(bare).toHaveLength(src.length);
        // Identify only the single carrier by its original envelope. Every
        // remaining shell must preserve all bounds and its full face count.
        const unchanged = (s: (typeof src)[number]) =>
          [...s.lo, ...s.hi, s.triangles.length].join();
        const names = new Set(bare.map(unchanged));
        const changed = src.filter((s) => !names.has(unchanged(s)));
        expect(changed).toHaveLength(1);
        expect(changed[0].hi[1]).toBeCloseTo(sample.extent, 1);
        const retained = bare.find((s) => s.lo[1] === changed[0].lo[1]);
        expect(retained?.hi[1]).toBeLessThan(sample.tip[1] - 1.5);
        expect(retained?.lo).toEqual(changed[0].lo);
      }
      const gun = status.weapons.find((w) => w.location === sample.arm)!;
      expect(
        pairedForearmLaser(high, low, choice.geometry, {
          ...status,
          weapons: [...status.weapons, gun],
        }),
      ).toBeUndefined();
      const altered = low.surfaces.map((s) => {
        const positions = s.positions.slice();
        for (let i = 2; i < positions.length; i += 3) positions[i] += 0.4;
        return { ...s, positions };
      });
      const shielded = low.surfaces.map((s) =>
        s.material === M.Weapon ? { ...s, material: M.Glint } : s,
      );
      for (const surfaces of [altered, shielded])
        expect(
          pairedForearmLaser(
            high,
            { ...low, surfaces },
            choice.geometry,
            status,
          )?.high.removals.at(-1),
        ).toBeUndefined();
      expect([high, low].map((r) => surfaceDigest(r.surfaces))).toEqual(before);
    },
    90000,
  );
  itWithModels(
    sample.print +
      ' seats the arm laser in the original sleeve at both resolutions',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([sample.ref]);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe(sample.print);
      expect(record.selection.identified).toBe(sample.identified);
      expect(record.approved).toBe(false);
      if (!sample.identified)
        expect(record.review).toContain('strip-unlabeled:' + sample.print);
      expect(record.variants).toHaveLength(sample.variants);
      await expectListedGaps(record);
      for (const level of [MountLevel.Studio, MountLevel.Board]) {
        const result = record.levels[level];
        const roots = result.removals.filter((r) => r.location === sample.arm);
        expect(roots).toHaveLength(1);
        expect(roots[0].kind).toBe('trim');
        expect(roots[0].capTriangles).toBeGreaterThan(0);
        expect(
          result.removals.filter((r) => r.openings === sample.rack),
        ).toHaveLength(1);
        expect(result.sectionIssues).toEqual([]);
        expect(result.registrationIssues).toEqual([]);
        // The racks a raised arm covers on the Cossack's shoulder are named
        // one by one in galleryRaisedArmClearance.test.ts.
        const raised = 'raised-arm-clearance:lt-front@';
        expect(
          result.customIssues.filter(
            (issue) =>
              sample.ref !== 'cossack-c-sk1' || !issue.startsWith(raised),
          ),
        ).toEqual([]);
        expect(result.probeIssues).toEqual([]);
        const seats = result.table.hardpoints.filter(
          (s) => s.location === sample.arm,
        );
        expect(seats).toHaveLength(1);
        const [seat] = seats;
        expect(seat.section).toBe(sample.section);
        expect(seat.group).toBe(sample.group);
        const match = record.alignment.find(
          (p) => p.level === level && p.seat === seat.id,
        );
        expect(match?.source).toBe('Measured barrel');
        expect(match?.issue).toBeUndefined();
        expect(match?.depth).toBeCloseTo(sample.reach, 1);
        // Thickness comes from the table, length from the artist's barrel.
        const stock = result.stockPlacements.find(
          (p) => p.hardpointId === seat.id,
        );
        expect(stock?.style).toBe('laser.s2');
        const box = gunExtents('laser.s2', level, {
          tonnage: job.body.tonnage,
        });
        expect(match?.width).toBeCloseTo(box.width, 1);
        expect(match?.height).toBeCloseTo(box.height, 1);
        const rest = seat.anchor.rest;
        const nose = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
        for (let i = 0; i < 3; i++) {
          expect(roots[0].center[i]).toBeCloseTo(sample.heel[i], 1);
          expect(nose[i]).toBeCloseTo(sample.tip[i], 1);
          expect(rest.forward[i]).toBeCloseTo(sample.direction[i], 2);
        }
        const { lost, surviving } = result.damage;
        expect(lost).toContain('probe-Left Arm-front');
        expect(surviving).toContain('probe-Right Arm-front');
      }
    },
    120000,
  );
}
