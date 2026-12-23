/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { fitClintLaser, pairedClintOutlets } from '../gallery/clintOutlets';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { crosses, meshTree } from '../mounts/checks';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

/** How far the back of the left laser seat is carried into the armor: far
 * enough for every stock laser on it, the two pulse lasers included. */
const HEEL_DEPTH = { studio: 0.687, board: 0.757 };

/** A barrel fit in body units: width, height and reach past the armor. */
function envelope({ anchor, barrelFit }: ISeatHardpoint) {
  const { width, height, front } = barrelFit!;
  const { scale } = anchor.rest;
  return [width * scale, height * scale, (front - HEEL_INSET) * scale];
}

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'removes the Clint cannon at the sleeve without crediting the opposite chest outlet to the left torso',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['clint-clnt-1-2r']);
    const stock = 'clint-clnt-2-3t';
    const { configuration } = checkedGalleryUnit(stock);
    const roster = await readGalleryRoster(stock, configuration);
    const print = selectGalleryPrint(
      job,
      recipes,
      new Map([[stock, roster]]),
      directory,
    );
    expect(print.score).toMatchObject({
      identified: true,
      modelId: stock,
      requested: 3,
      paired: 2,
    });
    for (const level of ['studio', 'board'] as const) {
      const { original, strip, paired } = print[level];
      const arm = paired.find((r) => r.location === L.RIGHT_ARM);
      expect(arm).toBeDefined();
      expect(arm).toMatchObject({ kind: 'trim', rear: false });
      expect(arm!.axis).toBeDefined();
      expect(arm!.center[0]).toBeCloseTo(12.56, 1);
      expect(arm!.center[1]).toBeCloseTo(13.48, 1);
      expect(arm!.center[2]).toBeCloseTo(29.95, 1);
      expect(arm!.reach).toBeCloseTo(1.84, 1);
      const current = stripMesh(strip.surfaces, G.Upper);
      const [x, y, z] = arm!.center;
      expect(frontFace(current, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
      const chest = paired.find((r) => r.location === L.CENTER_TORSO);
      expect(chest).toMatchObject({ kind: 'trim', rear: false });
      expect(chest!.center[0]).toBeCloseTo(-1.536, 2);
      expect(chest!.center[1]).toBeCloseTo(4.72, 2);
      expect(chest!.reach).toBeCloseTo(1.22, 2);
      expect(chest!.width).toBeCloseTo(1.84, 2);
      const source = stripMesh(original, G.Upper);
      // The unclaimed outlet is sealed on its own flank, with no new socket.
      expect(frontFace(source, undefined, 5.819, 39.903, 1).depth).toBeLessThan(
        5.2,
      );
      expect(frontFace(current, undefined, 5.819, 39.903, 1).depth).toBeCloseTo(
        5.978,
        2,
      );
      expect(
        paired.some(
          (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
        ),
      ).toBe(false);
      expect(strip.warnings).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/^source-.*Right Torso/),
          expect.stringContaining('Left Torso'),
        ]),
      );
      const retained = (parts: typeof original) =>
        surfaceDigest(
          parts.filter((p) => p.group === G.Lower || p.material === M.Eye),
        );
      expect(retained(strip.surfaces)).toEqual(retained(original));
    }
    const status = rosterStatus(roster, false);
    const original = (level: typeof print.board) =>
      stripGalleryWeapons(level.original, print.geometry, roster.loadout);
    const high = original(print.studio),
      low = original(print.board);
    const armor = low.surfaces.map((p) =>
      p.material === M.Weapon ? { ...p, material: M.Armor } : p,
    );
    const before = surfaceDigest(armor);
    expect(
      pairedClintOutlets(
        { high, low: { ...low, surfaces: armor } },
        print.geometry,
        status,
      )?.high.removals,
    ).toBeUndefined();
    expect(surfaceDigest(armor)).toEqual(before);
    expect(
      pairedClintOutlets({ high, low }, print.geometry, {
        ...status,
        weapons: status.weapons.map((w) =>
          w.location === L.LEFT_TORSO ? { ...w, location: L.RIGHT_TORSO } : w,
        ),
      })?.low.removals,
    ).toBeUndefined();
  },
);

itWithModels(
  'keeps the mismatched Clint in review across variants, swaps and torso loss',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['clint-clnt-1-2r']);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    const { record, row } = result;
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 2,
      requested: 3,
      removals: false,
      geometry: false,
      sections: true,
      custom: true,
      registration: true,
    });
    await expectListedGaps(record);
    expect(row.clear).toBe(
      job.body.variantIds.length - listedVariants(record).length,
    );
    const sizing = { tonnage: job.body.tonnage };
    expect(record.review).toContain('strip-paired:2/3');
    const roster = await readGalleryRoster(
      record.stockId,
      record.configuration,
    );
    const print = selectGalleryPrint(
      job,
      recipes,
      new Map([[record.stockId, roster]]),
      directory,
    );
    for (const lv of [MountLevel.Board, MountLevel.Studio]) {
      const { table, stockPlacements, damage } = record.levels[lv];
      const housing = record.alignment.find(
        (a) => a.level === lv && a.seat === 'ct-front',
      );
      // Both lasers have the table's thickness and the printed length.
      const size = gunExtents('laser.s2', lv, sizing);
      const chest = table.hardpoints.find((s) => s.id === 'ct-front')!;
      const reach = (s: ISeatHardpoint) =>
        (s.barrelFit!.front - HEEL_INSET) * s.anchor.rest.scale;
      expect(housing?.depth).toBeCloseTo(reach(chest), 3);
      expect(housing?.width).toBeCloseTo(size.width, 3);
      expect(housing?.issue).toBe('Original axis unmeasured');
      const left = table.hardpoints.find((s) => s.id === 'lt-front')!;
      const estimate = record.alignment.find(
        (a) => a.level === lv && a.seat === left.id,
      );
      expect(estimate?.depth).toBeCloseTo(reach(left), 3);
      expect(estimate?.width).toBeCloseTo(size.width, 3);
      expect(estimate?.height).toBeCloseTo(housing!.height!, 3);
      // The left laser's envelope is the one the chest socket measures.
      const measured = envelope(chest);
      expect(measured[0]).toBeCloseTo(1.84, 2);
      expect(measured[2]).toBeCloseTo(1.22, 2);
      envelope(left).forEach((v, i) => expect(v).toBeCloseTo(measured[i], 3));
      expect(estimate?.source).toBe('Estimated barrel size');
      expect(housing?.source).toBe('Barrel envelope');
      expect(estimate?.issue).toBe('Original axis unmeasured');
      expect(left.barrelFit?.estimated).toBe(true);
      const bare = stripMesh(print[lv].strip.surfaces, G.Upper);
      const contact = seatContact(left);
      const { rest } = left.anchor;
      const {
        weapons: [gun],
        supports: heel,
      } = seatHardware(left, ['laser.s2'], lv, sizing);
      const { positions } = stripMesh([...gun, ...heel], G.Upper);
      const back = Math.min(...positions.filter((_, i) => i % 3 === 1));
      const insets: number[] = [];
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = positions.subarray(i, i + 3);
        if (y - back > 0.00001) continue;
        insets.push(frontFace(bare, undefined, x, z, 1).depth - y);
        // It does not come out behind the torso either.
        expect(-frontFace(bare, undefined, x, z, -1).depth).toBeLessThan(y);
      }
      // The center alone passed on the old perch. Two outer corners
      // hung beyond the bevel. Check the entire back of the stock laser.
      expect(insets).toHaveLength(9);
      expect(Math.min(...insets)).toBeGreaterThan(0);
      // The heel stays inside the gun's outline and clear of the other one.
      const outline = groupBounds(gun, G.Upper);
      const drawnHeel = groupBounds(heel, G.Upper);
      for (const axis of [0, 2]) {
        expect(drawnHeel.lo[axis]).toBeGreaterThan(outline.lo[axis] - 1e-4);
        expect(drawnHeel.hi[axis]).toBeLessThan(outline.hi[axis] + 1e-4);
      }
      const seam = table.sectionCuts!.find(
        (c) => c.section === S.LEFT_TORSO && c.plane.normal[0] === -1,
      )!;
      expect(drawnHeel.hi[0]).toBeLessThan(seam.plane.point[0]);
      const center = seatHardware(chest, ['laser.s2'], lv, sizing);
      expect(
        crosses(
          meshTree(heel),
          meshTree([...center.supports, ...center.weapons.flat()]),
        ),
      ).toBe(false);
      expect(contact[0]).toBeCloseTo(-6.45, 3);
      expect(contact[2]).toBeCloseTo(38.85, 3);
      expect(contact[1]).toBeCloseTo(
        frontFace(bare, undefined, contact[0], contact[2], 1).depth,
        4,
      );
      expect(rest.forward).toEqual([0, 1, 0]);
      expect(rest.up).toEqual([0, 0, 1]);
      // The next ray inboard hangs less. The seat takes it only when the
      // drawn gun ends before the center torso seam.
      const { surfaces, removals, estimatedLeftLaserSize } = print[lv].strip;
      const initial = fitGallerySeats(
        surfaces,
        print.geometry,
        table.sectionCuts!,
        removals,
      ).find((s) => s.id === left.id)!;
      expect(seatContact(initial)[0]).toBeCloseTo(-6.45, 3);
      const refit = (seam: number) =>
        fitClintLaser([initial], estimatedLeftLaserSize, {
          surfaces,
          geometry: print.geometry,
          cuts: table.sectionCuts!.map((cut) =>
            cut.section === S.LEFT_TORSO
              ? {
                  ...cut,
                  plane: { ...cut.plane, point: [seam, 0, 0] as const },
                }
              : cut,
          ),
          level: lv,
          sizing,
        })[0];
      const end = -6.15 + size.width / 2;
      const inboard = refit(end + 0.05);
      expect(seatContact(inboard)[0]).toBeCloseTo(-6.15, 3);
      // The fit chooses the place only. The heel comes from the rule for
      // every gun.
      expect(inboard.heelDepth).toBeUndefined();
      expect(refit(end - 0.05).anchor).toEqual(initial.anchor);
      expect(left.heelDepth).toBeCloseTo(HEEL_DEPTH[lv], 2);
      // Every stock gun of that seat rests in the armor, the pulses too.
      const mesh = stripMesh(print[lv].strip.surfaces, G.Upper);
      for (const style of [
        'laser.s2',
        'laser.er.s2',
        'pulse.s2',
        'pulse.x-pulse.s2',
      ] as const) {
        const { supports } = seatHardware(left, [style], lv, sizing);
        const heelOf = stripMesh(supports, G.Upper).positions;
        const end = Math.min(...heelOf.filter((_, i) => i % 3 === 1));
        for (let i = 0; i < heelOf.length; i += 3) {
          const [x, y, z] = heelOf.subarray(i, i + 3);
          if (y - end > 0.00001) continue;
          expect(frontFace(mesh, undefined, x, z, 1).depth).toBeGreaterThan(y);
        }
      }
      expect(chest.heelDepth).toBeUndefined();
      expect(record.levels[lv].removals.map((r) => r.location).sort()).toEqual([
        L.CENTER_TORSO,
        L.RIGHT_ARM,
      ]);
      expect(record.levels[lv].registrationIssues).toEqual([]);
      expect(record.levels[lv].warnings).toContain(
        'source-outlet:Right Torso:unmatched',
      );
      expect(stockPlacements).toHaveLength(3);
      expect(stockPlacements).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            section: S.RIGHT_FOREARM,
            style: 'autocannon.s1.r5',
          }),
          expect.objectContaining({
            section: S.CENTER_TORSO,
            style: 'laser.s2',
          }),
          expect.objectContaining({ section: S.LEFT_TORSO, style: 'laser.s2' }),
        ]),
      );
      expect(
        table.hardpoints.find((p) => p.id === 'ct-front')?.barrelFit,
      ).toBeDefined();
      expect(damage.lost).toEqual(
        expect.arrayContaining([
          'probe-Left Torso-front',
          'probe-Left Arm-front',
        ]),
      );
      expect(damage.surviving).toEqual(
        expect.arrayContaining([
          'probe-Right Arm-front',
          'probe-Right Torso-front',
        ]),
      );
    }
  },
);
