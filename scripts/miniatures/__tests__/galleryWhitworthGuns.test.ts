/**
 * The Whitworth's printed bays, shoulder racks and arm brackets.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { prepareBody } from '../gallery/prepare';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { crosses, meshTree } from '../mounts/checks';
import {
  recordRows,
  weaponSizeFailures,
  withRosters,
} from '../weaponSizeCheck';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function measure() {
  const { job, recipes, directory } = exactGalleryPrint(
    'whitworth-wth-1s',
    'whitworth-wth-1',
  );
  const { record, surfaces } = await prepareBody(
    job,
    recipes,
    directory,
    false,
  );
  return { record, surfaces, stock: await withRosters(recordRows(record)) };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

const slots = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  [L.LEFT_LEG, 2],
  [L.RIGHT_LEG, 2],
  [L.LEFT_ARM, 8],
  [L.RIGHT_ARM, 8],
  [L.LEFT_TORSO, 12],
  [L.RIGHT_TORSO, 12],
] as const;
const laser = 'Medium Laser';
function guns(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: `${location}:${i}:${name}`,
    name,
    equipmentId: name,
    location,
    isRearMounted: false,
  }));
}
const battery = slots.flatMap(([location, count]) =>
  guns(location, Array(count).fill(laser)),
);

itWithModels(
  'keeps the ten stock variants and the full battery at medium-mech size',
  async () => {
    const { record, stock } = await measured();
    expect(record.tonnage).toBe(40);
    expect(stock).toHaveLength(10);
    expect(record.variants.flatMap((v) => v.weapons)).toHaveLength(54);
    for (const row of stock) {
      expect(weaponSizeFailures(row)).toEqual([]);
      for (const level of LEVELS) expect(row.hanging?.[level]).toEqual([]);
    }
    expect(
      weaponSizeFailures({
        variant: 'Whitworth battery',
        table: record.levels.studio.table,
        boardTable: record.levels.board.table,
        loadout: battery,
        tonnage: record.tonnage,
      }),
    ).toEqual([]);
    expect(record.checks.geometry).toBe(true);
  },
  240_000,
);

for (const level of LEVELS) {
  itWithModels(
    'supports each stock gun and all 47 lasers on separate points on ' + level,
    async () => {
      const { record, surfaces, stock } = await measured();
      const { table } = record.levels[level];
      const body = surfaces[level];
      const { tonnage } = record;
      const verifier = createGalleryVerifier(body, table, level, tonnage);
      const visor = meshTree(
        body.filter((s) => s.material === MechPartMaterial.Eye),
      );
      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM].flatMap((id) =>
        sectionSubtree(id, table.configuration),
      );
      const torso = segmentBodySurfaces(
        body,
        omitted,
        table.sectionCuts,
      ).surfaces;
      const withoutArms = createGalleryVerifier(torso, table, level, tonnage);
      expect(hangingBacks(table, [battery], { body, level, tonnage })).toEqual([
        [],
      ]);
      expect(verifier.checkLoadout(record.levels[level].customLoadout)).toEqual(
        [],
      );
      const builds = stock.map(({ loadout }) => loadout);
      for (const loadout of [...builds, battery]) {
        expect(verifier.checkLoadout(loadout)).toEqual([]);
        const { placements, surfaces: hardware } = assembleCustomMount({
          assetId: table.chassisId,
          bodySurfaces: [],
          table,
          level,
          tonnage,
          loadout,
        });
        if (loadout === battery) expect(placements).toHaveLength(47);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          placements.length,
        );
        expect(crosses(meshTree(hardware), visor)).toBe(false);
        // A bracket resting on the adjacent arm would float once that arm is lost.
        const racks = loadout.filter(
          (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
        );
        expect(withoutArms.checkLoadout(racks)).toEqual([]);
      }
    },
    240_000,
  );

  itWithModels(
    'clears ordinary guns and mixed launcher sets on ' + level,
    async () => {
      const { record, surfaces } = await measured();
      const { table } = record.levels[level];
      const verifier = createGalleryVerifier(
        surfaces[level],
        table,
        level,
        record.tonnage,
      );
      for (const [location, count] of slots) {
        const check = (names: string[]) => {
          expect([
            location,
            names,
            verifier.checkLoadout(guns(location, names)),
          ]).toEqual([location, names, []]);
        };
        for (const [name, cost] of [
          [laser, 1],
          ['SRM 2', 1],
          ['SRM 4', 1],
          ['Machine Gun', 1],
          ['LRM 5', 1],
          ['SRM 6', 2],
          ['LRM 10', 2],
          ['Large Laser', 2],
          ['PPC', 3],
          ['AC/5', 4],
          ['LRM 15', 3],
        ] as const) {
          for (
            let n = 1;
            n <= Math.min(name === laser ? count : 4, Math.floor(count / cost));
            n++
          )
            check(Array(n).fill(name));
        }
        if (count < 8) continue;
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
        for (const names of [
          ['LRM 15', 'LRM 15', 'LRM 10'],
          // The outer LRM 5 must fire past the larger box on the wrist.
          ['LRM 5', 'LRM 5', 'LRM 10', 'LRM 15'],
          [laser, laser, 'SRM 4', 'LRM 15'],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['PPC', 'AC/5', laser],
          ['SRM 4', 'SRM 4', 'SRM 4', 'LRM 10'],
        ]) {
          check(names);
          check([...names].reverse());
        }
      }
      // Each launcher bank also has to clear its neighbors on the other sections.
      for (const name of ['SRM 4', 'LRM 10']) {
        const banks = slots.flatMap(([location, count]) =>
          count >= 8 ? guns(location, Array(4).fill(name)) : [],
        );
        expect(verifier.checkLoadout(banks)).toEqual([]);
      }
    },
    240_000,
  );
}
