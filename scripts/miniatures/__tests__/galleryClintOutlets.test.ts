/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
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
import { checkedGalleryUnit } from '../mounts/hardpoints';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 40;
const SIZING = { tonnage: TONNAGE };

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
    expect(row.clear).toBe(job.body.variantIds.length);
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
      expect(housing?.depth).toBeCloseTo(1.22, 2);
      expect(housing?.width).toBeCloseTo(1.84, 2);
      expect(housing?.issue).toBe('Original axis unmeasured');
      const left = table.hardpoints.find((s) => s.id === 'lt-front')!;
      const estimate = record.alignment.find(
        (a) => a.level === lv && a.seat === left.id,
      );
      expect(estimate?.depth).toBeCloseTo(housing!.depth!, 3);
      expect(estimate?.width).toBeCloseTo(housing!.width!, 3);
      expect(estimate?.height).toBeCloseTo(housing!.height!, 3);
      expect(estimate?.source).toBe('Estimated barrel size');
      expect(housing?.source).toBe('Barrel envelope');
      expect(estimate?.issue).toBe('Original axis unmeasured');
      expect(left.barrelFit?.estimated).toBe(true);
      const bare = stripMesh(print[lv].strip.surfaces, G.Upper);
      const contact = seatContact(left);
      const { rest } = left.anchor;
      const { positions } = stripMesh(
        seatHardware(left, ['laser.s2'], lv, SIZING).weapons[0],
        G.Upper,
      );
      const insets: number[] = [];
      for (let i = 0; i < positions.length; i += 3) {
        const y = positions[i + 1];
        if (Math.abs(y - rest.origin[1]) > 0.00001) continue;
        const hit = frontFace(
          bare,
          undefined,
          positions[i],
          positions[i + 2],
          1,
        );
        insets.push(hit.depth - y);
      }
      // The center alone passed on the old perch. Two outer corners
      // hung beyond the bevel. Check the entire back of the stock laser.
      expect(insets).toHaveLength(9);
      expect(Math.min(...insets)).toBeGreaterThan(0);
      expect(contact[0]).toBeCloseTo(-6.15, 3);
      expect(contact[2]).toBeCloseTo(38.85, 3);
      expect(contact[1]).toBeCloseTo(
        frontFace(bare, undefined, contact[0], contact[2], 1).depth,
        4,
      );
      expect(rest.forward).toEqual([0, 1, 0]);
      expect(rest.up).toEqual([0, 0, 1]);
      // The adjacent ray is still on LT if the seam moves outboard,
      // but part of the full-width housing would then lie over CT.
      const { surfaces, removals, estimatedLeftLaserSize } = print[lv].strip;
      const initial = fitGallerySeats(
        surfaces,
        print.geometry,
        table.sectionCuts!,
        removals,
      ).find((s) => s.id === left.id)!;
      expect(seatContact(initial)[0]).toBeCloseTo(-6.45, 3);
      const cuts = table.sectionCuts!.map((cut) =>
        cut.section === S.LEFT_TORSO
          ? { ...cut, plane: { ...cut.plane, point: [-5.3, 0, 0] as const } }
          : cut,
      );
      const [blocked] = fitClintLaser([initial], estimatedLeftLaserSize, {
        surfaces,
        geometry: print.geometry,
        cuts,
        level: lv,
        sizing: SIZING,
      });
      expect(blocked.anchor).toEqual(initial.anchor);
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
