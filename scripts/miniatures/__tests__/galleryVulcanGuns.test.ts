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
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'vulcan-vl-2t';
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
    instanceId: `${location}-${index}`,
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
  'fits all thirteen Vulcan variants and the full battery at medium size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(stock).toHaveLength(13);
    expect(stock.flatMap(({ status }) => status.weapons)).toHaveLength(57);
    expect(tonnage).toBe(40);
    for (const found of [studio, board]) {
      expect(found.record.table.chassisId).toBe('vulcan-illustrated');
      expect(found.stockIssues.flat()).toEqual([]);
      expect(found.stockBacks.flat()).toEqual([]);
      expect(found.record.registrationIssues).toEqual([]);
      expect(found.record.issues).toEqual([]);
      expect(found.record.removals).toHaveLength(4);
    }
    const cases = stock.map(({ id, roster }) => ({
      variant: id,
      loadout: roster.loadout,
    }));
    for (const design of [
      ...cases,
      { variant: 'vulcan-custom', loadout: battery },
    ])
      expect(
        weaponSizeFailures({
          ...design,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
  },
  240_000,
);

for (const level of LEVELS) {
  itWithModels(
    'separates the VL-5T and VT-6C guns and keeps the head gun above the visor on ' +
      level,
    async () => {
      const {
        stock,
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const options = {
        assetId: table.chassisId,
        level,
        table,
        tonnage,
        bodySurfaces: [],
      };

      for (const [id, location, count] of [
        ['vulcan-vl-5t', L.RIGHT_TORSO, 3],
        ['vulcan-vt-6c', L.LEFT_ARM, 4],
      ] as const) {
        const loadout = stock.find((s) => s.id === id)!.roster.loadout;
        const guns = assembleCustomMount({
          ...options,
          loadout,
        }).placements.filter(
          (p) =>
            table.hardpoints.find((seat) => seat.id === p.hardpointId)
              ?.location === location,
        );
        expect(new Set(guns.map((p) => p.hardpointId)).size).toBe(count);
      }
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      expect(visor.has).toBe(true);
      for (const name of ['Small Laser', laser, 'SRM 4']) {
        const head = assembleCustomMount({
          ...options,
          loadout: row(L.HEAD, [name]),
        });
        expect(head.placements).toHaveLength(1);
        expect(groupBounds(head.surfaces, G.Upper).lo[2]).toBeGreaterThan(
          visor.hi[2],
        );
      }
    },
    240_000,
  );

  itWithModels(
    'supports all 47 forward points and keeps the chest guns after losing the arms and head on ' +
      level,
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
      expect(
        hangingBacks(table, [battery], { body: surfaces, level, tonnage }),
      ).toEqual([[]]);

      // A gun must still touch after its child sections leave, then lose
      // contact when its own section leaves. A neighboring limb cannot prop it up.
      const armor = new Map<
        S,
        {
          before: ReturnType<typeof meshTree>;
          after: ReturnType<typeof meshTree>;
        }
      >();
      const without = (sections: readonly S[]) =>
        meshTree(
          segmentBodySurfaces(surfaces, sections, table.sectionCuts).surfaces,
        );
      const { placements } = assembleCustomMount(
        {
          assetId: table.chassisId,
          level,
          table,
          tonnage,
          loadout: battery,
          bodySurfaces: [],
        },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          if (!styles.length) return hardware;
          expect(styles).toEqual(['laser.s2']);
          expect(seat.anchor.rest.forward[1]).toBeGreaterThanOrEqual(
            Math.cos(Math.PI / 36),
          );
          if (
            [L.LEFT_ARM, L.RIGHT_ARM, L.LEFT_LEG, L.RIGHT_LEG].includes(
              seat.location,
            )
          ) {
            const section = seat.section;
            if (!armor.has(section)) {
              const branch = sectionSubtree(section, table.configuration);
              armor.set(section, {
                before: without(branch.filter((s) => s !== section)),
                after: without(branch),
              });
            }
            const { before, after } = armor.get(section)!;
            const part = meshTree([
              ...hardware.weapons[0],
              ...hardware.supports,
            ]);
            expect([
              seat.id,
              crosses(part, before),
              crosses(part, after),
            ]).toEqual([seat.id, true, false]);
          }
          return hardware;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      const omitted = [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM, S.HEAD].flatMap(
        (id) => sectionSubtree(id, table.configuration),
      );
      const damaged = segmentBodySurfaces(surfaces, omitted, table.sectionCuts);
      const chest = battery.filter(
        (m) => m.location === L.LEFT_TORSO || m.location === L.RIGHT_TORSO,
      );
      // Each side is cut on a vertical plane. With the head and arms
      // removed, contact beyond that plane must be on the side itself.
      const trunk = meshTree(
        damaged.surfaces.filter((s) => s.group === G.Upper),
      );
      const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
      for (const name of [laser, 'Machine Gun', 'Small Laser']) {
        for (const count of [5, 12]) {
          const loadout = sides.flatMap((side) =>
            row(side, Array(count).fill(name)),
          );
          const unsupported: string[] = [];
          const fit = assembleCustomMount(
            {
              assetId: table.chassisId,
              level,
              table,
              tonnage,
              loadout,
              bodySurfaces: [],
            },
            (seat, styles, at, sizing) => {
              const hardware = seatHardware(seat, styles, at, sizing);
              if (!styles.length) return hardware;
              expect(seat.section).toBe(
                seat.location === L.LEFT_TORSO ? S.LEFT_TORSO : S.RIGHT_TORSO,
              );
              const { point, normal } = table.sectionCuts!.find(
                (cut) => cut.section === seat.section,
              )!.plane;
              const part = meshTree([
                ...hardware.weapons[0],
                ...hardware.supports,
              ]);
              if (
                !contactPoints(part, trunk).some(
                  (p) => (p.x - point[0]) * normal[0] > 0.1,
                )
              )
                unsupported.push(seat.id);
              return hardware;
            },
          );
          expect(fit.placements).toHaveLength(sides.length * count);
          expect(unsupported).toEqual([]);
          expect(
            hangingBacks(table, [loadout], { body: surfaces, level, tonnage }),
          ).toEqual([[]]);
        }
      }
      const remaining = createGalleryVerifier(
        damaged.surfaces,
        table,
        level,
        tonnage,
      );
      expect(remaining.checkLoadout(chest)).toEqual([]);
      for (const name of ['SRM 4', 'LRM 15']) {
        const racks = sides.flatMap((location) =>
          row(location, Array(name === 'LRM 15' ? 3 : 4).fill(name)),
        );
        expect(remaining.checkLoadout(racks)).toEqual([]);
      }
    },
    240_000,
  );

  itWithModels(
    'clears repeated guns and mixed racks in each section on ' + level,
    async () => {
      const {
        tonnage,
        [level]: {
          record: { table },
          surfaces,
        },
      } = await measured();
      const verifier = createGalleryVerifier(surfaces, table, level, tonnage);
      // Fire all banks together to catch overlaps between adjacent sections.
      const racks = capacity.flatMap(([location, slots]) =>
        row(location, Array(Math.min(4, slots)).fill('SRM 4')),
      );
      expect(verifier.checkLoadout(racks)).toEqual([]);
      // The boxes can clear one another while their rear corners miss the armor.
      const banks = [
        ...[L.LEFT_ARM, L.RIGHT_ARM].flatMap((location) =>
          row(location, Array(4).fill('SRM 4')),
        ),
        ...[L.LEFT_TORSO, L.RIGHT_TORSO].flatMap((location) =>
          row(location, Array(3).fill('LRM 15')),
        ),
      ];
      expect(verifier.checkLoadout(banks)).toEqual([]);
      expect(
        hangingBacks(table, [banks, racks], { body: surfaces, level, tonnage }),
      ).toEqual([[], []]);
      for (const [location, slots] of capacity) {
        const check = (names: string[]) => {
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        };
        // Stress the hardware independently of the weight budget.
        for (const [name, cost] of [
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
        ] as const) {
          for (let n = 1; n <= Math.min(4, Math.floor(slots / cost)); n++)
            check(Array(n).fill(name));
        }
        if (slots < 8) continue;
        for (const third of ['SRM 2', 'SRM 4', 'SRM 6', 'LRM 5', 'LRM 10']) {
          for (let i = 0; i < 3; i++) {
            const names = ['LRM 15', 'LRM 15'];
            names.splice(i, 0, third);
            check(names);
          }
        }
        for (const names of [
          ['LRM 15', 'SRM 4', 'LRM 10', 'LRM 5'],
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
