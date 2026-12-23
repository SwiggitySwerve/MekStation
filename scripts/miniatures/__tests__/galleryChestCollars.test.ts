/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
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
import { countOpenSeams } from '../gallery/verifySeams';
import { contactPoints, crosses, meshTree } from '../mounts/checks';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'recovers two Warhammer collars without attributing a stock weapon or cutting the opposite support',
  async () => {
    const {
      jobs: [source],
      recipes,
      directory,
    } = readGalleryJobs(['warhammer-whm-6r']);
    const variantIds = source.body.variantIds.filter((id) =>
      /^warhammer-whm-6[dklr]$/.test(id),
    );
    expect(variantIds).toHaveLength(4);
    const job = { ...source, body: { ...source.body, variantIds } };
    // The mech's tonnage sets every gun's size.
    const { tonnage } = job.body;
    const sizing = { tonnage };
    const rosters = new Map<
      string,
      Awaited<ReturnType<typeof readGalleryRoster>>
    >();
    for (const id of variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record).toMatchObject({
      approved: false,
      modelId: 'warhammer-primitive',
      selection: { identified: false },
      checks: {
        paired: 3,
        requested: 9,
        removals: false,
        geometry: false,
        registration: true,
        sections: true,
        custom: true,
      },
    });
    expect(record.variants.filter((v) => !v.clear)).toEqual([]);
    for (const level of LEVELS) {
      const { table, warnings, surfaceHash } = record.levels[level];
      const body = print[level].strip.surfaces;
      expect(surfaceDigest(body)).toBe(surfaceHash);
      const collars = table.hardpoints.filter(
        (s) =>
          s.barrelFit &&
          (s.section === S.LEFT_TORSO || s.section === S.RIGHT_TORSO),
      );
      expect(collars).toHaveLength(2);
      expect(warnings).toEqual(
        expect.arrayContaining([
          'strip-unresolved:Left Torso:front:0/3',
          'strip-unresolved:Right Torso:front:0/3',
          expect.stringMatching(/^source-chest-housings:.*provisional/),
        ]),
      );
      const intact = meshTree(body);
      const mesh = stripMesh(body, G.Upper);
      // Caliper readings from the independent rim and bore-floor rings, in
      // model coordinates. The outside box is 0.117 too high for the bore.
      const sockets = collars.map((s) => {
        const left = s.section === S.LEFT_TORSO;
        const fit = s.barrelFit!;
        expect(fit.estimated).toBe(true);
        const [x, y, z] = applyFrame(s.anchor.rest, [0, fit.front, 0]);
        expect(x).toBeCloseTo(left ? -4.95295 : 4.68477, 3);
        expect(y).toBeCloseTo(left ? 9.86289 : 9.8661, 3);
        expect(z).toBeCloseTo(35.19598, 3);
        expect(s.anchor.rest.forward).toEqual([0, 1, 0]);
        expect(s.anchor.rest.up).toEqual([0, 0, 1]);
        expect(fit.width * s.anchor.rest.scale).toBeCloseTo(
          left ? 2.11099 : 2.11206,
          3,
        );
        expect(fit.height * s.anchor.rest.scale).toBeCloseTo(1.71149, 3);
        const contact = seatContact(s);
        for (const dx of [-0.53, 0, 0.53])
          expect(frontFace(mesh, undefined, x + dx, z, 1).depth).toBeCloseTo(
            contact[1],
            4,
          );
        const tree = meshTree(
          seatHardware(s, ['laser.s2'], level, sizing).weapons[0],
        );
        expect(crosses(tree, intact)).toBe(true);
        return { s, tree, x, collar: (fit.width * s.anchor.rest.scale) / 2 };
      });
      for (const side of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
        const omitted = sectionSubtree(side, C.BIPED);
        const cuts = table.sectionCuts!.filter((c) =>
          omitted.includes(c.section),
        );
        const loss = segmentBodySurfaces(body, omitted, cuts).surfaces;
        expect(countOpenSeams(body, loss, cuts)).toBe(0);
        const remaining = meshTree(loss);
        const gun = gunExtents('laser.s2', level, sizing).width / 2;
        for (const { s, tree, x, collar } of sockets) {
          if (s.section !== side) {
            expect(crosses(tree, remaining)).toBe(true);
            continue;
          }
          // The table laser is wider than the collar. Its overhang may
          // touch the center body; inside the collar nothing is left.
          for (const point of contactPoints(tree, remaining)) {
            expect(Math.abs(point.x - x)).toBeGreaterThan(collar);
            expect(Math.abs(point.x - x)).toBeLessThan(gun + 1e-4);
          }
        }
        for (const { loadout } of rosters.values()) {
          const input = {
            tonnage,
            table,
            level,
            assetId: record.modelId,
            bodySurfaces: body,
            loadout,
          };
          const { placements } = assembleCustomMount(input);
          expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(
            placements.length,
          );
          const damaged = assembleCustomMount({
            ...input,
            omittedSections: omitted,
          });
          expect(damaged.placements).toEqual(
            placements.filter((p) => !omitted.includes(p.section)),
          );
        }
      }
    }
  },
  120000,
);
