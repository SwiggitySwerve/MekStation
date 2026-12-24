/**
 * Stock and workshop fittings on the four-legged Goliath.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { reachesCut } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { legChainsForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { hangingBacks } from '../gallery/gunBacks';
import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { contactPoints, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'goliath-gol-1h';
const load = galleryPrintFixture(id, MechConfiguration.QUAD);
const legs = legChainsForConfiguration(MechConfiguration.QUAD);
const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
const sections = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  ...legs.map(({ location }) => [location, 2] as const),
  ...sides.map((location) => [location, 12] as const),
] as const;
const laser = 'Medium Laser';

function row(location: L, names: string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: location + '-' + i,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}
const full = sections.flatMap(([location, n]) =>
  row(location, Array(n).fill(laser)),
);

const rear = [L.CENTER_TORSO, ...sides, L.REAR_LEFT_LEG, L.REAR_RIGHT_LEG].map(
  (location) => ({ ...row(location, [laser])[0], isRearMounted: true }),
);

async function measure() {
  const { body } = exactGalleryPrint(id).job;
  const { geometry, asset, stockId, stock, studio, board } = await load();
  const loadouts = stock.map(({ roster }) => roster.loadout);
  const input = { body, asset, geometry, stockId, loadouts, views: false };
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

itWithModels(
  'draws all 107 stock Goliath weapons and 35 separate lasers at assault size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(80);
    expect(stock).toHaveLength(16);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(107);
    for (const found of [studio, board]) {
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
    }
    const cases = stock.map((s) => ({
      variant: s.id,
      loadout: s.roster.loadout,
    }));
    for (const design of [...cases, { variant: 'full', loadout: full }]) {
      expect(
        weaponSizeFailures({
          ...design,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
    }
  },
  240_000,
);

for (const level of LEVELS) {
  itWithModels(
    'anchors each gun to its own Goliath section on ' + level,
    async () => {
      const {
        stock,
        tonnage,
        [level]: {
          surfaces,
          record: { table, customLoadout },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(customLoadout)).toEqual([]);
      expect(verifier.checkLoadout(full)).toEqual([]);
      const hull = meshTree(surfaces);
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Lower,
      );
      expect(visor.has).toBe(true);
      const options = { table, assetId: id, level, tonnage, bodySurfaces: [] };
      const cuts = table.sectionCuts!;
      const loads = [full, rear, ...stock.map((s) => s.roster.loadout)];
      for (const loadout of loads) {
        const { placements, leftOff } = assembleCustomMount(
          { ...options, loadout },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            expect(styles).toHaveLength(1);
            const { forward, origin } = seat.anchor.rest;
            expect(forward[1]).toBe(
              seat.facing === HardpointFacing.REAR ? -1 : 1,
            );
            if (seat.location === L.CENTER_TORSO) expect(origin[0]).toBe(0);
            const gun = meshTree([
              ...hardware.weapons.flat(),
              ...hardware.supports,
            ]);
            if (seat.location === L.HEAD)
              expect(gun.box.max.z).toBeLessThan(visor.lo[2]);
            const leg = legs.find((l) => l.location === seat.location);
            // The hip includes the shin and foot. The deepest matching cut owns
            // the support, even when the back of a gun also reaches its neighbour.
            const onSection = contactPoints(gun, hull).some(({ x, y, z }) => {
              const p = [x, y, z] as const;
              const touches = (section: (typeof legs)[number]['thigh']) =>
                cuts.some(
                  (c) =>
                    c.section === section &&
                    (!c.bounds || inBounds(x, y, z, c.bounds)) &&
                    reachesCut({ lo: p, hi: p }, c.plane),
                );
              if (leg)
                return (
                  [leg.foot, leg.shin, leg.thigh].find(touches) === seat.section
                );
              if (legs.some((l) => touches(l.thigh))) return false;
              return seat.location === L.CENTER_TORSO || touches(seat.section);
            });
            expect([seat.id, onSection]).toEqual([seat.id, true]);
            return hardware;
          },
        );
        expect(leftOff).toEqual([]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          loadout === full ? 35 : placements.length,
        );
      }
      const head = assembleCustomMount({
        ...options,
        loadout: row(L.HEAD, ['SRM 4']),
      });
      expect(groupBounds(head.surfaces, G.Lower).hi[2]).toBeLessThan(
        visor.lo[2],
      );
      for (const [variant, main] of [
        ['goliath-c', 'lt-front'],
        [id, 'rt-front'],
        ['goliath-gol-4s', 'ct-front'],
      ]) {
        const loadout = stock.find((s) => s.id === variant)!.roster.loadout;
        const { placements } = assembleCustomMount({ ...options, loadout });
        const gun = placements.find((p) => /^(gauss|ppc)\./.test(p.style));
        expect(gun?.hardpointId).toBe(main);
      }
    },
    240_000,
  );

  itWithModels(
    'clears ordinary mixes and supports the backs of Goliath launcher banks on ' +
      level,
    async () => {
      const {
        tonnage,
        [level]: {
          surfaces,
          record: { table },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      const batteries = [
        full,
        rear,
        sections.flatMap(([location, n]) =>
          row(location, Array(Math.min(n, 4)).fill('SRM 4')),
        ),
        ...[3, 4].map((n) =>
          sides.flatMap((l) => row(l, Array(n).fill('LRM 15'))),
        ),
      ];
      for (const loadout of batteries)
        expect(verifier.checkLoadout(loadout)).toEqual([]);
      expect(
        hangingBacks(table, batteries, { body: surfaces, level, tonnage }),
      ).toEqual(batteries.map(() => []));
      for (const [location, slots] of sections) {
        const check = (names: string[]) =>
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        for (const name of [
          laser,
          'Machine Gun',
          'SRM 2',
          'SRM 4',
          'LRM 5',
          'SRM 6',
          'LRM 10',
          'Large Laser',
          'PPC',
          'AC/5',
          'LRM 15',
        ]) {
          if (slots < 12 && ['LRM 15', 'PPC', 'AC/5'].includes(name)) continue;
          for (let n = 1; n <= Math.min(4, slots); n++)
            check(Array(n).fill(name));
        }
        if (slots < 12) continue;
        for (const mix of [
          ['LRM 15', 'SRM 6', laser],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['AC/5', 'PPC', laser],
          ['LRM 15', laser, 'SRM 4', 'LRM 10'],
        ]) {
          check(mix);
          check([...mix].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
    },
    240_000,
  );
}
