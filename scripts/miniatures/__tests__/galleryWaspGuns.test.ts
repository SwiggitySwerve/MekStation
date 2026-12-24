/**
 * The prepared Wasp as the custom assembler draws it on the released body.
 * @spec docs/miniature-weapon-mounts.md#requirement-extra-connection-points-fill-only-what-the-ordinary-seats-cannot
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  customMountSeats,
  seatHardware,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { hangingBacks } from '../gallery/gunBacks';
import { createGalleryVerifier } from '../gallery/verify';
import { createClearanceCheck } from '../gallery/verifyClearance';
import { readBodyRecipes } from '../mounts/bodies';
import { stockMounts } from '../mounts/checks';
import { LEVELS, type MountLevel } from '../mounts/geometry';
import { weaponSizeFailures } from '../weaponSizeCheck';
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

const bodyId = 'wasp-wsp-1l';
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
const rack = 'LRM 15';

function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    name,
    equipmentId: name,
    instanceId: `${location}-${i}`,
    location,
    isRearMounted: false,
  }));
}

function measure(level: MountLevel) {
  const recipe = readBodyRecipes().find((r) => r.body.id === bodyId)!;
  const models = preparedBodyModels(bodyId);
  const prepared = PREPARED_HARDPOINTS.table(bodyId)!;
  const table = { ...prepared, hardpoints: customMountSeats(prepared) };
  const { tonnage } = recipe.body;
  const { surfaces } = extractBareBody(recipe, level, models);
  return {
    models,
    table,
    tonnage,
    surfaces,
    verifier: createGalleryVerifier(surfaces, table, level, tonnage),
    draw: (loadout: readonly IMiniatureMount[]) =>
      assembleCustomMount({
        assetId: bodyId,
        level,
        table,
        tonnage,
        bodySurfaces: [],
        loadout,
      }),
  };
}

for (const level of LEVELS) {
  describeWithModels('prepared Wasp on ' + level, () => {
    let fit: ReturnType<typeof measure>;
    beforeAll(() => {
      fit = measure(level);
    });

    it('fits all 54 stock guns on separate points at table size', async () => {
      const { models, table, tonnage, surfaces, verifier, draw } = fit;
      expect(models).toHaveLength(21);
      const changed = [];
      const extra = new Set(
        table.hardpoints.filter((s) => s.extraPoint).map((s) => s.id),
      );
      let count = 0;
      for (const {
        mountTrial: { stockId: variant },
      } of models) {
        const loadout = (await stockMounts(variant)).filter((m) =>
          weaponModuleStyle(m),
        );
        const { placements } = draw(loadout);
        expect([variant, verifier.checkLoadout(loadout)]).toEqual([
          variant,
          [],
        ]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
          loadout.length,
        );
        expect(
          weaponSizeFailures({ variant, table, tonnage, loadout }),
        ).toEqual([]);
        if (placements.some((p) => extra.has(p.hardpointId))) {
          changed.push({ variant, loadout });
        }
        count += placements.length;
      }
      expect(count).toBe(54);
      expect(changed.map((r) => r.variant).sort()).toEqual(
        ['1d', '1s', '1w', '3s', '3w', '3x', '4w'].map(
          (id) => 'wasp-wsp-' + id,
        ),
      );
      expect(
        hangingBacks(
          table,
          changed.map((r) => r.loadout),
          { body: surfaces, level, tonnage },
        ).flat(),
      ).toEqual([]);
    });

    it('fills every section and all 47 slots together with full-size Medium Lasers', () => {
      const { verifier, draw, table, tonnage } = fit;
      const full = sections.flatMap(([location, slots]) => {
        const guns = row(location, Array(slots).fill(laser));
        for (let n = 1; n <= slots; n++)
          expect([
            location,
            n,
            verifier.checkLoadout(guns.slice(0, n)),
          ]).toEqual([location, n, []]);
        return guns;
      });
      expect(verifier.checkLoadout(full)).toEqual([]);
      expect(
        new Set(draw(full).placements.map((p) => p.hardpointId)).size,
      ).toBe(47);
      expect(
        weaponSizeFailures({ variant: 'full', table, tonnage, loadout: full }),
      ).toEqual([]);
    });

    it('keeps the visor clear and the torso guns attached without the arms', () => {
      const { table, surfaces, tonnage } = fit;
      const visor = groupBounds(
        surfaces.filter((s) => s.material === MechPartMaterial.Eye),
        MechPartGroup.Upper,
      );
      expect(visor.has).toBe(true);
      const head = table.hardpoints.find((s) => s.location === L.HEAD)!;
      for (const style of ['laser.s2', 'missile.srm.s1.r4'] as const) {
        const gun = seatHardware(head, [style], level, { tonnage }).weapons[0];
        expect(groupBounds(gun, head.group).hi[2]).toBeLessThan(visor.lo[2]);
      }
      const lost = [SectionId.LEFT_SHOULDER, SectionId.RIGHT_SHOULDER].flatMap(
        (s) => sectionSubtree(s, table.configuration),
      );
      const torso = segmentBodySurfaces(surfaces, lost, table.sectionCuts);
      const remaining = {
        ...table,
        hardpoints: table.hardpoints.filter((s) => !lost.includes(s.section)),
      };
      const guns = sections.flatMap(([location, count]) =>
        location === L.LEFT_TORSO || location === L.RIGHT_TORSO
          ? row(location, Array(count).fill(laser))
          : [],
      );
      const verifier = createGalleryVerifier(
        torso.surfaces,
        remaining,
        level,
        tonnage,
      );
      expect(verifier.checkLoadout(guns)).toEqual([]);
    });

    it('removes the limb guns that lose their armor with each cut', () => {
      const { table, surfaces, tonnage } = fit;
      for (const root of [
        SectionId.LEFT_HAND,
        SectionId.LEFT_FOREARM,
        SectionId.LEFT_UPPER_ARM,
        SectionId.RIGHT_UPPER_ARM,
        SectionId.LEFT_SHIN,
        SectionId.RIGHT_SHIN,
        SectionId.LEFT_FOOT,
        SectionId.RIGHT_FOOT,
      ]) {
        const lost = sectionSubtree(root, table.configuration);
        const cut = segmentBodySurfaces(surfaces, lost, table.sectionCuts);
        const { inspect } = createClearanceCheck(cut.surfaces, level, {
          tonnage,
          chassisId: bodyId,
        });
        const unsupported = table.hardpoints.filter(
          (seat) => !inspect({ seat, styles: ['laser.s2'] }).supported,
        );
        const removed = table.hardpoints.filter((seat) =>
          lost.includes(seat.section),
        );
        expect([root, unsupported.map((s) => s.id)]).toEqual([
          root,
          removed.map((s) => s.id),
        ]);
      }
      // The prepared mesh has one cut for the whole right arm. Pin the
      // forearm and upper-arm brackets separately for partial damage.
      const on = (section: SectionId) =>
        table.hardpoints
          .filter((s) => s.section === section)
          .map((s) => s.id)
          .sort();
      expect(on(SectionId.RIGHT_UPPER_ARM)).toEqual([
        'ra-3-elbow',
        'ra-4-outer',
        'ra-6-edge',
      ]);
      expect(on(SectionId.RIGHT_FOREARM)).toEqual([
        'ra-2-outlet',
        'ra-5-under',
        'ra-7-wrist',
        'ra-8-edge',
        'right-elbow',
      ]);
    });

    it('clears center launchers between the side torso racks', () => {
      const left = row(L.LEFT_TORSO, ['SRM 4', 'SRM 4']);
      const right = row(L.RIGHT_TORSO, ['SRM 2', 'SRM 4']);
      const center = row(L.CENTER_TORSO, ['SRM 4', 'SRM 4']);
      expect(fit.verifier.checkLoadout([...left, ...center, ...right])).toEqual(
        [],
      );
    });

    it('clears ordinary guns and mixed launcher banks in either order', () => {
      for (const [location, slots] of sections) {
        const check = (names: string[]) => {
          const issues = fit.verifier.checkLoadout(row(location, names));
          expect([location, names, issues]).toEqual([location, names, []]);
        };
        // Stress the geometry independently of the design's weight and slot cost.
        const names = [laser, 'Machine Gun', 'SRM 2', 'SRM 4', 'LRM 5'];
        if (slots >= 2) names.push('SRM 6', 'LRM 10', 'Large Laser');
        if (slots >= 8) names.push(rack, 'PPC', 'AC/5');
        for (const name of names)
          for (let n = 1; n <= Math.min(4, slots); n++)
            check(Array(n).fill(name));
        if (slots < 8) continue;
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
        for (const mix of [
          [rack, rack, 'LRM 10'],
          [rack, rack, 'SRM 6'],
          [rack, 'LRM 10', rack],
          [rack, rack, laser, 'SRM 4'],
          ['LRM 5', 'SRM 2', 'Large Laser', 'LRM 10'],
          ['PPC', 'AC/5', laser],
        ]) {
          check(mix);
          check([...mix].reverse());
        }
      }
      const banks = sections.flatMap(([location, slots]) =>
        slots >= 8 ? row(location, Array(4).fill(rack)) : [],
      );
      expect(fit.verifier.checkLoadout(banks)).toEqual([]);
      const mixed = sections.flatMap(([location, slots]) =>
        row(
          location,
          Array.from({ length: slots }, (_, i) =>
            slots >= 8 && i < 4 ? 'SRM 4' : laser,
          ),
        ),
      );
      expect(fit.verifier.checkLoadout(mixed)).toEqual([]);
    });
  });
}
