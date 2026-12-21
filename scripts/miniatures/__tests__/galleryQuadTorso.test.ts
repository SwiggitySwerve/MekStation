/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionId as S,
  sectionSubtree,
  sectionTreeForConfiguration,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { legContacts } from '../gallery/cutsLegSeams';
import { quadHullWidth } from '../gallery/cutsQuadTorso';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { createSectionGeometryCheck } from '../gallery/verifySections';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const block = (
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  material: M,
): IMiniatureSurface => {
  const piece = new BoxGeometry(w, d, h, 3, 4, 3).translate(x, y, z);
  return {
    group: G.Lower,
    material,
    positions: Float32Array.from(piece.getAttribute('position').array),
    normals: Float32Array.from(piece.getAttribute('normal').array),
    indices: Uint32Array.from(piece.getIndex()!.array),
  };
};

const configuration = C.QUAD;
const geometry = {
  configuration,
  rigid: true,
  cockpit: [0, 25, 75, 6, -4] as const,
  waist: 55,
  sections: sectionTreeForConfiguration(configuration).map((n) => n.id),
};
const sides = [S.LEFT_TORSO, S.RIGHT_TORSO] as const;

function points(
  body: readonly IMiniatureSurface[],
  select: (x: number, y: number, z: number) => boolean,
) {
  const out = new Set<string>();
  for (const { positions: p, indices } of body)
    for (const i of indices) {
      const x = p[3 * i],
        y = p[3 * i + 1],
        z = p[3 * i + 2];
      if (select(x, y, z)) out.add(pointKey(x, y, z));
    }
  return out;
}

/** A separated shell may still be joined geometrically to the body.
 * Track the original vertices reachable from the glass-bearing hull. */
function connected(body: readonly IMiniatureSurface[]) {
  const mesh = stripMesh(body, G.Lower);
  const hull = mesh.shells.find((s) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  )!;
  const linked = legContacts(mesh).component(hull, mesh.shells);
  const result = new Set<string>();
  for (const shell of linked)
    for (const t of shell.triangles)
      for (let i = t * 3; i < t * 3 + 3; i++) {
        const at = 3 * mesh.indices[i],
          p = mesh.positions;
        result.add(pointKey(p[at], p[at + 1], p[at + 2]));
      }
  return result;
}

describe('torso loss on a wide rigid quadruped', () => {
  const hull = [
    block(0, 0, 70, 36, 54, 60, M.Armor),
    block(0, 27, 75, 8, 3, 5, M.Eye),
  ];
  const body = (height: number) => [
    ...hull,
    ...[-1, 1].flatMap((side) =>
      [-1, 1].map((end) =>
        block(side * 38, end * 27, height / 2, 14, 12, height, M.Trim),
      ),
    ),
  ];

  it('measures both armor edges between vertex rows and ignores the feet below the hip', () => {
    const print = [
      block(2, 3, 70, 36, 54, 60, M.Armor),
      block(0, 0, 10, 90, 50, 20, M.Frame),
    ];
    const mesh = stripMesh(print, G.Lower);
    expect(quadHullWidth(mesh, 55)).toEqual({ left: 16, right: 20 });
    expect(quadHullWidth(mesh, 101)).toBeUndefined();
  });

  it('leaves the raised knees of all four legs while cutting each flank above its hip', () => {
    const original = body(80);
    const cuts = fitGalleryCuts(original, geometry);
    for (const section of sides) {
      const after = segmentBodySurfaces(original, [section], cuts);
      const sign = section === S.LEFT_TORSO ? -1 : 1;
      expect(after.removedTriangles).toBeGreaterThan(0);
      expect(points(after.surfaces, (x) => Math.abs(x) > 25)).toEqual(
        points(original, (x) => Math.abs(x) > 25),
      );
      expect(
        points(
          after.surfaces,
          (x, y, z) => sign * x >= 18 && Math.abs(y) < 10 && z > 60,
        ),
      ).toEqual(new Set());
      expect(points(after.surfaces, (x) => sign * x < 0)).toEqual(
        points(original, (x) => sign * x < 0),
      );
    }
  });

  it('leaves the original side bounds when all four knees already lie below the hip', () => {
    // Wide shoulder armor on the main hull is not evidence of a raised leg.
    const cuts = fitGalleryCuts(
      [
        ...body(45),
        ...[-1, 1].map((y) => block(0, 25 * y, 66, 72, 10, 30, M.Weapon)),
      ],
      geometry,
    );
    expect(cuts.find((c) => c.section === S.LEFT_TORSO)?.bounds?.lo[0]).toBe(
      -45,
    );
    expect(cuts.find((c) => c.section === S.RIGHT_TORSO)?.bounds?.hi[0]).toBe(
      45,
    );
  });

  for (const [referenceId, print, reach] of [
    ['scorpion-scp-1n', 'scorpion-scp-1n', 11.8],
    ['fire-scorpion-unknown', 'fire-scorpion-3', 13.6],
    ['bishamon-bsn-3k', 'bishamon-bsn-5kc', 11.5],
    ['tolva-unknown', 'tolva-standard', 11],
  ] as const) {
    itWithModels(
      'retains the front and rear leg arches on ' +
        print +
        ' at both detail levels',
      async () => {
        const {
          jobs: [job],
          recipes,
          directory,
        } = readGalleryJobs([referenceId]);
        const rosters = new Map();
        for (const id of job.body.variantIds)
          rosters.set(id, await readGalleryRoster(id, configuration));
        const pick = selectGalleryPrint(job, recipes, rosters, directory);
        expect(pick.asset.id).toBe(print);
        for (const { strip } of [pick.studio, pick.board]) {
          const original = strip.surfaces;
          const attached = connected(original);
          const cuts = fitGalleryCuts(original, pick.geometry);
          const flanks = refineGalleryCuts(
            original,
            pick.geometry,
            cuts.filter(
              (c) =>
                c.section === S.HEAD ||
                c.section === S.LEFT_TORSO ||
                c.section === S.RIGHT_TORSO,
            ),
          );
          const check = createSectionGeometryCheck(original);
          for (const section of sides) {
            const cut = flanks.find((c) => c.section === section)!;
            const after = segmentBodySurfaces(
              original,
              sectionSubtree(section, configuration),
              flanks,
            );
            const kept = points(after.surfaces, () => true);
            const sign = section === S.LEFT_TORSO ? -1 : 1;
            for (const end of [-1, 1]) {
              const arch = points(
                original,
                (x, y, z) => sign * x > reach && end * y > 0 && z > 15,
              );
              expect(arch.size).toBeGreaterThan(0);
              expect([...arch].filter((k) => !kept.has(k)).length).toBe(0);
            }
            expect(check(cut)).toEqual([]);
            // Some prints already contain small, separate fragments. No
            // part that touched the hull before the cut should come loose.
            const linkedPoints = connected(after.surfaces);
            expect(
              [...attached].filter((k) => kept.has(k) && !linkedPoints.has(k))
                .length,
            ).toBe(0);
            for (const end of [-1, 1]) {
              const foot = points(
                original,
                (x, y, z) => sign * x > reach && end * y > 0 && z < 5,
              );
              expect(foot.size).toBeGreaterThan(0);
              expect([...foot].filter((k) => !linkedPoints.has(k)).length).toBe(
                0,
              );
            }
          }
        }
      },
      30000,
    );
  }
});
