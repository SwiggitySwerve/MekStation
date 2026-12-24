/** All thirteen Cyclops variants share the CP-10-Z print. */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(240_000);

const reference = 'cyclops-cp-10-z';
const load = galleryPrintFixture(reference);
async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const { geometry, asset, stockId, stock, studio, board } = await load();
  const loadouts = stock.map(({ roster }) => roster.loadout);
  const input = { asset, geometry, body, stockId, loadouts, views: false };
  const high = await measureLevel(input, MountLevel.Studio, studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    board,
    high.record.table.hardpoints,
  );
  return { stock, tonnage: body.tonnage, studio: high, board: low };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

const sections = [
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
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: location + '-' + i,
    location,
    name,
    equipmentId: name,
    isRearMounted: false,
  }));
}
const battery = sections.flatMap(([location, n]) =>
  row(location, Array(n).fill(laser)),
);
const launchers = sections.flatMap(([location, n]) =>
  n === 8
    ? row(location, ['LRM 15', 'LRM 15', 'LRM 10'])
    : n === 12
      ? row(location, Array(4).fill('LRM 15'))
      : [],
);
const shortRange = sections.flatMap(([location, n]) =>
  row(location, Array(Math.min(n, 4)).fill('SRM 4')),
);

for (const level of LEVELS)
  describeWithModels('Cyclops on ' + level, () => {
    it('fits all 69 stock guns at assault size with one bracket per weapon', async () => {
      const data = await measured();
      const { record, stockIssues, stockBacks } = data[level];
      expect(data.tonnage).toBe(90);
      expect(data.stock).toHaveLength(13);
      expect(data.stock.flatMap(({ status }) => status.weapons)).toHaveLength(
        69,
      );
      expect(record.table.chassisId).toBe('cyclops-lineart');
      expect(record.registrationIssues).toEqual([]);
      expect(stockIssues.flat()).toEqual([]);
      expect(stockBacks.flat()).toEqual([]);
      for (const { id, roster, status } of data.stock) {
        const { placements } = assembleCustomMount({
          assetId: record.table.chassisId,
          level,
          table: record.table,
          bodySurfaces: [],
          loadout: roster.loadout,
          tonnage: data.tonnage,
        });
        expect([
          id,
          new Set(placements.map((p) => p.hardpointId)).size,
        ]).toEqual([id, status.weapons.length]);
        if (level === MountLevel.Studio)
          expect(
            weaponSizeFailures({
              variant: id,
              loadout: roster.loadout,
              table: record.table,
              boardTable: data.board.record.table,
              tonnage: data.tonnage,
            }),
          ).toEqual([]);
      }
    });

    it('supports 47 distinct lasers on their own sections and leaves the lens clear', async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const without = (...roots: S[]) =>
        segmentBodySurfaces(
          surfaces,
          roots.flatMap((s) => sectionSubtree(s, table.configuration)),
          table.sectionCuts,
        ).surfaces;
      const torso = meshTree(
        without(S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD),
      );
      const armor = meshTree(surfaces);
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      // A forearm gun has to touch after losing the hand, then lose its
      // support with the forearm itself. Apply the same two checks at each joint.
      const limbs = new Map(
        [
          S.LEFT_UPPER_ARM,
          S.RIGHT_UPPER_ARM,
          S.LEFT_FOREARM,
          S.RIGHT_FOREARM,
          S.LEFT_HAND,
          S.RIGHT_HAND,
          S.LEFT_SHIN,
          S.RIGHT_SHIN,
          S.LEFT_FOOT,
          S.RIGHT_FOOT,
        ].map((s) => [s, meshTree(without(s))] as const),
      );
      const child = new Map([
        [S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
        [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
        [S.LEFT_FOREARM, S.LEFT_HAND],
        [S.RIGHT_FOREARM, S.RIGHT_HAND],
        [S.LEFT_SHIN, S.LEFT_FOOT],
        [S.RIGHT_SHIN, S.RIGHT_FOOT],
      ]);
      const { placements } = assembleCustomMount(
        {
          assetId: table.chassisId,
          level,
          table,
          tonnage,
          bodySurfaces: [],
          loadout: battery,
        },
        (seat, styles, at, size) => {
          const hardware = seatHardware(seat, styles, at, size);
          expect(styles).toEqual(['laser.s2']);
          const parts = [...hardware.weapons.flat(), ...hardware.supports];
          const part = meshTree(parts);
          const distal = child.get(seat.section);
          const support = distal ? limbs.get(distal)! : armor;
          expect([seat.id, crosses(part, support)]).toEqual([seat.id, true]);
          expect(Math.abs(seat.anchor.rest.forward[0])).toBeLessThanOrEqual(
            Math.sin(Math.PI / 36),
          );
          if (seat.location === L.HEAD)
            expect(part.box.min.z).toBeGreaterThan(visor.hi[2]);
          if (seat.location === L.LEFT_TORSO || seat.location === L.RIGHT_TORSO)
            expect([seat.id, crosses(part, torso)]).toEqual([seat.id, true]);
          const remaining = limbs.get(seat.section);
          if (remaining)
            expect([seat.id, crosses(part, remaining)]).toEqual([
              seat.id,
              false,
            ]);
          return hardware;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      if (level === MountLevel.Studio) {
        const { board } = await measured();
        for (const loadout of [battery, launchers, shortRange]) {
          expect(
            weaponSizeFailures({
              variant: 'cyclops-custom',
              loadout,
              table,
              boardTable: board.record.table,
              tonnage,
            }),
          ).toEqual([]);
        }
      }
    });

    it('clears mixed guns and launcher banks and supports their back corners', async () => {
      const {
        tonnage,
        [level]: {
          record: { table, customLoadout },
          surfaces: body,
        },
      } = await measured();
      const verifier = createGalleryVerifier(body, table, level, tonnage);
      expect(verifier.checkSections()).toEqual([]);
      for (const mounts of [customLoadout, battery, launchers, shortRange])
        expect(verifier.checkLoadout(mounts)).toEqual([]);
      expect(
        hangingBacks(table, [battery, launchers, shortRange], {
          body,
          level,
          tonnage,
        }).flat(),
      ).toEqual([]);
      for (const [location, count] of sections) {
        const check = (guns: string[]) =>
          expect([
            location,
            guns,
            verifier.checkLoadout(row(location, guns)),
          ]).toEqual([location, guns, []]);
        for (const [gun, slots] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['SRM 2', 1],
          ['SRM 4', 1],
          ['SRM 6', 2],
          ['LRM 5', 1],
          ['LRM 10', 2],
          ['LRM 15', 3],
          ['Large Laser', 2],
          ['PPC', 3],
          ['AC/5', 4],
        ] as const)
          for (let n = 1; n <= Math.min(4, Math.floor(count / slots)); n++)
            check(Array(n).fill(gun));
        if (count < 8) continue;
        for (const third of ['SRM 2', 'SRM 4', 'SRM 6', 'LRM 5', 'LRM 10'])
          for (let i = 0; i < 3; i++) {
            const guns = ['LRM 15', 'LRM 15'];
            guns.splice(i, 0, third);
            check(guns);
          }
        for (const guns of [
          ['LRM 5', 'LRM 10', 'SRM 6', 'LRM 15'],
          ['LRM 15', 'LRM 15', 'SRM 4', 'SRM 4'],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['AC/5', 'PPC', laser],
          ['LRM 15', laser, 'SRM 4', 'LRM 10'],
        ]) {
          check(guns);
          check(guns.reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
    });
  });
