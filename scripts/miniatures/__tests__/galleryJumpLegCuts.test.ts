import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  legChainsForConfiguration,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { jumpLegCuts } from '../gallery/jumpLegCuts';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';
import {
  modelId,
  readOstscoutJump,
  repairedJump,
  witnessPoints,
} from './ostscoutJump.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

let source: ReturnType<typeof readOstscoutJump> | undefined;

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'keeps the jumping OTT-7J plume behind both boots and calves on ' + level,
    async () => {
      const print = await (source ??= readOstscoutJump());
      const { surfaces: body, cuts } = repairedJump(print, level);
      const digest = surfaceDigest(body);
      expect(jumpLegCuts('other', body, cuts)).toBe(cuts);
      const plan = jumpLegCuts(modelId, body, cuts);
      expect(jumpLegCuts(modelId, body, plan)).toBe(plan);
      const chains = legChainsForConfiguration(C.BIPED);
      const adjusted = new Set(
        chains.flatMap(({ shin, foot }) => [shin, foot]),
      );
      expect(plan.filter((c) => !adjusted.has(c.section))).toEqual(
        cuts.filter((c) => !adjusted.has(c.section)),
      );
      const check = createSectionGeometryCheck(body);
      for (const cut of plan)
        if (adjusted.has(cut.section)) expect(check(cut)).toEqual([]);
      // Exposed faces of the three clouds at the back of the two heels
      // and below the right knee. None belongs to a moving limb.
      const cloud = [
        // The outer lightning-blue rim is original paint on the smoke.
        // Cutting this dome flat leaves a dark oval inside that rim.
        ...witnessPoints(
          body,
          (x, y, z) => x > 9.2 && y < -1.2 && z > 7.45 && z < 7.6,
        ),
        ...witnessPoints(
          body,
          (x, y, z) => x > 8.35 && y > 2.5 && z > 3.5 && z < 4.02,
        ),
        ...witnessPoints(
          body,
          (x, y, z) => x > 3.25 && x < 5 && y < 1 && z > 11 && z < 14,
        ),
        ...witnessPoints(
          body,
          (x, y, z) => x > 10.8 && y < 1.8 && z > 5 && z < 7.4,
        ),
        ...witnessPoints(
          body,
          (x, y, z) => x > 5.73 && x < 6.45 && y < 1.3 && z > 7.6 && z < 10.9,
        ),
        ...witnessPoints(
          body,
          (x, y, z) => x > -1.65 && x < -0.1 && y < 0 && z > 7.8 && z < 9.4,
        ),
      ];
      for (const [i, { thigh, shin, foot }] of chains.entries()) {
        const sign = i ? 1 : -1;
        const fixed = witnessPoints(
          body,
          (x, y, z) => z <= 3.5 || z >= 23 || y < -3 || sign * x < -2.5,
        );
        const bands = [
          [20, 22],
          [14, 16],
          [7, 9],
        ].map(([lo, hi]) =>
          witnessPoints(
            body,
            (x, y, z) => sign * x > 3 && y > 2 && z > lo && z < hi,
          ),
        );
        for (const [index, root] of [thigh, shin, foot].entries()) {
          const gone = sectionSubtree(root, C.BIPED);
          const active = plan.filter((c) => gone.includes(c.section));
          const result = segmentBodySurfaces(body, gone, active);
          const remaining = new Set(witnessPoints(result.surfaces, () => true));
          expect(cloud.filter((key) => !remaining.has(key))).toEqual([]);
          expect(fixed.every((key) => remaining.has(key))).toBe(true);
          for (const [part, band] of bands.entries())
            expect(
              band.every((key) => remaining.has(key) === part < index),
            ).toBe(true);
          expect(countOpenSeams(body, result.surfaces, active)).toBe(0);
          expect(stripMesh(result.surfaces, G.Lower).shells).toHaveLength(1);
        }
      }
      expect(surfaceDigest(body)).toBe(digest);
    },
    90000,
  );
