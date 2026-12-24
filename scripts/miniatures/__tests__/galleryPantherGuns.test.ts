/**
 * Stock and custom weapons on the prepared Panther.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import manifest from '../../../public/miniatures/manifest.json';
import { hangingBacks } from '../gallery/gunBacks';
import { readGalleryRoster } from '../gallery/rosters';
import { createGalleryVerifier } from '../gallery/verify';
import { readBodyRecipes } from '../mounts/bodies';
import { crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  checkOrdinaryGuns,
  laser,
  rack,
  row,
  sections,
  trianglesOnlyIn,
} from './galleryGuns.test-support';
import {
  extractBareBody,
  preparedBodyModels,
} from './preparedBody.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(240_000);

const assetId = 'panther-alley-cat-1';
const recipe = readBodyRecipes().find((r) => r.body.id === assetId)!;
const { tonnage, referenceId } = recipe.body;
const table = PREPARED_HARDPOINTS.table(assetId)!;
const ordinary = {
  ...table,
  hardpoints: table.hardpoints.filter((s) => !s.extraPoint),
};
const additions: Readonly<Record<string, string>> = {
  'panther-pnt-10k2': 'ct-upper=missile.srm.s1.r4',
  'panther-pnt-12a': 'ct-upper=pulse.s2',
  'panther-pnt-14s': 'lt-01-lower=rocket.s2.r15',
  'panther-pnt-16k': 'ct-upper=streak.srm.s1.r4',
};
for (const level of LEVELS)
  describeWithModels('Prepared Panther on ' + level, () => {
    const options = { assetId, table, level, tonnage, bodySurfaces: [] };
    let body: ReturnType<typeof extractBareBody>['surfaces'];
    let verifier: ReturnType<typeof createGalleryVerifier>;
    beforeAll(() => {
      const bare = extractBareBody(recipe, level, preparedBodyModels(assetId));
      expect(bare.glbSha256).toBe(recipe.body.prepared[level]);
      body = bare.surfaces;
      verifier = createGalleryVerifier(body, table, level, tonnage);
    });

    it('keeps the ordinary stock guns and adds the four missing ones', async () => {
      const { variantIds } = manifest.bodies.find(
        (b) => b.referenceId === referenceId,
      )!;
      expect(variantIds).toHaveLength(19);
      const loadouts: IMiniatureMount[][] = [];
      let total = 0;
      for (const id of variantIds) {
        const { loadout } = await readGalleryRoster(id, table.configuration);
        const initial = assembleCustomMount({
          ...options,
          table: ordinary,
          loadout,
        });
        const fitted = assembleCustomMount({ ...options, loadout });
        expect([id, verifier.checkLoadout(loadout)]).toEqual([id, []]);
        total += fitted.placements.length;
        expect(fitted.leftOff).toEqual([]);
        if (level === MountLevel.Studio)
          expect(
            weaponSizeFailures({ variant: id, table, tonnage, loadout }),
          ).toEqual([]);
        expect(fitted.placements).toEqual(
          expect.arrayContaining(initial.placements),
        );
        const extra = fitted.placements.filter((p) =>
          initial.leftOff.includes(p.instanceId),
        );
        expect([id, extra.map((p) => p.hardpointId + '=' + p.style)]).toEqual([
          id,
          additions[id] ? [additions[id]] : [],
        ]);
        if (!additions[id])
          expect(surfaceDigest(fitted.surfaces)).toBe(
            surfaceDigest(initial.surfaces),
          );
        // The original PPC cradle grips the side of the gun, not its back.
        loadouts.push(loadout.filter((m) => m.location !== L.RIGHT_ARM));
      }
      expect(total).toBe(40);
      expect(
        hangingBacks(table, loadouts, { body, level, tonnage }).flat(),
      ).toEqual([]);
    });

    it('supports 47 distinct full-size lasers, with the chin gun below the visor', () => {
      const full = sections.flatMap(([loc, n]) =>
        row(loc, Array(n).fill(laser)),
      );
      const visor = meshTree(
        body.filter((s) => s.material === MechPartMaterial.Eye),
      );
      const omitted = [
        SectionId.LEFT_UPPER_ARM,
        SectionId.RIGHT_UPPER_ARM,
      ].flatMap((s) => sectionSubtree(s, table.configuration));
      const stripped = segmentBodySurfaces(
        body,
        omitted,
        table.sectionCuts,
      ).surfaces;
      const torso = meshTree(stripped);
      // The armor of one arm section alone: what its own cut takes away, less
      // what the cuts further down the arm take.
      const without = (section: SectionId) =>
        segmentBodySurfaces(
          body,
          sectionSubtree(section, table.configuration),
          table.sectionCuts,
        ).surfaces;
      const arms = new Map(
        [
          [SectionId.LEFT_UPPER_ARM, SectionId.LEFT_FOREARM],
          [SectionId.RIGHT_UPPER_ARM, SectionId.RIGHT_FOREARM],
        ].flatMap(([upper, forearm]) => {
          const upperOnly = without(forearm);
          return [
            [forearm, meshTree(trianglesOnlyIn(body, upperOnly))],
            [upper, meshTree(trianglesOnlyIn(upperOnly, without(upper)))],
          ] as const;
        }),
      );
      const size = gunExtents('laser.s2', level, { tonnage });
      const { placements } = assembleCustomMount(
        { ...options, loadout: full },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          const gun = hardware.weapons[0];
          expect(styles).toEqual(['laser.s2']);
          const frame = { ...seat.anchor.rest, scale: 1 };
          const { lo, hi } = groupBounds(
            transformByFrame(gun, invertFrame(frame)),
            seat.group,
          );
          expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
          expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
          if (seat.extraPoint)
            expect(hi[1] - lo[1]).toBeCloseTo(size.length, 3);
          if (seat.location === L.HEAD)
            expect(meshTree(gun).box.max.z).toBeLessThan(visor.box.min.z);
          if (
            seat.location === L.LEFT_TORSO ||
            seat.location === L.RIGHT_TORSO
          ) {
            const part = meshTree([...gun, ...hardware.supports]);
            expect([seat.id, crosses(part, torso)]).toEqual([seat.id, true]);
          }
          if (seat.location === L.LEFT_ARM || seat.location === L.RIGHT_ARM) {
            const part = meshTree([...gun, ...hardware.supports]);
            const held = crosses(part, arms.get(seat.section)!);
            expect([seat.id, held]).toEqual([seat.id, true]);
          }
          return hardware;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
      const sides = full.filter(
        (g) => g.location === L.LEFT_TORSO || g.location === L.RIGHT_TORSO,
      );
      expect(
        createGalleryVerifier(stripped, table, level, tonnage).checkLoadout(
          sides,
        ),
      ).toEqual([]);
      // Check the backs of the new guns as well as their support contact.
      const banks = [
        full,
        ...[rack, 'LRM 15'].map((name) =>
          sections.flatMap(([loc, count]) => {
            if (count < 8) return [];
            if (count === 8 && name === 'LRM 15')
              return row(loc, [name, name, 'LRM 10']);
            return row(loc, Array(4).fill(name));
          }),
        ),
      ];
      for (const bank of banks) expect(verifier.checkLoadout(bank)).toEqual([]);
      const extra = new Set(
        table.hardpoints.filter((s) => s.extraPoint).map((s) => s.id),
      );
      const gaps = hangingBacks(table, banks, { body, level, tonnage }).flat();
      expect(gaps.filter((g) => extra.has(g.seat))).toEqual([]);
    });

    it('clears ordinary guns and mixed launcher banks on either side', () => {
      checkOrdinaryGuns(verifier);
    });
  });
