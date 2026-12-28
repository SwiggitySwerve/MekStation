import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { clearArmShards } from '../gallery/cutsShard';
import { jumpArmCuts } from '../gallery/jumpArmCuts';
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
    'releases the OTT-7J right upper arm at the shoulder without severing the mast on ' +
      level,
    async () => {
      const print = await (source ??= readOstscoutJump());
      const { surfaces: body, cuts: base } = repairedJump(print, level);
      const cuts = clearArmShards(body, base, C.BIPED, print[level].paired);
      const digest = surfaceDigest(body);
      expect(jumpArmCuts('other', body, cuts)).toBe(cuts);
      const plan = jumpArmCuts(modelId, body, cuts);
      const unrelated = (cut: (typeof cuts)[number]) =>
        cut.section !== S.RIGHT_UPPER_ARM;
      expect(plan.filter(unrelated)).toEqual(cuts.filter(unrelated));
      const cut = plan.find((c) => c.section === S.RIGHT_UPPER_ARM)!;
      expect(createSectionGeometryCheck(body)(cut)).toEqual([]);
      const bicep = witnessPoints(
        body,
        (x, y, z) =>
          x > 7.5 && x < 10.95 && y > 4.3 && y < 8 && z > 32.6 && z < 37.8,
      );
      const fist = witnessPoints(
        body,
        (x, y, z) => x > 16 && y > 11.2 && z < 31,
      );
      const mast = witnessPoints(body, (x, _y, z) => x > 2 && z > 43);
      const grille = witnessPoints(
        body,
        (x, y, z) => x > 3.5 && y < 6.1 && z > 39.5 && z < 42.8,
      );
      const fixed = witnessPoints(body, (x, _y, z) => x < 0 || z < 28);
      for (const section of [
        S.RIGHT_UPPER_ARM,
        S.RIGHT_FOREARM,
        S.RIGHT_HAND,
        S.RIGHT_TORSO,
      ]) {
        const gone = sectionSubtree(section, C.BIPED);
        const selected = plan.filter((c) => gone.includes(c.section));
        const after = segmentBodySurfaces(body, gone, selected).surfaces;
        const rest = new Set(witnessPoints(after, () => true));
        const retained = (points: string[], keep: boolean) =>
          expect(points.filter((k) => rest.has(k))).toHaveLength(
            keep ? points.length : 0,
          );
        retained(bicep, !gone.includes(S.RIGHT_UPPER_ARM));
        retained(fist, false);
        retained(mast, section !== S.RIGHT_TORSO);
        retained(grille, section !== S.RIGHT_TORSO);
        retained(fixed, true);
        expect(countOpenSeams(body, after, selected)).toBe(0);
        expect(stripMesh(after, G.Lower).shells).toHaveLength(1);
      }
      expect(surfaceDigest(body)).toBe(digest);
    },
    90000,
  );
