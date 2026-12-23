/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { crosses, meshTree } from '../mounts/checks';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'keeps the Yeoman arm guns parallel to the four torso banks and gives each 10-OR launcher its own full-size side support',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['yeoman-ymn-6y']);
    const { record } = await prepareBody(job, recipes, directory, false);
    // The mech's tonnage sets every gun's size.
    const sizing = { tonnage: job.body.tonnage };
    expect(record.modelId).toBe('yeoman-ymn-6y');
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 4,
      requested: 4,
      registration: true,
      sections: true,
      custom: true,
      geometry: true,
    });
    expect(record.variants.map((v) => v.clear)).toEqual([true, true]);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    const loadout = rosters.get('yeoman-ymn-10-or')!.loadout;
    for (const level of LEVELS) {
      const { table, customLoadout, stockPlacements } = record.levels[level];
      const bodySurfaces = pick[level].strip.surfaces;
      const hull = meshTree(bodySurfaces);
      const base = {
        ...sizing,
        table,
        bodySurfaces,
        assetId: record.modelId,
        level,
      };
      expect(stockPlacements.map((p) => p.hardpointId)).toEqual([
        'lt-front',
        'lt-front-2',
        'rt-front',
        'rt-front-2',
      ]);
      const mixed = assembleCustomMount({ ...base, loadout: customLoadout });
      const alt = assembleCustomMount({ ...base, loadout });
      expect(new Set(alt.placements.map((p) => p.hardpointId)).size).toBe(6);
      for (const [location, section, torso] of [
        [L.LEFT_ARM, S.LEFT_UPPER_ARM, L.LEFT_TORSO],
        [L.RIGHT_ARM, S.RIGHT_UPPER_ARM, L.RIGHT_TORSO],
      ] as const) {
        const arms = table.hardpoints.filter((s) => s.location === location);
        const banks = table.hardpoints.filter(
          (s) => s.location === torso && s.podFace,
        );
        expect(arms).toHaveLength(3);
        expect(banks).toHaveLength(2);
        expect(arms.every((s) => s.section === section)).toBe(true);
        const secondary = banks.find(
          (s) => s.podFace!.profile!.wells!.length === 10,
        )!;
        const bank = secondary.podFace!.width * secondary.anchor.rest.scale;
        const omittedSections = sectionSubtree(section, C.BIPED);
        const retained = meshTree(
          segmentBodySurfaces(bodySurfaces, omittedSections, table.sectionCuts!)
            .surfaces,
        );
        const damaged = assembleCustomMount({
          ...base,
          loadout,
          omittedSections,
        });
        expect(damaged.placements).toEqual(
          alt.placements.filter((p) => p.section !== section),
        );
        const custom = mixed.placements.find((p) => p.section === section)!;
        expect(custom.hardpointId).toBe(arms[0].id);
        for (const seat of arms) {
          expect(seat.anchor.rest.forward[0]).toBeCloseTo(0, 6);
          expect(seat.anchor.rest.forward[1]).toBeCloseTo(1, 6);
          expect(seat.anchor.rest.forward[2]).toBeCloseTo(0, 6);
          const request = alt.placements.find(
            (p) => p.hardpointId === seat.id,
          )!;
          const mounted = seatHardware(seat, [request.style], level, sizing);
          const rail = meshTree(mounted.supports),
            rack = meshTree(mounted.weapons[0]);
          expect(crosses(rail, hull)).toBe(true);
          expect(crosses(rail, retained)).toBe(false);
          expect(crosses(rack, rail)).toBe(true);
          expect(crosses(rack, hull)).toBe(false);
          const width = rack.box.max.x - rack.box.min.x;
          expect(width).toBeGreaterThan(bank * 0.75);
          expect(width).toBeCloseTo(
            gunExtents(request.style, level, sizing).width,
            4,
          );
          if (request.hardpointId === custom.hardpointId) {
            const gun = seatHardware(seat, [custom.style], level, sizing);
            const mesh = meshTree(gun.weapons[0]);
            expect(crosses(mesh, meshTree(gun.supports))).toBe(true);
            expect(crosses(mesh, hull)).toBe(false);
          }
        }
      }
    }
  },
  120000,
);
