/**
 * The Archer's sloping launch bays, center pairs and arm brackets.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { reachesCut } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import { isPrimarySeat } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { loseSections } from '../gallery/sectionLoss';
import { createGalleryVerifier } from '../gallery/verify';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import {
  recordRows,
  weaponSizeFailures,
  withRosters,
} from '../weaponSizeCheck';
import { loadArcher } from './archerBody.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// A rim or a single point cannot support a bracket. Find a long chord
// across its contact with the casting and require width away from that line.
function contactArea(points: ReturnType<typeof contactPoints>): number {
  if (!points.length) return 0;
  const farthest = (origin: (typeof points)[number]) =>
    points.reduce((a, b) =>
      origin.distanceToSquared(a) > origin.distanceToSquared(b) ? a : b,
    );
  const a = farthest(points[0]);
  const chord = farthest(a).clone().sub(a);
  return points.reduce(
    (max, p) =>
      Math.max(max, chord.clone().cross(p.clone().sub(a)).length() / 2),
    0,
  );
}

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
    name,
    equipmentId: name,
    location,
    instanceId: location + '-' + i,
    isRearMounted: false,
  }));
}
const battery = slots.flatMap(([location, count]) =>
  guns(location, Array(count).fill(laser)),
);
async function rosters() {
  const { record } = await loadArcher(MountLevel.Studio);
  return withRosters(recordRows(record));
}
let rows: ReturnType<typeof rosters> | undefined;
const stock = () => (rows ??= rosters());

itWithModels(
  'fits 190 ranged weapons on 30 Archers at heavy size, leaving only the 2KH Hatchet',
  async () => {
    const { record } = await loadArcher(MountLevel.Studio);
    expect(record.tonnage).toBe(70);
    expect(record.variants).toHaveLength(30);
    expect(record.variants.flatMap((v) => v.weapons)).toHaveLength(190);
    const variants = await stock();
    expect(
      variants.flatMap(
        (row) => row.withheld?.map((m) => [row.stockId, m.name]) ?? [],
      ),
    ).toEqual([['archer-arc-2kh', 'Hatchet']]);
    for (const row of variants) {
      expect(weaponSizeFailures({ ...row, withheld: [] })).toEqual([]);
      for (const level of LEVELS) expect(row.hanging?.[level]).toEqual([]);
    }
    expect(
      weaponSizeFailures({
        variant: 'Archer battery',
        table: record.levels.studio.table,
        boardTable: record.levels.board.table,
        loadout: battery,
        tonnage: record.tonnage,
      }),
    ).toEqual([]);
  },
  240000,
);

for (const level of LEVELS) {
  itWithModels(
    'aims every forward gun within five degrees of straight ahead on ' + level,
    async () => {
      const { table } = await loadArcher(level);
      const front = table.hardpoints
        .filter(isPrimarySeat)
        .filter((seat) => seat.facing === 'front');
      for (const [location, count] of slots) {
        const seats = front.filter((seat) => seat.location === location);
        expect(seats).toHaveLength(count);
        for (const seat of seats) {
          const [x, y] = seat.anchor.rest.forward;
          const yaw = (Math.atan2(Math.abs(x), y) * 180) / Math.PI;
          expect([seat.id, yaw <= 5]).toEqual([seat.id, true]);
        }
      }
    },
    240000,
  );
  itWithModels(
    'keeps every stock gun and all 47 lasers clear of the visor and on their own armor on ' +
      level,
    async () => {
      const { record, body, table, info } = await loadArcher(level);
      const { tonnage } = record;
      const verifier = createGalleryVerifier(body, table, level, tonnage);
      const visor = meshTree(
        body.filter((s) => s.material === MechPartMaterial.Eye),
      );
      const cuts = table.sectionCuts!;
      const torso = meshTree(
        loseSections(
          body,
          [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM],
          cuts,
          table.configuration,
        ).after,
      );
      const hull = meshTree(body);
      expect(verifier.checkSections()).toEqual([]);
      const variants = await stock();
      const banks = [
        ['SRM 4', 'SRM 4', 'SRM 4', 'SRM 4'],
        ['LRM 15', 'LRM 15', 'LRM 10'],
      ].map((names) =>
        slots.flatMap(([loc, n]) => (n >= 8 ? guns(loc, names) : [])),
      );
      for (const loadout of [
        battery,
        ...banks,
        ...variants.map((v) => v.loadout),
      ]) {
        const { placements } = assembleCustomMount(
          {
            assetId: record.modelId,
            level,
            tonnage,
            table,
            bodySurfaces: [],
            loadout,
          },
          (seat, styles, at, sizing) => {
            const part = seatHardware(seat, styles, at, sizing);
            if (!styles.length) return part;
            if (seat.saddle || seat.extraPoint?.side) {
              const support = part.supports[0];
              const area = contactArea(
                contactPoints(meshTree([support]), hull),
              );
              expect([seat.id, area > 0.25]).toEqual([seat.id, true]);
            }
            const hardware = meshTree([
              ...part.supports,
              ...part.weapons.flat(),
            ]);
            expect([seat.id, crosses(hardware, visor)]).toEqual([
              seat.id,
              false,
            ]);
            if (seat.id === 'hd-front')
              expect(hardware.box.max.z).toBeLessThan(visor.box.min.z);
            if (
              seat.location === L.LEFT_TORSO ||
              seat.location === L.RIGHT_TORSO
            )
              expect([seat.id, crosses(hardware, torso)]).toEqual([
                seat.id,
                true,
              ]);
            if (
              [L.LEFT_ARM, L.RIGHT_ARM, L.LEFT_LEG, L.RIGHT_LEG].includes(
                seat.location,
              )
            ) {
              // A contact in the hand alone does not support a forearm mount.
              const chain = sectionSubtree(seat.section, table.configuration);
              const held = contactPoints(hardware, hull).some((hit) => {
                const p = hit.toArray();
                const inside = (id: S) =>
                  cuts.some(
                    (c) =>
                      c.section === id &&
                      c.group === seat.group &&
                      (!c.bounds || inBounds(...p, c.bounds)) &&
                      reachesCut({ lo: p, hi: p }, c.plane),
                  );
                return (
                  inside(seat.section) &&
                  !chain.some((id) => id !== seat.section && inside(id))
                );
              });
              expect([seat.id, held]).toEqual([seat.id, true]);
            }
            return part;
          },
        );
        if (loadout === battery) expect(placements).toHaveLength(47);
        // A smaller companion rack must leave the printed bay to the main LRM.
        for (const [location, bay] of [
          [L.LEFT_TORSO, 'lt-front'],
          [L.RIGHT_TORSO, 'rt-front'],
        ] as const) {
          const primary = loadout.find(
            (m) => m.location === location && /^LRM (15|20)\b/.test(m.name),
          );
          if (primary)
            expect(
              placements.find((p) => p.instanceId === primary.instanceId)
                ?.hardpointId,
            ).toBe(bay);
        }
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          placements.length,
        );
        expect(verifier.checkLoadout(loadout)).toEqual([]);
      }
      expect(verifier.checkLoadout(info.customLoadout)).toEqual([]);
      expect(
        hangingBacks(table, [battery, ...banks], {
          body,
          level,
          tonnage,
        }).flat(),
      ).toEqual([]);
    },
    240000,
  );

  itWithModels(
    'fits ordinary guns, mixed racks and four launchers per side on ' + level,
    async () => {
      const { record, body, table } = await loadArcher(level);
      const verifier = createGalleryVerifier(
        body,
        table,
        level,
        record.tonnage,
      );
      for (const [location, count] of slots) {
        const check = (names: string[]) =>
          expect([
            location,
            names,
            verifier.checkLoadout(guns(location, names)),
          ]).toEqual([location, names, []]);
        for (const [name, cost] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['SRM 2', 1],
          ['SRM 4', 1],
          ['LRM 5', 1],
          ['SRM 6', 2],
          ['Large Laser', 2],
          ['LRM 10', 2],
          ['PPC', 3],
          ['LRM 15', 3],
          ['AC/5', 4],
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
    },
    240000,
  );
}
