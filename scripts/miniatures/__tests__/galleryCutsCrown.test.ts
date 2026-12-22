/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { registerTorsoAttachments } from '../gallery/cutsAttachments';
import { registerHelmetCrown } from '../gallery/cutsCrown';
import { readGalleryJobs } from '../gallery/inputs';
import { registerPodShoulders } from '../gallery/podBounds';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
type Body = readonly IMiniatureSurface[];
function facialCorners(body: Body) {
  const corners: string[] = [];
  for (const { group, material, positions: p, normals: n, indices } of body) {
    if (group !== G.Upper) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const face = Array.from(indices.subarray(i, i + 3), (v) => v * 3);
      // Hatamoto horns extend beyond the painted helmet. Include the original
      // winding and smooth normals of the blue tips, not just their bounds.
      if (
        material === M.Helmet ||
        material === M.Eye ||
        material === M.Glint ||
        face.some((v) => p[v + 2] > 48 && p[v + 1] > 1.8 && Math.abs(p[v]) < 7)
      )
        corners.push(
          material +
            ' ' +
            face
              .flatMap((v) => [
                ...p.subarray(v, v + 3),
                ...n.subarray(v, v + 3),
              ])
              .join(' '),
        );
    }
  }
  return corners.sort();
}
function damage(body: Body, cuts: readonly ISectionCut[], section: S) {
  const omitted = sectionSubtree(section, C.BIPED);
  const result = segmentBodySurfaces(body, omitted, cuts);
  expect(result.removedTriangles).toBeGreaterThan(0);
  expect(
    countOpenSeams(
      body,
      result.surfaces,
      cuts.filter((c) => omitted.includes(c.section)),
    ),
  ).toBe(0);
  return result.surfaces;
}
for (const [id, modelId = id] of [
  ['hatamoto-hi-htm-27u'],
  ['hatamoto-chi-htm-26t'],
  ['hatamoto-kaze-htm-27v'],
  ['hatamoto-kaeru-htm-35x', 'hatamoto-kaeru-htm-35k'],
]) {
  itWithModels(
    'keeps both horns on ' + id + ' until head loss, on both artist meshes',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const rosters = new Map();
      for (const variant of job.body.variantIds)
        rosters.set(variant, await readGalleryRoster(variant, C.BIPED));
      const print = selectGalleryPrint(job, recipes, rosters, directory);
      expect(print.asset.id).toBe(modelId);
      for (const { strip, paired } of [print.studio, print.board]) {
        const body = strip.surfaces;
        const { geometry } = print;
        const seed = fitGalleryCuts(body, geometry);
        const collars = registerTorsoCollars(
          body,
          refineGalleryCuts(body, geometry, seed),
          paired,
          C.BIPED,
        );
        const digest = surfaceDigest(body);
        const cuts = registerTorsoAttachments(
          body,
          registerPodShoulders(body, collars, paired),
          paired,
          C.BIPED,
        );
        const face = facialCorners(body);
        expect(face.length).toBeGreaterThan(0);
        for (const side of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
          const result = damage(body, cuts, side);
          const remaining = facialCorners(result);
          expect(remaining.length).toBe(face.length);
          expect(remaining).toEqual(face);
          const bounds = groupBounds(result, G.Upper);
          expect(bounds.lo[0]).toBeLessThan(side === S.LEFT_TORSO ? -5 : -11);
          expect(bounds.hi[0]).toBeGreaterThan(side === S.LEFT_TORSO ? 11 : 5);
          expect(
            side === S.LEFT_TORSO ? -bounds.lo[0] : bounds.hi[0],
          ).toBeLessThan(10);
          // A flat cut can strand a closed sliver above the collar and
          // a complete rear vent behind it. Both must still touch the hull
          // through the helmet or another retained piece if they survive.
          const mesh = stripMesh(result, G.Upper);
          const contacts = new ShellContacts(mesh);
          const linked = new Set(
            mesh.shells
              .filter((s) =>
                s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
              )
              .map((s) => s.id),
          );
          for (const current of linked)
            for (const next of contacts.neighbors(current)) linked.add(next);
          expect(
            mesh.shells
              .filter(
                (s) =>
                  !linked.has(s.id) &&
                  s.hi[2] > 39 &&
                  (side === S.LEFT_TORSO ? s.hi[0] < 0 : s.lo[0] > 0),
              )
              .map((s) => s.id),
          ).toEqual([]);
          // A short plate cut below a horn should not leave the entire back half
          // of the destroyed side behind the now-empty launcher.
          const patches = collars.filter((c) => c.section === side);
          if (patches.length === 2) {
            const sign = side === S.LEFT_TORSO ? -1 : 1;
            const inner = sign * patches[1].plane.point[0];
            expect(
              result.some(
                (s) =>
                  s.group === G.Upper &&
                  s.indices.some(
                    (v) =>
                      s.positions[3 * v + 2] < 38 &&
                      sign * s.positions[3 * v] > inner + 0.001,
                  ),
              ),
            ).toBe(false);
          }
        }
        expect(facialCorners(damage(body, cuts, S.HEAD))).toHaveLength(0);
        expect(surfaceDigest(body)).toBe(digest);
      }
    },
    90000,
  );
}

function box(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  material = M.Armor,
): IMiniatureSurface {
  const g = new BoxGeometry(w, d, h).translate(x, y, z);
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(g.getAttribute('position').array),
    normals: Float32Array.from(g.getAttribute('normal').array),
    indices: Uint32Array.from(g.getIndex()!.array),
  };
}
const head: ISectionCut = {
  section: S.HEAD,
  group: G.Upper,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [0, 0, 39], normal: [0, 0, 1] },
  bounds: { lo: [-3, -12, 37], hi: [3, 12, 55] },
  clipBounds: true,
};
const side = (sign: number): ISectionCut => ({
  section: sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
  group: G.Upper,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [sign * 4, 0, 0], normal: [sign, 0, 0] },
});
const cuts = [head, side(-1), side(1)];
const torso = box(0, 0, 31, 20, 13, 18);
const face = box(0, 0, 43, 7, 6, 8, M.Helmet);
const eye = box(0, 3, 43, 5, 1, 1, M.Eye);
const crown = box(0, 2, 48, 12, 1.5, 5, M.Helmet);
const guards = [
  box(-11, -2, 40, 6, 12, 18, M.Trim),
  box(11, -2, 40, 6, 12, 18, M.Trim),
];
const body = [torso, face, eye, crown, ...guards];
it('preserves a wide crest but takes the shoulder guards with their own flank', () => {
  const selected = registerHelmetCrown(body, cuts, C.BIPED);
  expect(selected).not.toBe(cuts);
  for (const section of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
    const after = damage(body, selected, section);
    expect(facialCorners(after)).toEqual(facialCorners(body));
    const trim = groupBounds(
      after.filter((s) => s.material === M.Trim),
      G.Upper,
    );
    expect(trim.has).toBe(true);
    expect(section === S.LEFT_TORSO ? trim.lo[0] : -trim.hi[0]).toBe(8);
  }
  expect(facialCorners(damage(body, selected, S.HEAD))).toHaveLength(0);
});
it('does not select a floating crest, a shoulder attachment or two ambiguous crests', () => {
  const spare = box(0, 2, 50, 12, 1.5, 5, M.Helmet);
  for (const extras of [
    [spare],
    [crown, spare],
    [box(-5, 2, 48, 5, 1.5, 5, M.Helmet)],
    [box(0, 2, 48, 12, 1.5, 5, M.Weapon)],
    [crown, box(-7, 2, 48, 3, 1, 4, M.Weapon)],
  ]) {
    expect(
      registerHelmetCrown(
        [torso, face, eye, ...guards, ...extras],
        cuts,
        C.BIPED,
      ),
    ).toBe(cuts);
  }
  expect(
    registerHelmetCrown([torso, face, crown, ...guards], cuts, C.BIPED),
  ).toBe(cuts);
});

it('takes an inset banner with its mast beyond the helmet edge', () => {
  const mast = box(7.5, -8, 45, 4.5, 10, 16, M.Trim);
  const banner = box(6.4, -8.5, 45, 1, 7, 13, M.Trim);
  const parts = [...body, mast, banner];
  const selected = registerHelmetCrown(
    parts,
    [
      head,
      side(-1),
      { ...side(1), plane: { point: [6.6, 0, 0], normal: [1, 0, 0] } },
    ],
    C.BIPED,
  );
  const after = damage(parts, selected, S.RIGHT_TORSO);
  expect(groupBounds(after, G.Upper).lo[1]).toBeGreaterThan(-10);
  expect(facialCorners(after)).toEqual(facialCorners(parts));
});
