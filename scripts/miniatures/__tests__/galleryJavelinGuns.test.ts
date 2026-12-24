/**
 * JVN-10N and the twelve other stock fits share one unarmed body.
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
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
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

const reference = 'javelin-jvn-10n';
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
const laser = 'Medium Laser';
function row(location: L, names: string[]): IMiniatureMount[] {
  return names.map((name, index) => ({
    instanceId: location + '-' + index,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}
const battery = capacity.flatMap(([location, n]) =>
  row(location, Array(n).fill(laser)),
);

itWithModels(
  'seats all 50 stock guns and preserves light-class dimensions on both levels',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(30);
    expect(stock).toHaveLength(13);
    expect(stock.flatMap(({ status }) => status.weapons)).toHaveLength(50);
    for (const fit of [studio, board]) {
      expect(fit.record.issues).toEqual([]);
      expect(fit.record.customIssues).toEqual([]);
      expect(fit.record.probeIssues).toEqual([]);
      expect(fit.record.removals).toEqual([]);
      expect(fit.stockIssues.flat()).toEqual([]);
      expect(fit.stockBacks.flat()).toEqual([]);
      expect(fit.record.registrationIssues).toEqual([]);
    }
    const designs = stock.map(({ id, roster }) => ({
      variant: id,
      loadout: roster.loadout,
    }));
    for (const design of [
      ...designs,
      { variant: 'javelin-custom', loadout: battery },
    ]) {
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
    'supports 47 distinct forward lasers on their own sections on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table, customLoadout },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(customLoadout)).toEqual([]);
      expect(verifier.checkLoadout(battery)).toEqual([]);
      const options = {
        assetId: table.chassisId,
        level,
        table,
        tonnage,
        bodySurfaces: [],
      };
      const visor = meshTree(surfaces.filter((s) => s.material === M.Eye));
      const without = (omit: readonly S[]) =>
        meshTree(
          segmentBodySurfaces(surfaces, omit, table.sectionCuts).surfaces,
        );
      const torso = without(
        [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD].flatMap((id) =>
          sectionSubtree(id, table.configuration),
        ),
      );
      // Contact must survive losing the distal parts and disappear when the
      // named section goes. A wrist mount on the upper arm fails this check.
      const limbs = new Map(
        [
          S.LEFT_UPPER_ARM,
          S.RIGHT_UPPER_ARM,
          S.LEFT_FOREARM,
          S.RIGHT_FOREARM,
          S.LEFT_SHIN,
          S.RIGHT_SHIN,
        ].map((id) => {
          const branch = sectionSubtree(id, table.configuration);
          return [
            id,
            {
              kept: without(branch.filter((s) => s !== id)),
              lost: without(branch),
            },
          ] as const;
        }),
      );
      const { placements } = assembleCustomMount(
        { ...options, loadout: battery },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          const tree = meshTree([
            ...hardware.weapons.flat(),
            ...hardware.supports,
          ]);
          expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
          if (seat.location === L.HEAD)
            expect(tree.box.max.z).toBeLessThan(visor.box.min.z);
          if (
            seat.location === L.LEFT_TORSO ||
            seat.location === L.RIGHT_TORSO
          ) {
            expect([seat.id, crosses(tree, torso)]).toEqual([seat.id, true]);
          }
          if (
            [L.LEFT_ARM, L.RIGHT_ARM, L.LEFT_LEG, L.RIGHT_LEG].includes(
              seat.location,
            )
          ) {
            const own = limbs.get(seat.section)!;
            expect([
              seat.id,
              crosses(tree, own.kept),
              crosses(tree, own.lost),
            ]).toEqual([seat.id, true, false]);
          }
          return hardware;
        },
      );
      const ids = new Set(placements.map((p) => p.hardpointId));
      expect(ids.size).toBe(47);
      const origins = table.hardpoints
        .filter((h) => ids.has(h.id))
        .map((h) => h.anchor.rest.origin.join());
      expect(new Set(origins).size).toBe(47);
      const center = assembleCustomMount({
        ...options,
        loadout: row(L.CENTER_TORSO, [laser]),
      });
      const first = table.hardpoints.find(
        (h) => h.id === center.placements[0].hardpointId,
      )!;
      expect(first.anchor.rest.origin[0]).toBe(0);
    },
    240_000,
  );
  itWithModels(
    'clears ordinary guns and backs the launcher banks on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      const banks = [
        battery,
        capacity.flatMap(([loc, n]) =>
          row(loc, Array(Math.min(n, 4)).fill('SRM 4')),
        ),
        capacity.flatMap(([loc, n]) =>
          row(
            loc,
            n === 12
              ? Array(3).fill('LRM 15')
              : n === 8
                ? ['LRM 15', 'LRM 15', 'LRM 5']
                : [],
          ),
        ),
      ];
      for (const bank of banks) expect(verifier.checkLoadout(bank)).toEqual([]);
      expect(
        hangingBacks(table, banks, { body: surfaces, level, tonnage }).flat(),
      ).toEqual([]);
      for (const [loc, n] of capacity) {
        const check = (names: string[]) =>
          expect([loc, names, verifier.checkLoadout(row(loc, names))]).toEqual([
            loc,
            names,
            [],
          ]);
        for (const [name, cost] of Object.entries({
          [laser]: 1,
          'Machine Gun': 1,
          'SRM 2': 1,
          'SRM 4': 1,
          'SRM 6': 2,
          'LRM 5': 1,
          'LRM 10': 2,
          'LRM 15': 3,
          'Large Laser': 2,
          PPC: 3,
          'AC/5': 4,
        })) {
          for (let count = 1; count <= 4 && count * cost <= n; count++)
            check(Array(count).fill(name));
        }
        if (n < 8) continue;
        for (const names of [
          ['LRM 15', 'LRM 15', 'SRM 6'],
          ['LRM 15', 'LRM 10', 'SRM 4', laser],
          ['AC/5', 'Large Laser', 'SRM 2', laser],
          ['PPC', 'SRM 6', 'LRM 5', laser],
        ]) {
          check(names);
          check([...names].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
    },
    240_000,
  );
}
