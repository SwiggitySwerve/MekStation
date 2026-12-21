/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { type IStripMesh, stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { warhammerLegCuts } from '../gallery/warhammerLegCuts';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const model = 'warhammer-primitive',
  stock = 'warhammer-whm-6r';
const roots = [S.LEFT_THIGH, S.RIGHT_THIGH];
async function read() {
  const { job, recipes, directory } = exactGalleryPrint(stock, model);
  const roster = await readGalleryRoster(stock, C.BIPED);
  return selectGalleryPrint(
    job,
    recipes,
    new Map([[stock, roster]]),
    directory,
  );
}

function points(
  mesh: IStripMesh,
  region: (x: number, y: number, z: number) => boolean,
) {
  const result = new Set<string>();
  const { indices, positions: p } = mesh;
  for (const i of indices) {
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2];
    if (region(x, y, z)) result.add(pointKey(x, y, z));
  }
  return result;
}

let loaded: ReturnType<typeof read> | undefined;
for (const level of ['studio', 'board'] as const) {
  itWithModels(
    'keeps both Warhammer hip fittings and the belt after either or both thigh losses on ' +
      level,
    async () => {
      const print = await (loaded ??= read());
      expect(print.asset.id).toBe(model);
      const state = print[level];
      const body = state.strip.surfaces;
      const { refined: cuts } =
        state.cutPlan ?? galleryCutPlan(body, print.geometry);
      const intact = surfaceDigest(body),
        original = JSON.stringify(cuts);
      const fixed = warhammerLegCuts(model, body, cuts);
      const mesh = stripMesh(body, G.Lower);
      const center = cuts.find((c) => c.section === S.LEFT_THIGH)!.bounds!
        .hi[0];
      const front = points(
        mesh,
        (x, y, z) =>
          Math.abs(x - center) < 5.45 && y > 4.45 && z > 18.25 && z < 22.1,
      );
      expect(front.size).toBeGreaterThan(100);
      const core = points(
        mesh,
        (x, _y, z) => Math.abs(x - center) < 4.94 || z > 24.6,
      );
      const legs = roots.map((root) => sectionSubtree(root, C.BIPED));
      const details = (m: IStripMesh) =>
        m.shells
          .filter((s) => s.lo[0] > center || s.hi[0] < center)
          .map((s) => [s.lo, s.hi, s.triangles.length]);
      for (const lost of [...legs, legs.flat()]) {
        const damaged = segmentBodySurfaces(body, lost, fixed);
        const remaining = stripMesh(damaged.surfaces, G.Lower);
        const kept = points(remaining, () => true);
        expect([...front].filter((p) => !kept.has(p))).toHaveLength(0);
        expect([...core].filter((p) => !kept.has(p))).toHaveLength(0);
        for (const [i, root] of roots.entries()) {
          const side = (x: number) => (i ? 1 : -1) * (x - center);
          if (lost.includes(root)) {
            expect(
              points(remaining, (x, _y, z) => side(x) > 5.86 && z < 23.5).size,
            ).toBe(0);
          } else {
            const opposite = points(mesh, (x) => side(x) > 0);
            expect([...opposite].filter((p) => !kept.has(p))).toHaveLength(0);
          }
        }
        // The studio source contains two separate rear details. They must
        // survive unchanged, and no new fragments may be introduced.
        expect(remaining.shells).toHaveLength(mesh.shells.length);
        expect(details(remaining)).toEqual(details(mesh));
        expect(damaged.capTriangles).toBeGreaterThan(0);
        expect(
          countOpenSeams(
            body,
            damaged.surfaces,
            fixed.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
        expect(
          body.every(
            (s) => s.group !== G.Upper || damaged.surfaces.includes(s),
          ),
        ).toBe(true);
      }
      expect(surfaceDigest(body)).toBe(intact);
      expect(JSON.stringify(cuts)).toBe(original);
      expect(segmentBodySurfaces(body, [], fixed).surfaces).toBe(body);
      expect(fixed).toHaveLength(cuts.length);
      cuts.forEach((c, i) => {
        if (!roots.includes(c.section)) expect(fixed[i]).toBe(c);
      });
      expect(warhammerLegCuts(stock, body, cuts)).toBe(cuts);
      expect(warhammerLegCuts(model, body, fixed)).toBe(fixed);
      expect(warhammerLegCuts(model, [], cuts)).toBe(cuts);
      const incomplete = cuts.filter((c) => c.section !== S.RIGHT_FOOT);
      expect(warhammerLegCuts(model, body, incomplete)).toBe(incomplete);
    },
    90000,
  );
}
