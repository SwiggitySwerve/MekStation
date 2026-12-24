/** The 35-ton Firestarter family, including both Mirage designs.
 * @spec docs/miniature-weapon-mounts.md */
import { Box3, Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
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
import { contactPoints, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(240_000);

const reference = 'firestarter-fs9-h';
const load = galleryPrintFixture(reference);
const laser = 'Medium Laser';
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
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: location + '-' + i,
    name,
    equipmentId: name,
    location,
    isRearMounted: false,
  }));
}
const battery = sections.flatMap(([location, n]) =>
  row(location, Array(n).fill(laser)),
);

async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const { geometry, asset, stockId, stock, studio, board } = await load();
  const input = {
    body,
    geometry,
    asset,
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
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

itWithModels(
  'draws all 119 stock guns and the custom battery at light class size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(35);
    expect(stock).toHaveLength(17);
    expect(stock.flatMap(({ status }) => status.weapons)).toHaveLength(119);
    for (const level of [studio, board]) {
      expect(level.record.removals).toEqual([]);
      expect(level.stockIssues.flat()).toEqual([]);
      expect(level.stockBacks.flat()).toEqual([]);
      expect(level.record.registrationIssues).toEqual([]);
    }
    for (const design of [
      ...stock.map(({ id, roster }) => ({
        variant: id,
        loadout: roster.loadout,
      })),
      { variant: 'firestarter-battery', loadout: battery },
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
);

for (const level of LEVELS) {
  itWithModels(
    'keeps the visor clear and every bracket on its own armor on ' + level,
    async () => {
      const {
        stock,
        tonnage,
        [level]: {
          surfaces,
          record: { table, customLoadout },
        },
      } = await measured();
      const options = {
        assetId: table.chassisId,
        tonnage,
        level,
        table,
        bodySurfaces: [],
      };
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(customLoadout)).toEqual([]);
      expect(verifier.checkLoadout(battery)).toEqual([]);
      const glass = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(glass.has).toBe(true);
      // The upper arms and thighs leave shell by shell. A point on the correct
      // side of a cut plane alone need not be held by the part that comes away.
      const without = (...ids: S[]) =>
        segmentBodySurfaces(
          surfaces,
          ids.flatMap((id) => sectionSubtree(id, table.configuration)),
          table.sectionCuts,
        ).surfaces;
      const hull = without(S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD);
      const torso = meshTree(hull);
      const body = meshTree(surfaces);
      const limbs = new Map<
        S,
        [ReturnType<typeof meshTree>, ReturnType<typeof meshTree>]
      >();
      for (const [section, child] of [
        [S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
        [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
        [S.LEFT_FOREARM, S.LEFT_HAND],
        [S.RIGHT_FOREARM, S.RIGHT_HAND],
        [S.LEFT_SHIN, S.LEFT_FOOT],
        [S.RIGHT_SHIN, S.RIGHT_FOOT],
      ] as const)
        limbs.set(section, [
          meshTree(without(child)),
          meshTree(without(section)),
        ]);

      function check(loadout: readonly IMiniatureMount[]) {
        return assembleCustomMount(
          { ...options, loadout },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            if (!styles.length) return hardware;
            const gun = hardware.weapons[0];
            const {
              section,
              id,
              anchor: { rest },
            } = seat;
            expect(rest.forward).toEqual([0, id.endsWith('-rear') ? -1 : 1, 0]);
            if (section === S.HEAD)
              expect(groupBounds(gun, G.Upper).hi[2]).toBeLessThan(glass.lo[2]);
            if (section === S.CENTER_TORSO) expect(rest.origin[0]).toBe(0);
            const bracket = seat.saddle || seat.extraPoint?.side;
            const part = meshTree(bracket ? hardware.supports : gun);
            const limb = limbs.get(section);
            const kept = limb ? contactPoints(part, limb[1]) : [];
            const own = contactPoints(
              part,
              limb?.[0] ?? (section === S.HEAD ? body : torso),
            ).filter((p) => !kept.some((q) => p.distanceTo(q) < 0.001));
            expect([id, own.length > 0]).toEqual([id, true]);
            if (bracket) {
              const span = new Box3().setFromPoints(own).getSize(new Vector3());
              // Contact must extend across two axes, not just along a rim.
              const dimensions = span.toArray().sort((a, b) => b - a);
              expect([id, dimensions[1] > 0.35]).toEqual([id, true]);
            }
            return hardware;
          },
        );
      }
      for (const { roster, status } of stock) {
        const { placements, leftOff } = check(roster.loadout);
        expect(leftOff).toEqual([]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          status.weapons.length,
        );
      }
      expect(
        new Set(check(battery).placements.map((p) => p.hardpointId)).size,
      ).toBe(47);
      expect(
        hangingBacks(table, [battery], { body: surfaces, tonnage, level }),
      ).toEqual([[]]);
      const flanks = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
      expect(
        createGalleryVerifier(hull, table, level, tonnage).checkLoadout(flanks),
      ).toEqual([]);
      for (const name of ['SRM 4', 'LRM 15']) {
        const bank = sections.flatMap(([loc, n]) =>
          n < 8
            ? []
            : row(
                loc,
                name === 'SRM 4'
                  ? Array(4).fill(name)
                  : [name, name, n === 8 ? 'LRM 10' : name],
              ),
        );
        expect(verifier.checkLoadout(bank)).toEqual([]);
        expect(
          hangingBacks(table, [bank], { body: surfaces, tonnage, level }),
        ).toEqual([[]]);
        check(bank);
      }
    },
  );

  itWithModels(
    'fits repeated guns and mixed launchers in either order on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          surfaces,
          record: { table },
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      for (const [location, n] of sections) {
        function check(names: string[]) {
          const issues = verifier.checkLoadout(row(location, names));
          expect([location, names, issues]).toEqual([location, names, []]);
        }
        for (const [name, slots] of [
          [laser, 1],
          ['Machine Gun', 1],
          ['Flamer', 1],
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
          for (let count = 1; count <= 4 && count * slots <= n; count++)
            check(Array(count).fill(name));
        if (n < 8) continue;
        for (const names of [
          ['LRM 15', 'LRM 15', 'LRM 10'],
          ['LRM 15', 'LRM 10', 'SRM 4', laser],
          ['AC/5', 'Large Laser', 'SRM 2', laser],
          ['PPC', 'SRM 6', 'LRM 5', laser],
          ['Flamer', 'Flamer', laser, 'SRM 4'],
        ]) {
          check(names);
          check([...names].reverse());
        }
      }
    },
  );
}
