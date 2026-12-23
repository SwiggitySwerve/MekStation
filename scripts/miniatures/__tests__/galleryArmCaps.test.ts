/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedArmClusters } from '../gallery/armClusters';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { galleryPrints } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const fox = 'arctic-fox-af1';
const sunder = 'sunder-sd1-o';

async function reviewed(ref: string, count: number) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([ref]);
  const { record, row } = await prepareBody(job, recipes, directory, false);
  await expectListedGaps(record);
  expect(row.variants).toBe(count);
  expect(row.clear).toBe(count - listedVariants(record).length);
  expect(record.approved).toBe(false);
  expect(record.review).toEqual([]);
  expect(record.checks).toMatchObject({
    removals: true,
    registration: true,
    custom: true,
    sections: true,
    paired: ref === fox ? 2 : 4,
  });
  return record;
}

itWithModels(
  'keeps both Sunder guns on the shared diagonal cap, including the single custom flamer',
  async () => {
    const record = await reviewed(sunder, 11);
    expect(record.modelId).toBe('sunder-sd1-og');
    for (const level of LEVELS) {
      const fit = record.levels[level];
      const [lower, upper] = fit.table.hardpoints.filter(
        (s) => s.location === L.RIGHT_ARM,
      );
      expect(lower.id).toBe('ra-front');
      expect(upper.id).toBe('ra-front-2');
      expect(lower.barrelFit?.estimated).toBeUndefined();
      expect(upper.barrelFit?.estimated).toBeUndefined();
      const board = level === 'board',
        scale = board ? 1.000187 : 1;
      const contact = seatContact(lower);
      expect(contact[0]).toBeCloseTo(21.519 * scale, 2);
      expect(contact[1]).toBeCloseTo(board ? 16.933 : 17.072, 2);
      expect(contact[2]).toBeCloseTo(36.08 * scale, 2);
      expect(lower.barrelFit!.width * lower.anchor.rest.scale).toBeCloseTo(
        2.17,
        1,
      );
      expect(lower.barrelFit!.height * lower.anchor.rest.scale).toBeCloseTo(
        2.18,
        1,
      );
      expect(upper.barrelFit!.width * upper.anchor.rest.scale).toBeCloseTo(
        2.158 * scale,
        2,
      );
      expect(seatContact(upper)[1]).toBeCloseTo(board ? 16.87 : 17.07, 1);
      for (const [s, end] of [
        [lower, [21.519, 26.53, 36.085]],
        [upper, [19.578, 22.582, 38.026]],
      ] as const) {
        const tip = applyFrame(s.anchor.rest, [0, s.barrelFit!.front, 0]);
        tip.forEach((v, i) => expect(v).toBeCloseTo(end[i] * scale, 2));
      }
      const flamer = seatHardware(lower, ['flamer.s1'], level, {
        tonnage: record.tonnage,
      });
      const bounds = groupBounds(flamer.weapons[0], G.Upper);
      expect(bounds.lo[2]).toBeGreaterThan(34.1);
      expect(bounds.hi[1]).toBeCloseTo(26.53 * scale, 2);
    }
  },
  90000,
);

itWithModels(
  'uses the rolled sleeve below the Arctic Fox fist for the large pulse laser',
  async () => {
    const record = await reviewed(fox, 8);
    expect(record.modelId).toBe('arctic-fox-af1c');
    for (const level of LEVELS) {
      const fit = record.levels[level],
        scale = level === 'studio' ? 1 : 1.000935;
      const seat = fit.table.hardpoints.find((s) => s.id === 'ra-front')!;
      expect(
        fit.stockPlacements
          .filter((p) => p.hardpointId === seat.id)
          .map((p) => p.style),
      ).toEqual(['pulse.s3']);
      expect(seat.barrelFit?.estimated).toBeUndefined();
      const rest = seat.anchor.rest;
      expect(rest.forward[0]).toBeCloseTo(-0.1695, 3);
      expect(rest.forward[2]).toBeCloseTo(0.1967, 3);
      expect(rest.up[0]).toBeCloseTo(-0.2304, 3);
      expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(2.487 * scale, 2);
      const tip = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
      tip.forEach((v, i) =>
        expect(v).toBeCloseTo([15.417, 20.31, 28.529][i] * scale, 2),
      );
      seatContact(seat).forEach((v, i) =>
        expect(v).toBeCloseTo([16.755, 12.692, 26.978][i] * scale, 2),
      );
    }
  },
  90000,
);

async function input(ref: string, id: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([ref]);
  const rosters = new Map();
  for (const key of job.body.variantIds)
    rosters.set(key, await readGalleryRoster(key, C.BIPED));
  const print = [...galleryPrints(job, recipes, rosters, directory)].find(
    (p) => p.asset.id === id,
  )!;
  const { geometry } = print,
    roster = rosters.get(id)!;
  const studio = print.studio.original,
    board = print.board.original;
  const info = {
    studio,
    board,
    geometry,
    roster,
    identified: true,
    status: rosterStatus(roster, false),
  };
  const base = {
    high: stripGalleryWeapons(studio, geometry, roster.loadout),
    low: stripGalleryWeapons(board, geometry, roster.loadout),
  };
  return { info, base };
}

itWithModels(
  'preserves every Arctic Fox finger and rejects a displaced lens on board',
  async () => {
    const { info, base } = await input(fox, 'arctic-fox-af1c');
    const proof = pairedArmClusters(base, info);
    expect(proof?.boardAxes?.size).toBe(1);
    for (const [source, clean] of [
      [info.studio, proof!.high],
      [info.board, proof!.low],
    ] as const) {
      const before = stripMesh(source, G.Upper),
        after = stripMesh(clean.surfaces, G.Upper);
      const lost = before.shells.filter(
        (s) => s.lo[0] > 0 && !witnessedShell(after, shellWitness(s)),
      );
      expect(lost).toHaveLength(2);
      expect(lost.every((s) => s.hi[2] < 30 && s.hi[1] > 20)).toBe(true);
      const knuckles = before.shells.filter(
        (s) => s.lo[0] > 13 && s.lo[2] > 29 && s.hi[1] > 17.5,
      );
      expect(knuckles.length).toBeGreaterThanOrEqual(6);
      for (const part of knuckles)
        expect(witnessedShell(after, shellWitness(part))).toBeDefined();
    }
    const board = info.board.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (
          Math.hypot(
            positions[i] - 15.622,
            positions[i + 1] - 19.247,
            positions[i + 2] - 28.336,
          ) < 1.16
        )
          positions[i] += 0.35;
      return { ...s, positions };
    });
    expect(pairedArmClusters(base, { ...info, board })).toBeUndefined();
  },
  90000,
);

itWithModels(
  'rejects the Sunder arm correction if the board barrel is deformed',
  async () => {
    const { info, base } = await input(sunder, 'sunder-sd1-og');
    expect(pairedArmClusters(base, info)?.boardAxes?.size).toBe(2);
    const board = info.board.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (positions[i] > 20 && positions[i + 1] > 25) positions[i] += 0.3;
      return { ...s, positions };
    });
    expect(
      pairedArmClusters(base, { ...info, board })?.boardAxes,
    ).toBeUndefined();
  },
  90000,
);
