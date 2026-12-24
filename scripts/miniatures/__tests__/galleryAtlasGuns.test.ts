/**
 * Atlas R3 on the gallery's cheek plate and hanging-arm cuts.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Triangle } from 'three';

import type { IChassisHardpointTable } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { reachesCut } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { prepareBody } from '../gallery/prepare';
import { createGalleryVerifier } from '../gallery/verify';
import { segmentBodySurfaces } from '../meshMemory';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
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
    'atlas-as7-d',
    'atlas-r3',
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
    instanceId: location + '-' + i,
    name,
    equipmentId: name,
    location,
    isRearMounted: false,
  }));
}
const battery = slots.flatMap(([location, count]) =>
  guns(location, Array(count).fill(laser)),
);

/** Use the artist's cut planes to distinguish a wrist contact from a hand
 * contact. A volume containing a child includes the child's armor too. */
function onLimb(
  table: IChassisHardpointTable,
  section: S,
  hits: ReturnType<typeof contactPoints>,
) {
  const chain = sectionSubtree(section, table.configuration);
  const cuts = table.sectionCuts!.filter((c) => chain.includes(c.section));
  return hits.some((hit) => {
    const point = hit.toArray();
    const on = cuts.filter(
      ({ bounds, plane }) =>
        (!bounds ||
          point.every((p, i) => p >= bounds.lo[i] && p <= bounds.hi[i])) &&
        reachesCut({ lo: point, hi: point }, plane),
    );
    return on.length === 1 && on[0].section === section;
  });
}

/** A rim hit alone can pass the intersection check. Require a triangle
 * spanning the contact patch on the armor, in square body units. */
function saddlePatch(hits: ReturnType<typeof contactPoints>) {
  if (!hits.length) return 0;
  const first = hits[0];
  const far = hits.reduce((a, b) =>
    first.distanceToSquared(a) > first.distanceToSquared(b) ? a : b,
  );
  return Math.max(...hits.map((p) => new Triangle(first, far, p).getArea()));
}

itWithModels(
  'fits all 195 stock guns and the full battery at assault size',
  async () => {
    const { record, stock } = await measured();
    expect(record.tonnage).toBe(100);
    expect(stock).toHaveLength(31);
    expect(record.variants.flatMap((v) => v.weapons)).toHaveLength(195);
    expect(
      record.variants.filter((v) => !v.clear).map((v) => v.stockId),
    ).toEqual(['atlas-as7-h']);
    for (const row of stock) {
      // The AS7-H's hatchet has no model. Its ranged weapons still have to fit.
      expect(row.withheld?.map((m) => m.name)).toEqual(
        row.stockId === 'atlas-as7-h' ? ['Hatchet'] : [],
      );
      expect(weaponSizeFailures({ ...row, withheld: [] })).toEqual([]);
      for (const level of LEVELS) expect(row.hanging?.[level]).toEqual([]);
    }
    expect(
      weaponSizeFailures({
        variant: 'Atlas battery',
        table: record.levels.studio.table,
        boardTable: record.levels.board.table,
        tonnage: record.tonnage,
        loadout: battery,
      }),
    ).toEqual([]);
  },
  240_000,
);

for (const level of LEVELS) {
  itWithModels(
    'seats the stock guns and 47 separate lasers on their own armor on ' +
      level,
    async () => {
      const { record, surfaces, stock } = await measured();
      const { table } = record.levels[level];
      const body = surfaces[level],
        { tonnage } = record;
      const verifier = createGalleryVerifier(body, table, level, tonnage);
      const hull = meshTree(body);
      const visor = meshTree(body.filter((s) => s.material === M.Eye));
      const arms = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM].flatMap((id) =>
        sectionSubtree(id, table.configuration),
      );
      const torso = meshTree(
        segmentBodySurfaces(body, arms, table.sectionCuts).surfaces,
      );
      const inspected = new Set<string>();
      const check = (loadout: readonly IMiniatureMount[]) => {
        expect(verifier.checkLoadout(loadout)).toEqual([]);
        const { placements } = assembleCustomMount(
          {
            assetId: table.chassisId,
            bodySurfaces: [],
            table,
            level,
            tonnage,
            loadout,
          },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            const key = seat.id + '=' + styles.join();
            if (!styles.length || inspected.has(key)) return hardware;
            inspected.add(key);
            // All 47 forward seats, including each section's first four, point ahead.
            if (seat.facing === HardpointFacing.FRONT) {
              const [x, y] = seat.anchor.rest.forward;
              expect(Math.abs(Math.atan2(x, y))).toBeLessThanOrEqual(
                (5 * Math.PI) / 180,
              );
            }
            const part = meshTree([
              ...hardware.weapons.flat(),
              ...hardware.supports,
            ]);
            if (seat.saddle && loadout === battery) {
              const foot = meshTree([hardware.supports[0]]);
              const armor =
                seat.location === L.LEFT_TORSO ||
                seat.location === L.RIGHT_TORSO
                  ? torso
                  : hull;
              const area = saddlePatch(contactPoints(foot, armor));
              expect([key, area > 0.25]).toEqual([key, true]);
            }
            expect([key, crosses(part, visor)]).toEqual([key, false]);
            if (seat.location === L.HEAD)
              expect(part.box.min.z).toBeGreaterThan(visor.box.max.z);
            if (
              seat.location === L.LEFT_TORSO ||
              seat.location === L.RIGHT_TORSO
            )
              expect([key, crosses(part, torso)]).toEqual([key, true]);
            if (
              [L.LEFT_ARM, L.RIGHT_ARM, L.LEFT_LEG, L.RIGHT_LEG].includes(
                seat.location,
              )
            ) {
              expect([
                key,
                onLimb(table, seat.section, contactPoints(part, hull)),
              ]).toEqual([key, true]);
            }
            return hardware;
          },
        );
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          placements.length,
        );
        return placements.length;
      };
      expect(check(battery)).toBe(47);
      expect(stock.reduce((sum, row) => sum + check(row.loadout), 0)).toBe(195);
      // Broad racks reach past the sloping shoulders and wrists. Check every
      // back corner as well as the muzzle and contact with the intended limb.
      const banks = ['SRM 4', 'LRM 10', 'LRM 15'].map((name) =>
        slots.flatMap(([location, count]) => {
          if (count < 8) return [];
          if (name === 'LRM 15' && count === 8)
            return guns(location, ['LRM 10', name, name]);
          return guns(location, Array(4).fill(name));
        }),
      );
      for (const bank of banks) expect(check(bank)).toBe(bank.length);
      expect(
        hangingBacks(table, [battery, ...banks], {
          body,
          level,
          tonnage,
        }).flat(),
      ).toEqual([]);
    },
    240_000,
  );

  itWithModels(
    'clears ordinary guns and mixed launcher banks on ' + level,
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
        const check = (names: readonly string[]) => {
          expect([
            location,
            names,
            verifier.checkLoadout(guns(location, names)),
          ]).toEqual([location, names, []]);
        };
        for (const [name, cost] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['SRM 2', 1],
          ['SRM 4', 1],
          ['LRM 5', 1],
          ['SRM 6', 2],
          ['LRM 10', 2],
          ['Large Laser', 2],
          ['LRM 15', 3],
          ['PPC', 3],
          ['AC/5', 4],
        ] as const) {
          for (
            let n = 1;
            n <= Math.min(name === laser ? count : 4, Math.floor(count / cost));
            n++
          )
            check(Array(n).fill(name));
        }
        if (count >= 2) {
          const mixed = [laser, 'SRM 4', 'Machine Gun'].slice(0, count);
          check(mixed);
          check([...mixed].reverse());
        }
        if (count < 8) continue;
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
        for (const third of ['SRM 2', 'SRM 4', 'SRM 6', 'LRM 5', 'LRM 10']) {
          for (let i = 0; i < 3; i++) {
            const names = ['LRM 15', 'LRM 15'];
            names.splice(i, 0, third);
            check(names);
          }
        }
        for (const names of [
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['AC/5', 'PPC', laser],
          ['LRM 15', laser, 'SRM 4', 'LRM 10'],
        ]) {
          check(names);
          check([...names].reverse());
        }
      }
    },
    240_000,
  );
}
