/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { podCellGeometry } from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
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

import { readGalleryJobs } from '../gallery/inputs';
import { pairedInsetRacks } from '../gallery/insetRacks';
import { prepareBody } from '../gallery/prepare';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function roofBank(extension: number) {
  const outline = [
    [-10, -2],
    [10, -2],
    [10, 0],
    [5, 0],
    [5, 2],
    [-5, 2],
    [-5, 0],
    [-10, 0],
  ] as const;
  const wells = Array.from({ length: 15 }, (_, i) =>
    i < 10
      ? { x: 2 * i - 9, z: -1, radius: 0.7 }
      : { x: 2 * (i - 10) - 4, z: 1, radius: 0.7, extension },
  );
  const raisedStyle = 'missile.lrm.s2.r15' as const;
  return { outline, wells, raisedStyle };
}

it('uses the full measured lower row for a smaller replacement, leaving unrelated sizes alone', () => {
  const profile = roofBank(0.5);
  const { outline, wells, raisedStyle } = profile;
  const region = BodyRegion.Torso;
  const stock = profileCells(profile, raisedStyle, region);
  expect(stock.filter((w) => w.extension)).toHaveLength(5);
  const swapped = profileCells(profile, 'missile.lrm.s2.r10', region);
  expect(swapped).toEqual(stock.filter((w) => !w.extension));
  const mixed = wells.map(({ x, z, radius }, i) => ({
    x,
    z,
    radius,
    ...(i % 3 === 0 ? { extension: 0.5 } : {}),
  }));
  expect(
    profileCells({ ...profile, wells: mixed }, 'missile.lrm.s2.r10', region),
  ).toEqual(profileCells({ outline }, 'missile.lrm.s2.r10', region));
  for (const style of ['missile.lrm.s1.r5', 'missile.lrm.s3.r20'] as const)
    expect(profileCells(profile, style, region)).toEqual(
      profileCells({ outline }, style, region),
    );
});

it('fits nonstock tubes below a full-depth shelf without shrinking the backing or moving stock rows', () => {
  const profile = roofBank(0.8);
  const region = BodyRegion.Torso;
  const pod = { width: 20, height: 4, front: 2, profile };
  const lower = [
    profile.outline[0],
    profile.outline[1],
    profile.outline[2],
    profile.outline[7],
  ];
  const stock = profileCells(profile, profile.raisedStyle, region);
  expect(stock.filter((w) => w.extension)).toHaveLength(5);
  expect(profileCells(profile, 'missile.lrm.s2.r10', region)).toEqual(
    stock.filter((w) => !w.extension),
  );
  for (const style of [
    'streak.lrm.s2.r15',
    'missile.lrm.s1.r5',
    'missile.lrm.s3.r20',
    'missile.mrm.s3.r40',
  ] as const) {
    const { plate, measured, grid } = podCellGeometry(pod, 2.4, style, region)!;
    expect(grid).toEqual(profileCells({ outline: lower }, style, region));
    expect(plate.outline).toEqual(profile.outline);
    expect(measured).toBeUndefined();
  }
  // A tall cluster without a ledge behind it gives no evidence to move a row.
  const rectangle = [
    [-10, -2],
    [10, -2],
    [10, 2],
    [-10, 2],
  ] as const;
  const level = { ...profile, outline: rectangle };
  expect(profileCells(level, 'missile.lrm.s3.r20', region)).toEqual(
    profileCells({ outline: rectangle }, 'missile.lrm.s3.r20', region),
  );
});

for (const [id, location, section, count] of [
  ['gallant-glt-7-0', L.LEFT_TORSO, S.LEFT_TORSO, 7],
  ['wendigo-prime', L.HEAD, S.HEAD, 15],
] as const) {
  itWithModels(
    'registers the recessed ' +
      count +
      '-well insert on ' +
      id +
      ' at both resolutions',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const { record, row } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe(
        count === 7 ? 'gallant-glt-10-0' : 'wendigo-a',
      );
      const print = count === 7 ? await galleryPrintFixture(id)() : undefined;
      const sizing = { tonnage: job.body.tonnage };
      for (const name of LEVELS) {
        const { removals, warnings, table, registrationIssues, sectionIssues } =
          record.levels[name];
        const roots = removals.filter(
          (r) => !r.rear && r.location === location,
        );
        expect(roots).toHaveLength(1);
        expect(roots[0].openings).toBe(count);
        expect(roots[0].removedTriangles).toBeGreaterThan(0);
        expect(warnings).not.toContain(
          'strip-launcher:' + location + ':front:0/1',
        );
        const seats = table.hardpoints.filter(
          (s) => s.location === location && s.facing === 'front',
        );
        expect(seats).toHaveLength(1);
        const [seat] = seats;
        expect(seat.section).toBe(section);
        const pod = seat.podFace!;
        const wells = pod?.profile?.wells;
        expect(wells).toHaveLength(count);
        const centers = wells!.map((w) =>
          applyFrame(seat.anchor.rest, [
            w.x,
            pod.front + (w.extension ?? 0),
            w.z,
          ]),
        );
        if (print) {
          expect(seat.anchor.rest.forward[2]).toBeCloseTo(0.17365, 4);
          expect(Math.min(...centers.map((p) => p[0]))).toBeCloseTo(-4.154, 2);
          expect(Math.max(...centers.map((p) => p[0]))).toBeCloseTo(-0.9077, 2);
          // The simplified carrier cuts across the inside of the upper
          // outboard LRM-20 well. A ray at its center or lip misses it.
          const frame = seat.anchor.rest;
          const local = invertFrame({
            ...frame,
            scale: 1,
            origin: applyFrame(frame, [0, pod.front, 0]),
          });
          const armor = transformByFrame(print[name].strip.surfaces, local);
          const replacement = seatHardware(
            seat,
            ['missile.lrm.s3.r20'],
            name,
            sizing,
          );
          const tubes = transformByFrame(replacement.weapons[0], local);
          const backing = frontFace(
            stripMesh(armor, G.Upper),
            undefined,
            -1.88,
            1.4,
            1,
          );
          const wall = frontFace(
            stripMesh(tubes, G.Upper),
            undefined,
            -1.88,
            1.4,
            1,
          );
          expect(backing.depth).toBeCloseTo(
            name === MountLevel.Board ? -0.2 : -0.71,
            1,
          );
          expect(wall.depth).toBeGreaterThan(backing.depth);
          expect(wall.depth).toBeLessThan(-0.1);
          // The outboard bracket also clips the end of a full-width
          // five-across row. Keep the row within the printed mouths.
          const left = Math.min(...wells!.map((w) => w.x - w.radius));
          const right = Math.max(...wells!.map((w) => w.x + w.radius));
          for (const style of [
            'missile.lrm.s1.r5',
            'streak.lrm.s1.r5',
            'missile.mml.s1.r5',
            'missile.torpedo.s1.r5',
          ] as const) {
            const row = profileCells(pod.profile!, style, BodyRegion.Torso);
            expect(row).toHaveLength(5);
            expect(new Set(row.map((w) => w.z)).size).toBe(1);
            expect(row[0].x - row[0].radius).toBeGreaterThan(left);
            expect(row[4].x + row[4].radius).toBeLessThan(right);
            expect(row[0].radius * frame.scale).toBeGreaterThan(0.42);
          }
          const original = {
            ...seat,
            podFace: {
              ...pod,
              profile: { ...pod.profile!, shieldClearance: undefined },
            },
          };
          const stock = ['missile.mml.s2.r7'] as const;
          expect(
            surfaceDigest(seatHardware(seat, stock, name, sizing).weapons[0]),
          ).toBe(
            surfaceDigest(
              seatHardware(original, stock, name, sizing).weapons[0],
            ),
          );
        } else {
          expect(pod.profile!.shieldClearance).toBeUndefined();
          expect(seat.anchor.rest.forward[2]).toBeCloseTo(0.51449, 4);
          expect(wells!.filter((w) => w.extension)).toHaveLength(5);
          const replacement = profileCells(
            pod.profile!,
            'missile.lrm.s2.r10',
            BodyRegion.Torso,
          );
          expect(replacement).toHaveLength(10);
          expect(
            Math.min(
              ...replacement.map((w) => w.radius * seat.anchor.rest.scale),
            ),
          ).toBeGreaterThan(0.75);
          for (const w of replacement) {
            expect(w.extension).toBeUndefined();
            expect(wells).toContainEqual(
              expect.objectContaining({ x: w.x, z: w.z }),
            );
          }
          expect(
            centers.filter(([, , z]) => Math.abs(z - 44.88) < 0.04),
          ).toHaveLength(10);
          expect(
            centers.filter(([, , z]) => Math.abs(z - 46.66) < 0.04),
          ).toHaveLength(5);
        }
        expect(registrationIssues).toEqual([]);
        expect(sectionIssues).toEqual([]);
      }
      await expectListedGaps(record);
      expect(row.clear).toBe(row.variants - listedVariants(record).length);
      expect(record.checks.custom).toBe(true);
      expect(record.checks.registration).toBe(true);
      expect(record.approved).toBe(false);
      if (count === 15) {
        expect(record.checks.removals).toBe(true);
        expect(record.review).toEqual([]);
      }
    },
    120000,
  );
}

itWithModels(
  'removes the Gallant backing and its outboard bracket together, preserving the offset cockpit',
  async () => {
    const choice = await galleryPrintFixture('gallant-glt-7-0')();
    expect(choice.asset.id).toBe('gallant-glt-10-0');
    for (const level of [choice.studio, choice.board]) {
      const { surfaces } = level.strip;
      const mesh = stripMesh(surfaces, G.Upper);
      const cuts = level.cutPlan!.refined;
      const damaged = segmentBodySurfaces(
        surfaces,
        sectionSubtree(S.LEFT_TORSO, choice.geometry.configuration),
        cuts,
      );
      const after = stripMesh(damaged.surfaces, G.Upper);
      // This small bracket extends from the left into the center of the
      // hull. Cutting only at the side wall leaves its inner tip floating.
      expect(frontFace(mesh, undefined, -5.2, 44.9, 1).depth).toBeGreaterThan(
        2.5,
      );
      expect(frontFace(after, undefined, -5.2, 44.9, 1).depth).toBeLessThan(
        2.5,
      );
      expect(frontFace(after, undefined, 5.4, 44.45, 1).depth).toBe(
        frontFace(mesh, undefined, 5.4, 44.45, 1).depth,
      );
    }
  },
  90000,
);

itWithModels(
  'leaves both Wendigo rows untouched when one board floor or the stock facing disagrees',
  async () => {
    const choice = await galleryPrintFixture('wendigo-prime')();
    const { geometry, stock, stockId } = choice;
    const { roster, status } = stock.find((s) => s.id === stockId)!;
    const high = stripGalleryWeapons(
      choice.studio.original,
      geometry,
      roster.loadout,
    );
    const low = stripGalleryWeapons(
      choice.board.original,
      geometry,
      roster.loadout,
    );
    const pair = pairedInsetRacks(high, low, geometry, status)!;
    expect(pair).toBeDefined();
    const lip = pair.high.removals.find((r) => r.location === L.HEAD)!.face!;
    const local = invertFrame(lip.frame);
    const w = lip.wells!.find((w) => w.x < 0 && w.x > -2 && !w.extension)!;
    // Keep the outer lip and both shell bounds unchanged. Only move the
    // floor of one coarse opening forward along the measured bore axis.
    let moved = 0;
    const surfaces = low.surfaces.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = applyFrame(local, [
          positions[i],
          positions[i + 1],
          positions[i + 2],
        ]);
        if (
          Math.hypot(x - w.x, z - w.z) >= w.radius ||
          y >= -0.32 ||
          y <= -0.61
        )
          continue;
        for (let k = 0; k < 3; k++)
          positions[i + k] += 0.3 * lip.frame.forward[k];
        moved++;
      }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(0);
    expect(
      pairedInsetRacks(high, { ...low, surfaces }, geometry, status),
    ).toBeUndefined();
    const weapons = status.weapons.map((w) =>
      w.location === L.HEAD ? { ...w, isRearMounted: true } : w,
    );
    expect(
      pairedInsetRacks(high, low, geometry, { ...status, weapons }),
    ).toBeUndefined();
  },
  90000,
);
