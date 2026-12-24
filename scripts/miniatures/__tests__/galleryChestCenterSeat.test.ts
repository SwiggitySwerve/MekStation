/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { crosses, meshTree } from '../mounts/checks';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'backs both Warhammer center lasers below the cockpit through head and side torso loss',
  async () => {
    const ids = ['warhammer-whm-6r', 'warhammer-whm-7a', 'warhammer-whm-9s'];
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([], ids);
    const rosters = new Map<
      string,
      Awaited<ReturnType<typeof readGalleryRoster>>
    >();
    for (const id of ids) rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record).toMatchObject({
      approved: false,
      modelId: 'warhammer-primitive',
      checks: {
        paired: 3,
        requested: 9,
        removals: false,
        registration: true,
        sections: true,
        custom: true,
      },
    });
    await expectListedGaps(record);
    const sizing = { tonnage: job.body.tonnage };
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    for (const level of LEVELS) {
      const { table, surfaceHash } = record.levels[level];
      const body = print[level].strip.surfaces;
      expect(surfaceDigest(body)).toBe(surfaceHash);
      const seat = table.hardpoints.find((s) => s.id === 'ct-front')!;
      const [x, y, z] = seatContact(seat);
      const cuts = table.sectionCuts!;
      const head = cuts.find((c) => c.section === S.HEAD)!.bounds!;
      expect(x).toBeCloseTo((head.lo[0] + head.hi[0]) / 2, 5);
      expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
      expect(seat.anchor.rest.up).toEqual([0, 0, 1]);
      expect(seat.anchor.rest.scale).toBeCloseTo(1.1016, 4);
      expect(seat.barrelFit).toBeUndefined();
      const plate = frontFace(
        stripMesh(body, G.Upper),
        undefined,
        x,
        z,
        1,
      ).depth;
      // The first gun sits deeper so a rack also meets the slope.
      expect(y).toBeLessThan(plate);
      for (const id of ids.slice(1)) {
        const input = {
          ...sizing,
          table,
          level,
          bodySurfaces: body,
          assetId: record.modelId,
          loadout: rosters.get(id)!.loadout,
        };
        const trees: ReturnType<typeof meshTree>[] = [];
        const { placements } = assembleCustomMount(
          input,
          (point, styles, at, drawnSizing) => {
            const hardware = seatHardware(point, styles, at, drawnSizing);
            if (point.section !== S.CENTER_TORSO || !styles.length)
              return hardware;
            const { weapons, supports } = hardware;
            const [style] = styles;
            expect(supports).toEqual([]);
            expect(weapons).toHaveLength(1);
            const [gun] = weapons;
            const { lo, hi } = groupBounds(gun, G.Upper);
            expect(hi[2] - lo[2]).toBeCloseTo(
              gunExtents(style, level, sizing).height,
              4,
            );
            expect((lo[2] + hi[2]) / 2).toBeLessThan(head.lo[2]);
            expect(lo[0]).toBeGreaterThan(head.lo[0]);
            expect(hi[0]).toBeLessThan(head.hi[0]);
            const tree = meshTree(gun);
            expect(crosses(tree, meshTree(body))).toBe(true);
            trees.push(tree);
            return hardware;
          },
        );
        const guns = placements.filter((p) => p.section === S.CENTER_TORSO);
        expect(guns.map((p) => p.hardpointId)).toEqual([
          'ct-front',
          'ct-lower',
        ]);
        expect(trees).toHaveLength(2);
        for (const side of [S.LEFT_TORSO, S.RIGHT_TORSO, S.HEAD]) {
          const omittedSections = sectionSubtree(side, C.BIPED);
          const damaged = assembleCustomMount({ ...input, omittedSections });
          expect(damaged.placements).toEqual(
            placements.filter((p) => !omittedSections.includes(p.section)),
          );
          const loss = segmentBodySurfaces(
            body,
            omittedSections,
            cuts,
          ).surfaces;
          const remaining = meshTree(loss);
          for (const tree of trees) expect(crosses(tree, remaining)).toBe(true);
        }
      }
    }
  },
  120000,
);
