/**
 * Ranged weapons on the prepared Catapult, including both moving pods.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IChassisHardpointTable } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { modelBody } from '@/components/gameplay/miniatureAssets/gallery';
import {
  customMountSeats,
  seatHardware,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { prepareCatapultK3 } from '../gallery/catapultK3';
import { hangingBacks } from '../gallery/gunBacks';
import { galleryDir, readGalleryLevel } from '../gallery/inputs';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { createGalleryVerifier } from '../gallery/verify';
import { readBodyRecipes } from '../mounts/bodies';
import { crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  extractBareBody,
  preparedBodyModels,
} from './preparedBody.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const C1 = 'catapult-cplt-c1';
const recipe = readBodyRecipes().find((r) => r.body.id === C1)!;
const { tonnage } = recipe.body;
const table = PREPARED_HARDPOINTS.table(C1)!;
const places = [
  [L.HEAD, 1, S.HEAD],
  [L.CENTER_TORSO, 2, S.CENTER_TORSO],
  [L.LEFT_LEG, 2, S.LEFT_SHIN],
  [L.RIGHT_LEG, 2, S.RIGHT_SHIN],
  [L.LEFT_ARM, 8, S.LEFT_UPPER_ARM],
  [L.RIGHT_ARM, 8, S.RIGHT_UPPER_ARM],
  [L.LEFT_TORSO, 12, S.LEFT_TORSO],
  [L.RIGHT_TORSO, 12, S.RIGHT_TORSO],
] as const;
const weapons = [
  ['Medium Laser', 1],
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
] as const;

function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: location + ':' + i,
    location,
    equipmentId: name,
    name,
    isRearMounted: false,
  }));
}

// These variants had missing, shared or intersecting guns on the C1.
const revised = [
  'c1-jenny-butterbee',
  'c3',
  'c5',
  'c6',
  'h2',
  'k2',
  'k3',
  'k6',
].map((suffix) => 'catapult-cplt-' + suffix);
const stock = new Map<string, readonly IMiniatureMount[]>();
function checkBacks(
  on: IChassisHardpointTable,
  body: readonly IMiniatureSurface[],
  level: (typeof LEVELS)[number],
  ids: readonly string[],
) {
  const loadouts = ids.map((id) => stock.get(id)!);
  expect(
    hangingBacks({ ...on, hardpoints: customMountSeats(on) }, loadouts, {
      body,
      level,
      tonnage,
    }),
  ).toEqual(ids.map(() => []));
}

describeWithModels('Catapult gun positions', () => {
  beforeAll(async () => {
    for (const id of modelBody(C1)!.variantIds) {
      const roster = await readGalleryRoster(id, table.configuration);
      expect(rosterStatus(roster, false).issues).toBe(0);
      stock.set(id, roster.loadout);
    }
    expect(stock.size).toBe(19);
  }, 120000);

  it('assigns each gun to the section supporting it, including both shins and pods', () => {
    for (const id of [C1, 'catapult-cplt-k3', 'catapult-cplt-c3']) {
      for (const seat of customMountSeats(PREPARED_HARDPOINTS.table(id)!)) {
        const expected = places.find(
          ([location]) => location === seat.location,
        );
        expect([id, seat.id, seat.section]).toEqual([
          id,
          seat.id,
          expected?.[2],
        ]);
      }
    }
  });

  it('gives every stock gun a separate point at table size on both meshes', () => {
    const errors = [...stock].flatMap(([variant, loadout]) =>
      weaponSizeFailures({ variant, table, loadout, tonnage }),
    );
    expect(errors).toEqual([]);
  }, 120000);

  it('fits the C3 and K3 stock rosters on their own prints', async () => {
    const k3 = 'catapult-cplt-k3';
    const c3 = 'catapult-cplt-c3';
    const carrier = await prepareCatapultK3(stockModel(k3)!, k3);
    for (const level of LEVELS) {
      // These draft bodies have no installed bare GLB. Take just the four
      // laser lenses and the Arrow IV face off the C3 gallery print. The
      // K3 carrier already detaches the two PPCs and four torso guns.
      const print = readGalleryLevel(stockModel(c3)!, level, galleryDir);
      const mesh = stripMesh(print, G.Upper);
      const edits = new StripEdits(mesh);
      expect(
        edits.remove(
          [17, 18, 19, 20, 21].flatMap((n) => mesh.shells[n].triangles),
        ),
      ).toBe(true);
      for (const [id, body, variants] of [
        [c3, edits.apply(print), [c3, 'catapult-cplt-c5']],
        [k3, carrier.levels[level].body, [k3, 'catapult-cplt-k2-kasigi']],
      ] as const) {
        const on = PREPARED_HARDPOINTS.table(id)!;
        const verifier = createGalleryVerifier(body, on, level, tonnage);
        for (const variant of variants) {
          const loadout = stock.get(variant)!;
          expect(
            weaponSizeFailures({ variant, loadout, table: on, tonnage }),
          ).toEqual([]);
          expect([variant, level, verifier.checkLoadout(loadout)]).toEqual([
            variant,
            level,
            [],
          ]);
        }
        checkBacks(on, body, level, variants);
      }
    }
  }, 120000);

  for (const level of LEVELS) {
    describe(level, () => {
      function setup() {
        const { surfaces: bodySurfaces } = extractBareBody(
          recipe,
          level,
          preparedBodyModels(C1),
        );
        const verifier = createGalleryVerifier(
          bodySurfaces,
          table,
          level,
          tonnage,
        );
        return {
          input: { assetId: C1, level, bodySurfaces, table, tonnage },
          verifier,
        };
      }
      let data: ReturnType<typeof setup>;
      beforeAll(() => {
        data = setup();
      }, 120000);
      it('keeps stock muzzles clear and weapons attached', () => {
        const failures = [...stock].flatMap(([id, loadout]) =>
          data.verifier.checkLoadout(loadout).map((issue) => id + ' ' + issue),
        );
        expect(failures).toEqual([]);
        checkBacks(table, data.input.bodySurfaces, level, revised);
      }, 120000);

      it('keeps every clean stock build identical to the ordinary seats', () => {
        const ordinary = {
          ...table,
          hardpoints: table.hardpoints
            .filter((s) => !s.extraPoint)
            .map((s) => s.moved?.was ?? s),
        };
        const changed = [...stock].flatMap(([id, loadout]) => {
          const before = assembleCustomMount({
            ...data.input,
            table: ordinary,
            loadout,
          });
          const after = assembleCustomMount({ ...data.input, loadout });
          return surfaceDigest(before.surfaces) ===
            surfaceDigest(after.surfaces)
            ? []
            : [id];
        });
        expect(changed.sort()).toEqual([...revised].sort());
      }, 120000);

      it('fits up to four ordinary weapons within the available slots', () => {
        const failures: string[] = [];
        for (const [location, slots] of places) {
          const check = (names: string[]) => {
            const errors = data.verifier.checkLoadout(row(location, names));
            if (errors.length)
              failures.push(
                location + ' ' + names.join(' + ') + ': ' + errors.join(', '),
              );
          };
          for (const [name, cost] of weapons)
            for (let n = 1; n <= 4 && n * cost <= slots; n++)
              check(Array(n).fill(name));
          for (let n = 5; n <= slots; n++) check(Array(n).fill('Medium Laser'));
          if (slots === 12) {
            for (const rack of ['Rocket Launcher 20', 'LRM 20'])
              check([rack, rack, rack]);
          }
          if (slots < 8) continue;
          for (const third of ['LRM 5', 'LRM 10', 'SRM 4', 'SRM 6'])
            check(['LRM 15', 'LRM 15', third]);
          check(['Medium Laser', 'PPC', 'SRM 6']);
          check(['PPC', 'LRM 15', 'Medium Laser']);
          for (let mask = 1; mask < 15; mask++)
            check(
              [0, 1, 2, 3].map((i) =>
                mask & (1 << i) ? 'Medium Laser' : 'SRM 4',
              ),
            );
        }
        expect(failures).toEqual([]);
      }, 120000);

      it('attaches 47 distinct full-size lasers, one for every open slot', () => {
        const loadout = places.flatMap(([location, slots]) =>
          row(location, Array(slots).fill('Medium Laser')),
        );
        const size = gunExtents('laser.s2', level, { tonnage });
        // A bracket on a pod can pass a contact check with the arms on.
        // Each chest mount must also have support with both pods removed.
        const { bodySurfaces } = data.input;
        const withoutPods = segmentBodySurfaces(
          bodySurfaces,
          [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM],
          table.sectionCuts,
        ).surfaces;
        const torso = meshTree(withoutPods.filter((s) => s.group === G.Upper));
        const keep = ({ location }: { location: L }) =>
          location !== L.LEFT_ARM && location !== L.RIGHT_ARM;
        const remaining = createGalleryVerifier(
          withoutPods,
          {
            ...table,
            hardpoints: table.hardpoints.filter(keep),
          },
          level,
          tonnage,
        );
        expect(remaining.checkLoadout(loadout.filter(keep))).toEqual([]);
        const visor = meshTree(
          bodySurfaces.filter(
            (s) => s.material === M.Eye || s.material === M.Glint,
          ),
        );
        const result = assembleCustomMount(
          { ...data.input, loadout },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            const part = meshTree([
              ...hardware.weapons.flat(),
              ...hardware.supports,
            ]);
            expect([seat.id, crosses(part, visor)]).toEqual([seat.id, false]);
            if (seat.location === L.LEFT_ARM || seat.location === L.RIGHT_ARM)
              expect([seat.id, crosses(part, torso)]).toEqual([seat.id, false]);
            if (seat.extraPoint && styles.length) {
              expect(styles).toEqual(['laser.s2']);
              const { lo, hi } = groupBounds(
                transformByFrame(
                  hardware.weapons[0],
                  invertFrame(seat.anchor.rest),
                ),
                seat.group,
              );
              expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
              expect(hi[1] - lo[1]).toBeCloseTo(size.length, 3);
              expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
            }
            return hardware;
          },
        );
        expect(new Set(result.placements.map((p) => p.hardpointId)).size).toBe(
          47,
        );
        expect(data.verifier.checkLoadout(loadout)).toEqual([]);
        expect(
          hangingBacks(
            { ...table, hardpoints: customMountSeats(table) },
            [loadout],
            {
              body: bodySurfaces,
              level,
              tonnage,
            },
          ),
        ).toEqual([[]]);
      }, 120000);
    });
  }
});
