import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { countOpenSeams } from '../gallery/verifySeams';
import { measureJenner } from './jennerPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// The classic gallery scope for the Jenner body.
const variants = ['c', 'c2', 'c3', 'd', 'f', 'k', 'n'].map(
  (v) => 'jenner-jr7-' + v,
);
// The JR7-F print closes each shoulder with a flat outer wall at
// |x| = 12.61 (338 studio and 396 board vertices on that plane). The
// upper arm begins outside it.
const WALL = 12.61;

let source: ReturnType<typeof measureJenner> | undefined;

function upperVertices(
  body: readonly IMiniatureSurface[],
  include: (x: number, z: number) => boolean,
) {
  let n = 0;
  for (const { group, positions: p } of body)
    if (group === G.Upper)
      for (let i = 0; i < p.length; i += 3) if (include(p[i], p[i + 2])) n++;
  return n;
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'removes the JR7-F upper arm without leaving a shoulder fin on ' + level,
    async () => {
      const measured = (await (source ??= measureJenner()))[level];
      const body = measured.surfaces;
      const { table, sectionIssues } = measured.record;
      expect(sectionIssues).toEqual([]);
      expect(measured.stockIssues).toEqual(variants.map(() => []));
      const cuts = table.sectionCuts!;
      for (const [root, torso, sign] of [
        [S.LEFT_UPPER_ARM, S.LEFT_TORSO, -1],
        [S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, 1],
      ] as const) {
        const cut = cuts.find((c) => c.section === root)!;
        const side = cuts.find((c) => c.section === torso)!;
        expect(cut.plane.normal).toEqual([sign, 0, 0]);
        const fin = (x: number, z: number) => sign * x > WALL + 0.01 && z > 34;
        const shoulder = (x: number, z: number) =>
          sign * x > 9.5 && sign * x < WALL - 0.2 && z > 34;
        expect(upperVertices(body, fin)).toBeGreaterThan(200);
        const gone = sectionSubtree(root, C.BIPED);
        const lost = segmentBodySurfaces(body, gone, cuts);
        expect(lost.removedTriangles).toBeGreaterThan(0);
        // No sliver of the arm's shell stays outside the capped wall.
        expect(upperVertices(lost.surfaces, fin)).toBe(0);
        // The shoulder block inside the wall survives intact.
        expect(upperVertices(lost.surfaces, shoulder)).toBeGreaterThanOrEqual(
          upperVertices(body, shoulder),
        );
        expect(
          countOpenSeams(
            body,
            lost.surfaces,
            cuts.filter((c) => gone.includes(c.section)),
          ),
        ).toBe(0);
        // The plane sits just inside the outer shoulder wall.
        const reach = sign * cut.plane.point[0];
        expect(reach).toBeLessThan(WALL);
        expect(reach).toBeGreaterThan(WALL - 0.2);
        expect(reach).toBeGreaterThan(sign * side.plane.point[0]);
      }
    },
    240000,
  );
