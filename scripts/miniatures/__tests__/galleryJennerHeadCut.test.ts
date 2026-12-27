/**
 * A JR7-F head loss shears the hood and visor off along one sloped face
 * that starts at the foot of the grille, instead of cutting a square tray
 * with a tall back wall through the dorsal block's stepped front.
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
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

import { countOpenSeams } from '../gallery/verifySeams';
import { measureJenner } from './jennerPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const variants = ['c', 'c2', 'c3', 'd', 'f', 'k', 'n'].map(
  (v) => 'jenner-jr7-' + v,
);
// Round-1 head box on the JR7-F print (x and z limits, front limit).
const BOX = {
  x: 5.6999999523162845,
  z: [34.00999969482422, 47.5],
  front: 20.589197158813477,
};
// The dorsal block's flat top ends at y -0.925. Its grille steps down in
// narrow ledges (z 45.7, 44.4, 43.6) to the hood (top z 42.83, from y
// 3.14). The wings beside the grille stand to z 45.95 at y 3.36 and slope
// down to the hood; a raised panel beside them (z 43.32) ends at y 5.99 on
// both meshes. The visor glass is at y 19-20.
const PLATEAU_FRONT = -0.925;
const HOOD_REAR = 3.14;
const BLOCK_FRONT = 5.99;
const UNIT = 0.475;

let source: ReturnType<typeof measureJenner> | undefined;

function upper(
  body: readonly IMiniatureSurface[],
  include: (x: number, y: number, z: number, material: M) => boolean,
) {
  const out: number[][] = [];
  for (const { group, material, positions: p } of body)
    if (group === G.Upper)
      for (let i = 0; i < p.length; i += 3)
        if (include(p[i], p[i + 1], p[i + 2], material))
          out.push([p[i], p[i + 1], p[i + 2]]);
  return out;
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'shears the JR7-F cockpit off below the grille without a tray on ' + level,
    async () => {
      const measured = (await (source ??= measureJenner()))[level];
      const body = measured.surfaces;
      const { table, sectionIssues } = measured.record;
      expect(sectionIssues).toEqual([]);
      expect(measured.stockIssues).toEqual(variants.map(() => []));
      const heads = table.sectionCuts!.filter((c) => c.section === S.HEAD);
      expect(heads).toHaveLength(1);
      const [head] = heads;
      const { lo, hi } = head.bounds!;
      expect([lo[0], hi[0], lo[2], hi[2], hi[1]]).toEqual([
        -BOX.x,
        BOX.x,
        ...BOX.z,
        BOX.front,
      ]);
      // The cut starts where everything above the hood ends, at hood height,
      // and slopes down to the nose.
      expect(lo[1]).toBeGreaterThan(BLOCK_FRONT);
      expect(lo[1]).toBeLessThan(BLOCK_FRONT + 0.05);
      expect(head.plane.point[1]).toBe(lo[1]);
      expect(head.plane.point[2]).toBeCloseTo(42.83, 2);
      const [nx, ny, nz] = head.plane.normal;
      expect(nx).toBe(0);
      expect(ny).toBeGreaterThan(0.2);
      expect(nz).toBeGreaterThan(0.8);

      const gone = sectionSubtree(S.HEAD, C.BIPED);
      const lost = segmentBodySurfaces(body, gone, table.sectionCuts!);
      expect(lost.removedTriangles).toBeGreaterThan(0);
      // The grille in front of the rack block stays.
      const grille = (x: number, y: number, z: number) =>
        Math.abs(x) < 3.7 &&
        y > PLATEAU_FRONT + 0.01 &&
        y < HOOD_REAR - 0.05 &&
        z > 43;
      expect(upper(body, grille).length).toBeGreaterThan(50);
      expect(upper(lost.surfaces, grille).length).toBeGreaterThanOrEqual(
        upper(body, grille).length,
      );
      // The visor glass leaves with the cockpit.
      const glass = (_x: number, y: number, _z: number, m: M) =>
        y > HOOD_REAR && (m === M.Eye || m === M.Glint);
      expect(upper(body, glass).length).toBeGreaterThan(0);
      expect(upper(lost.surfaces, glass)).toEqual([]);
      // No back wall: the new cap on the box's rear plane is a sliver.
      const intact = new Set(
        upper(body, () => true).map((p) => p.map((v) => v.toFixed(4)).join()),
      );
      const rear = upper(
        lost.surfaces,
        (x, y, z, m) =>
          m === M.Frame &&
          Math.abs(y - lo[1]) < 1e-3 &&
          !intact.has([x, y, z].map((v) => v.toFixed(4)).join()),
      ).map((p) => p[2]);
      if (rear.length)
        expect(Math.max(...rear) - Math.min(...rear)).toBeLessThan(UNIT);
      expect(
        countOpenSeams(
          body,
          lost.surfaces,
          table.sectionCuts!.filter((c) => gone.includes(c.section)),
        ),
      ).toBe(0);
    },
    240000,
  );
