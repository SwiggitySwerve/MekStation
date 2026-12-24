/** The original Shadow Hawk has a right cheek launcher and a left shoulder cannon. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { assetFile } from '@/components/gameplay/miniatureAssets/pack';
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
import { detailComparison } from '../gallery/registration';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { contactPoints, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'shadow-hawk-shd-2h';
const assetId = 'shadow-hawk-original';
const load = galleryPrintFixture(reference);
const installed = LEVELS.some((level) =>
  existsSync(
    join(__dirname, '../../../public/miniatures', assetFile(assetId, level)),
  ),
);
const withPrint =
  installed || process.env.MEKSTATION_REQUIRE_MODELS === '1' ? it : it.skip;
jest.setTimeout(240_000);

async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const { geometry, asset, stockId, stock, studio, board } = await load();
  const input = {
    asset,
    geometry,
    body,
    stockId,
    loadouts: stock.map(({ roster }) => roster.loadout),
    views: false,
  };
  const high = await measureLevel(input, MountLevel.Studio, studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    board,
    high.record.table.hardpoints,
  );
  return { stock, tonnage: body.tonnage, studio: high, board: low };
}
let cache: ReturnType<typeof measure> | undefined;
const measured = () => (cache ??= measure());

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
    name,
    equipmentId: name,
    location,
    isRearMounted: false,
  }));
}
const full = sections.flatMap(([loc, n]) => row(loc, Array(n).fill(laser)));
const banks = ['SRM 4', 'LRM 15'].map((name) =>
  sections.flatMap(([loc, n]) => {
    if (n < 8) return [];
    if (name === 'SRM 4') return row(loc, Array(4).fill(name));
    return row(loc, [name, name, n === 8 ? 'LRM 10' : name]);
  }),
);

withPrint(
  'gives 120 stock guns and all 47 custom lasers separate table-size mounts',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(55);
    expect(stock).toHaveLength(26);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(120);
    for (const { variant, loadout } of [
      ...stock.map(({ id, roster }) => ({
        variant: id,
        loadout: roster.loadout,
      })),
      { variant: 'battery', loadout: full },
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
withPrint('registers the same two head tubes on both levels', async () => {
  const { studio, board } = await measured();
  expect(
    detailComparison(
      studio.record.table.hardpoints,
      board.record.table.hardpoints,
    ).filter((d) => d.issue),
  ).toEqual([]);
});
for (const level of LEVELS) {
  withPrint(
    'keeps all stock guns on armor and clear of the visor on ' + level,
    async () => {
      const {
        stock,
        tonnage,
        [level]: { record, stockIssues, stockBacks, surfaces },
      } = await measured();
      const { table } = record;
      expect(table.chassisId).toBe(assetId);
      expect(stockIssues.flat()).toEqual([]);
      expect(stockBacks.flat()).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      for (const { id, roster, status } of stock) {
        const { placements, leftOff } = assembleCustomMount(
          {
            assetId,
            level,
            table,
            tonnage,
            loadout: roster.loadout,
            bodySurfaces: [],
          },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            if (seat.section === S.HEAD && styles.length)
              expect(
                groupBounds(hardware.weapons[0], G.Upper).lo[0],
              ).toBeGreaterThan(visor.hi[0]);
            return hardware;
          },
        );
        expect(leftOff).toEqual([]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          status.weapons.length,
        );
        if (id === reference)
          expect(
            placements.find((p) => p.style === 'autocannon.s1.r5')?.hardpointId,
          ).toBe('lt-front');
      }
    },
  );
  withPrint(
    'anchors all 47 places to their own sections on ' + level,
    async () => {
      const {
        stock,
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const options = { assetId, table, tonnage, level, bodySurfaces: [] };
      const without = (...roots: S[]) =>
        segmentBodySurfaces(
          surfaces,
          roots.flatMap((s) => sectionSubtree(s, table.configuration)),
          table.sectionCuts,
        ).surfaces;
      const torso = meshTree(
        without(S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD),
      );
      const limbs = new Map(
        [
          [S.LEFT_FOREARM, S.LEFT_HAND],
          [S.RIGHT_FOREARM, S.RIGHT_HAND],
          [S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
          [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
          [S.LEFT_SHIN, S.LEFT_FOOT],
          [S.RIGHT_SHIN, S.RIGHT_FOOT],
        ].map(([section, end]) => [
          section,
          {
            withLimb: meshTree(without(end)),
            withoutLimb: meshTree(without(section)),
          },
        ]),
      );
      for (const { loadout, count } of [
        ...[full, ...banks].map((loadout) => ({
          loadout,
          count: loadout.length,
        })),
        ...stock.map(({ roster, status }) => ({
          loadout: roster.loadout,
          count: status.weapons.length,
        })),
      ]) {
        const { placements } = assembleCustomMount(
          { ...options, loadout },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            if (!styles.length) return hardware;
            expect(styles).toHaveLength(1);
            expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
            const part = meshTree([
              ...hardware.supports,
              ...hardware.weapons[0],
            ]);
            const limb = limbs.get(seat.section);
            if (limb) {
              const contacts = contactPoints(part, limb.withLimb);
              const remaining = contactPoints(part, limb.withoutLimb);
              expect([
                seat.id,
                contacts.some(
                  (p) => !remaining.some((q) => p.distanceTo(q) < 0.001),
                ),
              ]).toEqual([seat.id, true]);
            } else if (seat.section !== S.HEAD) {
              expect([seat.id, contactPoints(part, torso).length > 0]).toEqual([
                seat.id,
                true,
              ]);
            }
            return hardware;
          },
        );
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(count);
      }
    },
  );
  withPrint('clears ordinary guns and launcher mixes on ' + level, async () => {
    const {
      tonnage,
      [level]: {
        record: { table, customLoadout },
        surfaces,
      },
    } = await measured();
    const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
    expect(verifier.checkLoadout(customLoadout)).toEqual([]);
    expect(verifier.checkLoadout(full)).toEqual([]);
    for (const bank of banks) expect(verifier.checkLoadout(bank)).toEqual([]);
    expect(
      hangingBacks(table, banks, { body: surfaces, level, tonnage }).flat(),
    ).toEqual([]);
    const ordinary: IMiniatureMount[][] = [];
    for (const [location, slots] of sections) {
      const check = (names: string[]) => {
        const loadout = row(location, names);
        if (names.length <= 4) ordinary.push(loadout);
        expect([location, names, verifier.checkLoadout(loadout)]).toEqual([
          location,
          names,
          [],
        ]);
      };
      for (const [gun, cost] of [
        [laser, 1],
        ['Machine Gun', 1],
        ['SRM 2', 1],
        ['SRM 4', 1],
        ['SRM 6', 2],
        ['LRM 5', 1],
        ['LRM 10', 2],
        ['LRM 15', 3],
        ['PPC', 3],
        ['Large Laser', 2],
        ['AC/5', 4],
      ] as const)
        for (let n = 1; n <= Math.min(4, Math.floor(slots / cost)); n++)
          check(Array(n).fill(gun));
      check(Array(slots).fill(laser));
      if (slots < 8) continue;
      for (const names of [
        ['LRM 15', 'LRM 15', 'LRM 10'],
        ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
        ['AC/5', 'PPC', laser],
        ['LRM 15', laser, 'SRM 4', 'LRM 10'],
      ]) {
        check(names);
        check([...names].reverse());
      }
      for (let mask = 0; mask < 16; mask++)
        check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
    }
    expect(
      hangingBacks(table, ordinary, { body: surfaces, level, tonnage }).flat(),
    ).toEqual([]);
  });
}
