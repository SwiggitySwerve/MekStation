import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { clearArmShards } from '../gallery/cutsShard';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { pointsIn } from './meshPoints.test-support';
import { readOstscoutJump, repairedJump } from './ostscoutJump.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

let source: ReturnType<typeof readOstscoutJump> | undefined;

type Body = readonly IMiniatureSurface[];
for (const level of ['studio', 'board'] as const)
  itWithModels(
    'removes the jumping Ostscout shoulder and full antenna only with the matching torso on ' +
      level,
    async () => {
      const print = await (source ??= readOstscoutJump());
      const { paired } = print[level];
      const prepared = repairedJump(print, level);
      const body = prepared.surfaces,
        cuts = clearArmShards(body, prepared.cuts, C.BIPED, paired);
      const original = surfaceDigest(body);
      const eye = (surfaces: Body) =>
        surfaceDigest(surfaces.filter((s) => s.material === M.Eye));
      const fixed = pointsIn(
        body,
        (x, y, z) => z < 24 || (Math.abs(x) < 1.3 && y > 11 && z < 32),
      );
      const witness = (sign: number) => ({
        antenna: pointsIn(body, (x, _y, z) => sign * x > 0 && z > 44),
        grille: pointsIn(
          body,
          (x, y, z) =>
            y < 6.1 &&
            z > 41.8 &&
            z < 42.8 &&
            (sign < 0 ? x < -3.55 : x > 0.95),
        ),
        shoulder: pointsIn(
          body,
          (x, y, z) => sign * x > 5 && y > 4 && y < 9 && z > 33 && z < 37.4,
        ),
      });
      const check = (
        keys: Set<string>,
        survivors: Set<string>,
        retained: boolean,
      ) => {
        expect(keys.size).toBeGreaterThan(0);
        expect([...keys].filter((k) => survivors.has(k))).toHaveLength(
          retained ? keys.size : 0,
        );
      };
      for (const [side, arm, sign] of [
        [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
        [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
      ] as const) {
        const own = witness(sign),
          other = witness(-sign);
        for (const root of [side, arm]) {
          const gone = sectionSubtree(root, C.BIPED);
          const result = segmentBodySurfaces(body, gone, cuts);
          const rest = pointsIn(result.surfaces, () => true);
          check(own.antenna, rest, root === arm);
          check(own.grille, rest, root === arm);
          if (root === side) check(own.shoulder, rest, false);
          for (const keys of Object.values(other)) check(keys, rest, true);
          check(fixed, rest, true);
          expect(eye(result.surfaces)).toBe(eye(body));
          expect(stripMesh(result.surfaces, G.Lower).shells).toHaveLength(1);
          expect(
            countOpenSeams(
              body,
              result.surfaces,
              cuts.filter((c) => gone.includes(c.section)),
            ),
          ).toBe(0);
        }
      }
      expect(surfaceDigest(body)).toBe(original);
    },
    90000,
  );
