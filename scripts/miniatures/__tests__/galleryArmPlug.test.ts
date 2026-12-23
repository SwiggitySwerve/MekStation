/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitArmPlug } from '../gallery/armPlug';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 90;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'juggernaut-jg-r9t1';

itWithModels(
  'declines a missing forearm, a stale wrist pose or a reversed gun',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const roster = await readGalleryRoster(id, C.BIPED);
    const { geometry, studio } = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, roster]]),
      directory,
    );
    const {
      strip: { surfaces, removals },
      paired,
    } = studio;
    const { refined: cuts } = galleryCutPlan(surfaces, geometry);
    const seats = fitGallerySeats(surfaces, geometry, cuts, removals);
    const stock = roster.loadout;
    const input = { surfaces, geometry, cuts, paired, seats, stock };
    const fitted = fitArmPlug(input);
    const wrist = fitted.find((s) => s.location === L.RIGHT_ARM)!;
    expect(wrist.section).toBe(S.RIGHT_FOREARM);
    expect(seatContact(wrist)[2]).toBeCloseTo(22.6, 0);
    const rear = stock.map((m) =>
      m.location === L.RIGHT_ARM ? { ...m, isRearMounted: true } : m,
    );
    const changed = {
      ...wrist,
      anchor: {
        ...wrist.anchor,
        rest: { ...wrist.anchor.rest, forward: [0, 1, 0] as const },
      },
    };
    for (const rejection of [
      { stock: rear },
      { paired: [] },
      { reference: [changed] },
      { cuts: cuts.filter((c) => c.section !== S.RIGHT_FOREARM) },
    ])
      expect(fitArmPlug({ ...input, ...rejection }) === seats).toBe(true);
  },
  90000,
);

itWithModels(
  'fits both Juggernaut guns along the blank right forearm and drops them with it',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(row.clear).toBe(4);
    expect(record.checks).toMatchObject({
      paired: 19,
      requested: 26,
      geometry: false,
      removals: false,
      custom: true,
      sections: true,
    });
    const roster = await readGalleryRoster(id, C.BIPED);
    const print = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, roster]]),
      directory,
    );
    for (const level of ['studio', 'board'] as const) {
      const { table, customLoadout, warnings, removals, stockPlacements } =
        record.levels[level];
      const right = table.hardpoints.filter((s) => s.location === L.RIGHT_ARM);
      expect(right).toHaveLength(1);
      const [seat] = right;
      expect(seat.section).toBe(S.RIGHT_FOREARM);
      expect(seat.barrelFit).toBeUndefined();
      expect(seat.emptyCover).toBeUndefined();
      expect(warnings).toContain('strip-unresolved:Right Arm:front:0/2');
      expect(removals.some((r) => r.location === L.RIGHT_ARM)).toBe(false);
      const [x, y, z] = seatContact(seat);
      expect(x).toBeCloseTo(18.8, 0);
      expect(y).toBeCloseTo(6.4, 0);
      expect(z).toBeCloseTo(22.4, 0);
      const { forward, scale } = seat.anchor.rest;
      // The raised armor rings run forward, outward and down the arm.
      expect(forward[0]).toBeCloseTo(0.25, 1);
      expect(forward[1]).toBeCloseTo(0.71, 1);
      expect(forward[2]).toBeCloseTo(-0.66, 1);
      expect(scale).toBeGreaterThan(1);
      expect(scale).toBeLessThan(1.25);
      expect(
        record.details.find((d) => d.id === seat.id)?.issue,
      ).toBeUndefined();
      const arms = stockPlacements.filter((p) => p.hardpointId === seat.id);
      expect(arms.map((p) => p.style)).toEqual(['pulse.s3', 'pulse.s2']);
      const bodySurfaces = print[level].strip.surfaces;
      expect(surfaceDigest(bodySurfaces)).toBe(
        record.levels[level].surfaceHash,
      );
      const source = {
        tonnage: TONNAGE,
        assetId: print.asset.id,
        level,
        bodySurfaces,
        table,
      };
      const empty = assembleCustomMount({ ...source, loadout: [] });
      expect(empty.placements).toEqual([]);
      expect(empty.surfaces === bodySurfaces).toBe(true);
      for (const [loadout, count] of [
        [roster.loadout, 2],
        [customLoadout, 1],
      ] as const) {
        const full = assembleCustomMount({ ...source, loadout }).placements;
        expect(full.filter((p) => p.section === S.RIGHT_FOREARM)).toHaveLength(
          count,
        );
        const lost = assembleCustomMount({
          ...source,
          loadout,
          omittedSections: sectionSubtree(S.RIGHT_FOREARM, C.BIPED),
        }).placements;
        expect(lost).toEqual(full.filter((p) => p.hardpointId !== seat.id));
        expect(lost.some((p) => p.section === S.LEFT_FOREARM)).toBe(true);
      }
    }
  },
  90000,
);
