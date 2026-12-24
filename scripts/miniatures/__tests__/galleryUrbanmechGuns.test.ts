/**
 * UrbanMech gun positions on the gallery's plated twin-lens arm and barrel body.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  artistReach,
  gunExtents,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { pairedArmOptics } from '../gallery/pairedArmOptics';
import { prepareBody } from '../gallery/prepare';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { urbanmechLensPlate } from '../gallery/urbanmechUpperLens';
import { createGalleryVerifier } from '../gallery/verify';
import { crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'urbanmech-um-r60';
const load = galleryPrintFixture(reference);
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
const extraGuns: Readonly<Record<string, readonly string[]>> = {
  'urbanmech-um-r27': ['la-side', 'ra-side', 'ra-top'],
  'urbanmech-um-r60b': ['la-side'],
  'urbanmech-um-r60g': ['lt-crown', 'rt-crown'],
  'urbanmech-um-r60r': ['la-side', 'la-top', 'ra-side', 'ra-top'],
  'urbanmech-um-r68': ['ra-top'],
};
const laser = 'Medium Laser';
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: location + '-' + i,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}

async function measure() {
  const { job, recipes, directory } = exactGalleryPrint(reference);
  const print = await load();
  const { record } = await prepareBody(job, recipes, directory, false);
  const plated = urbanmechLensPlate(print.asset.id, pairedArmOptics(print), {
    tonnage: record.tonnage,
    loadouts: print.stock.map(({ roster }) => roster.loadout),
  })!;
  expect(record.modelId).toBe('urbanmech-metro-1');
  return { record, plated, stock: print.stock };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

for (const level of LEVELS) {
  async function fixture() {
    const { record, plated, stock } = await measured();
    const surfaces = plated[level].strip.surfaces;
    const { table, surfaceHash, customLoadout } = record.levels[level];
    expect(surfaceDigest(surfaces)).toBe(surfaceHash);
    const options = {
      assetId: record.modelId,
      level,
      table,
      tonnage: record.tonnage,
      bodySurfaces: [],
    };
    return {
      surfaces,
      stock,
      record,
      options,
      customLoadout,
      verifier: createGalleryVerifier(surfaces, table, level, record.tonnage),
    };
  }

  itWithModels(
    'shows every stock UrbanMech gun with a supported back on ' + level,
    async () => {
      const { stock, record, options, verifier, customLoadout } =
        await fixture();
      expect(stock).toHaveLength(16);
      expect(
        record.variants.filter((v) => !v.clear).map((v) => v.stockId),
      ).toEqual([]);
      expect(record.variants.flatMap((v) => v.hanging[level])).toEqual([]);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(customLoadout)).toEqual([]);
      const extra = new Set(
        options.table.hardpoints.filter((s) => s.extraPoint).map((s) => s.id),
      );
      let drawn = 0;
      for (const {
        id,
        roster: { loadout },
      } of stock) {
        const { placements, leftOff } = assembleCustomMount({
          ...options,
          loadout,
        });
        expect([id, leftOff, verifier.checkLoadout(loadout)]).toEqual([
          id,
          [],
          [],
        ]);
        const ids = placements.map((p) => p.hardpointId);
        expect(new Set(ids).size).toBe(placements.length);
        expect([id, ids.filter((s) => extra.has(s)).sort()]).toEqual([
          id,
          extraGuns[id] ?? [],
        ]);
        drawn += placements.length;
      }
      expect(drawn).toBe(49);
    },
    240000,
  );

  itWithModels(
    'keeps the inner edges of the R60G launcher faces clear of the dome on ' +
      level,
    async () => {
      const { stock, options, surfaces } = await fixture();
      const { loadout } = stock.find(
        (r) => r.id === 'urbanmech-um-r60g',
      )!.roster;
      const body = stripMesh(surfaces, G.Upper);
      const racks: string[] = [];
      assembleCustomMount(
        { ...options, loadout },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          if (styles[0] === 'missile.srm.s1.r4') {
            racks.push(seat.id);
            // The usual center rays miss a dome across the lower inboard corner.
            const { lo, hi } = groupBounds(hardware.weapons[0], G.Upper);
            const x = seat.location === L.LEFT_TORSO ? hi[0] : lo[0];
            for (let z = lo[2]; z < hi[2]; z += 0.2)
              expect(frontFace(body, undefined, x, z, 1).depth).toBeLessThan(
                hi[1],
              );
          }
          return hardware;
        },
      );
      expect(racks.sort()).toEqual(['lt-crown', 'rt-crown']);
    },
    240000,
  );

  itWithModels(
    'fits 47 separate lasers and keeps torso mounts supported without arms on ' +
      level,
    async () => {
      const { surfaces, options, verifier } = await fixture();
      const { table, tonnage } = options;
      const loadout = sections.flatMap(([location, count]) =>
        row(location, Array(count).fill(laser)),
      );
      const torso = meshTree(
        segmentBodySurfaces(
          surfaces,
          [S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM],
          table.sectionCuts,
        ).surfaces,
      );
      const visor = meshTree(surfaces.filter((s) => s.material === M.Eye));
      const { placements } = assembleCustomMount(
        { ...options, loadout },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          const gun = hardware.weapons[0];
          const part = meshTree([...gun, ...hardware.supports]);
          if (seat.location === L.LEFT_TORSO || seat.location === L.RIGHT_TORSO)
            expect([seat.id, crosses(part, torso)]).toEqual([seat.id, true]);
          if (seat.location === L.HEAD)
            expect(part.box.min.z).toBeGreaterThan(visor.box.max.z);
          const frame = { ...seat.anchor.rest, scale: 1 };
          const { lo, hi } = groupBounds(
            transformByFrame(gun, invertFrame(frame)),
            seat.group,
          );
          const size = gunExtents('laser.s2', level, { tonnage });
          expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
          expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
          const reach = sizing.twinReach ?? artistReach(seat, 'laser.s2');
          expect(hi[1] - lo[1]).toBeCloseTo(reach ?? size.length, 3);
          return hardware;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      expect(verifier.checkLoadout(loadout)).toEqual([]);
    },
    240000,
  );

  itWithModels(
    'clears launcher banks and mixed batteries on ' + level,
    async () => {
      const { verifier, options, surfaces } = await fixture();
      const full: IMiniatureMount[] = [];
      const banks: IMiniatureMount[][] = [];
      for (const [location, count] of sections) {
        const check = (names: string[]) =>
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        const guns = [
          laser,
          'Machine Gun',
          'SRM 2',
          'SRM 4',
          'SRM 6',
          'LRM 5',
          'LRM 10',
          'LRM 15',
          'Large Laser',
          'PPC',
          'AC/5',
        ];
        for (const gun of guns) {
          if (count < 8 && gun === 'LRM 15') continue;
          const bank = Array(Math.min(4, count)).fill(gun);
          for (let n = 1; n <= bank.length; n++) check(bank.slice(0, n));
          banks.push(row(location, bank));
        }
        if (count < 8) continue;
        full.push(
          ...row(
            location,
            Array.from({ length: count }, (_, i) => (i < 4 ? 'SRM 4' : laser)),
          ),
        );
        for (const names of [
          ['LRM 15', 'LRM 15', 'LRM 10'],
          ['SRM 6', 'LRM 5', 'LRM 10', 'SRM 4'],
          ['PPC', laser, 'AC/5', 'Large Laser'],
          ['LRM 15', laser, 'SRM 4', 'LRM 10'],
        ]) {
          check(names);
          check([...names].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
      expect(verifier.checkLoadout(full)).toEqual([]);
      expect(
        hangingBacks(options.table, banks, {
          body: surfaces,
          level,
          tonnage: options.tonnage,
        }).flat(),
      ).toEqual([]);
    },
    240000,
  );
}
