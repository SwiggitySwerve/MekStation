/** The 45-ton Blackjack family, distinct from the Omni kits. */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { firstMissingFile } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import manifest from '../../../public/miniatures/manifest.json';
import { hangingBacks } from '../gallery/gunBacks';
import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(240_000);

const reference = 'blackjack-bj-1';
// Only the nine Blackjack prints are inputs to this suite.
const itWithModels = firstMissingFile(
  undefined,
  { bodies: manifest.bodies.filter((b) => b.referenceId === reference) },
  { models: [] },
)
  ? it.skip
  : it;
async function measure(id: string) {
  const { body } = exactGalleryPrint(reference, id).job;
  const { asset, geometry, stockId, stock, studio, board, score } =
    await galleryPrintFixture(reference, undefined, id)();
  const designs = id === reference ? stock : stock.filter((s) => s.id === id);
  const input = {
    asset,
    geometry,
    body: { ...body, variantIds: designs.map((d) => d.id) },
    stockId,
    loadouts: designs.map((d) => d.roster.loadout),
    views: false,
  };
  const high = await measureLevel(input, MountLevel.Studio, studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    board,
    high.record.table.hardpoints,
  );
  return { designs, score, tonnage: body.tonnage, studio: high, board: low };
}
let cached: ReturnType<typeof measure> | undefined;
const defaultPrint = () => (cached ??= measure(reference));

const capacity = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  [L.LEFT_LEG, 2],
  [L.RIGHT_LEG, 2],
  [L.LEFT_ARM, 8],
  [L.RIGHT_ARM, 8],
  [L.LEFT_TORSO, 12],
  [L.RIGHT_TORSO, 12],
] as const;
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, index) => ({
    instanceId: location + '-' + index,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}
const laser = 'Medium Laser',
  rack = 'SRM 4',
  large = 'LRM 15';
const full = capacity.flatMap(([loc, n]) => row(loc, Array(n).fill(laser)));
const banks = [
  full,
  capacity.flatMap(([loc, n]) => row(loc, Array(Math.min(n, 4)).fill(rack))),
  capacity.flatMap(([loc, n]) =>
    n < 8
      ? []
      : row(loc, n === 8 ? [large, large, 'LRM 10'] : [large, large, large]),
  ),
];

itWithModels(
  'shows all 74 stock weapons at medium size on the BJ-1',
  async () => {
    const { designs, tonnage, studio, board } = await defaultPrint();
    expect(tonnage).toBe(45);
    expect(designs).toHaveLength(13);
    expect(designs.flatMap((d) => d.status.weapons)).toHaveLength(74);
    for (const { record, stockIssues, stockBacks } of [studio, board]) {
      expect(record.table.chassisId).toBe(reference);
      expect(stockIssues.flat()).toEqual([]);
      expect(stockBacks.flat()).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
      for (const side of ['la', 'ra']) {
        expect(
          record.stockPlacements.find((p) => p.hardpointId === side + '-front')
            ?.style,
        ).toBe('autocannon.s1.r2');
        expect(
          record.stockPlacements.find(
            (p) => p.hardpointId === side + '-front-2',
          )?.style,
        ).toBe('laser.s2');
      }
    }
    for (const { variant, loadout } of [
      ...designs.map((d) => ({ variant: d.id, loadout: d.roster.loadout })),
      { variant: 'custom', loadout: full },
    ]) {
      expect(
        weaponSizeFailures({
          variant,
          loadout,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
    }
  },
);

itWithModels('fits each remaining kit to its own stock guns', async () => {
  const { models } = exactGalleryPrint(reference).job.body;
  expect(models).toHaveLength(9);
  for (const { id } of models) {
    if (id === reference) continue;
    const { designs, score, studio, board, tonnage } = await measure(id);
    expect(designs.map((d) => d.id)).toEqual([id]);
    expect(score.paired).toBe(designs[0].status.requested);
    expect(
      weaponSizeFailures({
        variant: id,
        loadout: designs[0].roster.loadout,
        tonnage,
        table: studio.record.table,
        boardTable: board.record.table,
      }),
    ).toEqual([]);
    for (const { record, stockIssues, stockBacks } of [studio, board]) {
      expect(record.table.chassisId).toBe(id);
      expect([
        ...stockIssues.flat(),
        ...stockBacks.flat(),
        ...record.registrationIssues,
        ...record.sectionIssues,
      ]).toEqual([]);
    }
  }
});

for (const level of LEVELS) {
  itWithModels(
    'seats every limb gun on its own section and clears the cockpit on ' +
      level,
    async () => {
      const {
        designs,
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await defaultPrint();
      const verify = createGalleryVerifier(surfaces, table, level, tonnage);
      const visor = meshTree(
        surfaces.filter((s) => s.material === MechPartMaterial.Eye),
      );
      const treeWithout = (...parts: S[]) =>
        meshTree(
          segmentBodySurfaces(
            surfaces,
            parts.flatMap((s) => sectionSubtree(s, table.configuration)),
            table.sectionCuts,
          ).surfaces,
        );
      const body = meshTree(surfaces);
      const torso = treeWithout(S.HEAD, S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM);
      const limbs = new Map([
        [L.LEFT_ARM, S.LEFT_UPPER_ARM],
        [L.RIGHT_ARM, S.RIGHT_UPPER_ARM],
        [L.LEFT_LEG, S.LEFT_SHIN],
        [L.RIGHT_LEG, S.RIGHT_SHIN],
      ]);
      const without = new Map(
        [...limbs.values()].map((id) => [id, treeWithout(id)]),
      );
      expect(verify.checkSections()).toEqual([]);
      for (const loadout of [
        ...banks,
        ...designs.map((d) => d.roster.loadout),
      ]) {
        expect(verify.checkLoadout(loadout)).toEqual([]);
        const result = assembleCustomMount(
          {
            assetId: reference,
            level,
            tonnage,
            table,
            loadout,
            bodySurfaces: [],
          },
          (seat, styles, at, sizing) => {
            const built = seatHardware(seat, styles, at, sizing);
            expect(styles).toHaveLength(1);
            const part = meshTree([...built.weapons.flat(), ...built.supports]);
            if (loadout === full && seat.extraPoint?.side) {
              // The laser brackets seat along the armour and across it.
              // A skirt that catches only the rim reaches just 0.13 across.
              const contacts = contactPoints(meshTree(built.supports), body);
              const { min, max } = body.box.clone().setFromPoints(contacts);
              expect(max.y - min.y).toBeGreaterThan(1);
              expect(Math.max(max.x - min.x, max.z - min.z)).toBeGreaterThan(
                0.5,
              );
            }
            const limb = limbs.get(seat.location);
            if (limb) {
              expect(seat.section).toBe(limb);
              const rest = without.get(limb)!;
              // Every contact must disappear with this limb, even at a shoulder seam.
              expect([
                seat.id,
                crosses(part, body),
                crosses(part, rest),
              ]).toEqual([seat.id, true, false]);
            } else if (seat.location === L.HEAD) {
              expect(part.box.max.z).toBeLessThan(visor.box.min.z);
            } else {
              expect([seat.id, crosses(part, torso)]).toEqual([seat.id, true]);
            }
            expect(Math.abs(seat.anchor.rest.forward[0])).toBeLessThanOrEqual(
              Math.sin(Math.PI / 36),
            );
            return built;
          },
        );
        const used = new Set(result.placements.map((p) => p.hardpointId));
        expect(used.size).toBe(result.placements.length);
        if (loadout === full) expect(used.size).toBe(47);
      }
      expect(
        hangingBacks(table, banks, { body: surfaces, level, tonnage }).flat(),
      ).toEqual([]);
    },
  );

  itWithModels(
    'clears ordinary weapons and mixed launchers on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await defaultPrint();
      const v = createGalleryVerifier(surfaces, table, level, tonnage);
      for (const [loc, n] of capacity) {
        const check = (names: string[]) =>
          expect([loc, names, v.checkLoadout(row(loc, names))]).toEqual([
            loc,
            names,
            [],
          ]);
        for (const [name, slots] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['SRM 2', 1],
          [rack, 1],
          ['LRM 5', 1],
          ['SRM 6', 2],
          ['LRM 10', 2],
          ['Large Laser', 2],
          [large, 3],
          ['PPC', 3],
          ['AC/5', 4],
        ] as const) {
          for (
            let count = 1;
            count <= Math.min(4, Math.floor(n / slots));
            count++
          )
            check(Array(count).fill(name));
        }
        if (n < 8) continue;
        for (const third of ['SRM 2', rack, 'SRM 6', 'LRM 5', 'LRM 10']) {
          for (let i = 0; i < 3; i++) {
            const set = [large, large];
            set.splice(i, 0, third);
            check(set);
          }
        }
        for (const set of [
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['AC/5', 'PPC', laser],
          [large, laser, rack, 'LRM 10'],
        ]) {
          check(set);
          check([...set].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? rack : laser)));
      }
    },
  );
}
