/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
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

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { legContacts } from '../gallery/cutsLegSeams';
import { clearArmShards } from '../gallery/cutsShard';
import { selectsExactly } from '../gallery/cutsShell';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function box(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  material = M.Armor,
): IMiniatureSurface {
  const geo = new BoxGeometry(w, d, h).translate(x, y, z);
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(geo.getAttribute('position').array),
    normals: Float32Array.from(geo.getAttribute('normal').array),
    indices: Uint32Array.from(geo.getIndex()!.array),
  };
}

const torso: ISectionCut = {
  section: S.LEFT_TORSO,
  group: G.Upper,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [-4, 0, 0], normal: [-1, 0, 0] },
};
const arm: ISectionCut = {
  ...torso,
  section: S.LEFT_UPPER_ARM,
  plane: { point: [-9, 0, 0], normal: [-1, 0, 0] },
};
const forearm: ISectionCut = {
  ...torso,
  section: S.LEFT_FOREARM,
  plane: { point: [-9, 5, 0], normal: [0, 1, 0] },
  clipBounds: true,
  bounds: { lo: [-14, -3, 15], hi: [-9, 17, 34] },
};
const cuts = [torso, arm, forearm];
const hull = [box(0, 0, 28, 10, 5, 10), box(0, 1, 33, 2, 4, 2, M.Eye)];
const socket = box(-6.5, 0, 28, 7, 4, 4);
const upper = box(-11, -1, 25, 6, 4, 10);
const casing = box(-10, 7, 18.5, 8, 20, 7);
const open = { ...casing, indices: casing.indices.slice(0, -6) };
const insert = box(-10.5, 8, 19, 1, 4, 1, M.Trim);
const print = [...hull, socket, upper, open, insert];

describe('forward gun housings with separate upper arms', () => {
  it('follows a low gun and its projecting tip beneath a raised hull while retaining the socket', () => {
    const eye = box(0, 0, 28, 10, 5, 10, M.Eye);
    const armor = [
      { ...eye, indices: eye.indices.slice(0, 6) },
      { ...eye, indices: eye.indices.slice(6), material: M.Armor },
    ];
    const peg = box(-5.5, 0, 28, 7, 4, 4);
    const tip = box(-10, 14, 22, 1, 7, 1, M.Trim);
    const body = [...armor, peg, upper, open, tip];
    const elbow = {
      ...forearm,
      bounds: { lo: forearm.bounds!.lo, hi: [-9.25, 17, 34] as const },
    };
    const original = [torso, arm, elbow];
    const fitted = clearArmShards(body, original, C.BIPED);
    const mesh = stripMesh(body, G.Upper);
    for (const [index, cut] of fitted.entries()) {
      expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
      expect(
        selectsExactly(body, mesh, cut, mesh.shells.slice(index + 1)),
      ).toBe(true);
    }
    const isolated = { ...box(-11, -2, 30, 1, 1, 2), group: G.Lower };
    const leg = { ...box(0, 0, 1, 5, 5, 2), group: G.Lower };
    for (const changed of [
      [...body, leg, isolated],
      [eye, peg, upper, open, tip],
      [...armor, socket, upper, open, tip],
      [...armor, peg, upper, open, { ...tip, material: M.Glint }],
      [...armor, peg, upper, open, box(-10, 22, 22, 1, 2, 1)],
    ])
      expect(clearArmShards(changed, original, C.BIPED)).toBe(original);
    const extra = [...original, { ...torso, mode: Mode.REMOVE_SHELLS }];
    expect(clearArmShards(body, extra, C.BIPED)).toBe(extra);
  });

  it('takes the whole casing and its recessed insert without taking the elbow or shoulder', () => {
    const fitted = clearArmShards(print, cuts, C.BIPED);
    const mesh = stripMesh(print, G.Upper);
    expect(createSectionGeometryCheck(print)(forearm)).toEqual([
      expect.stringMatching(/^cut-open:/),
    ]);
    for (const index of [1, 2]) {
      const cut = fitted[index];
      expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
      expect(
        selectsExactly(print, mesh, cut, mesh.shells.slice(index + 2)),
      ).toBe(true);
    }
  });
  it('leaves a closed fit, protected paint, an unanchored chain and extra attachments alone', () => {
    for (const body of [
      [...hull, socket, upper, casing, insert],
      [...hull, socket, upper, open, { ...insert, material: M.Glint }],
      [...hull, upper, open, insert],
    ])
      expect(clearArmShards(body, cuts, C.BIPED)).toBe(cuts);
    const extra = [...cuts, { ...torso, mode: Mode.REMOVE_SHELLS }];
    expect(clearArmShards(print, extra, C.BIPED)).toBe(extra);
  });
  it('does not leave a lower-group detail hanging from the missing arm', () => {
    const sole = { ...box(-5, 0, 1, 5, 5, 2), group: G.Lower };
    const joint = { ...box(-11, -2, 30, 1, 1, 2), group: G.Lower };
    expect(clearArmShards([...print, sole, joint], cuts, C.BIPED)).toBe(cuts);
    const grounded = { ...box(-11, -2, 15.5, 1, 1, 31), group: G.Lower };
    expect(clearArmShards([...print, grounded], cuts, C.BIPED)[1].mode).toBe(
      Mode.REMOVE_SHELLS,
    );
  });

  for (const [ref, model, midArm, midGun, links, pieces] of [
    ['falconer-flc-8r', 'falconer-flc-8r', 7.8, 14, 2, 3],
    ['gambit-gbt-1g', 'gambit-gbt-1l', 13, 3, 1, 2],
  ] as const) {
    itWithModels(
      'keeps the ' +
        model +
        ' sockets, armor and opposite arm at both detail levels',
      async () => {
        const {
          jobs: [job],
          recipes,
          directory,
        } = readGalleryJobs([ref]);
        const rosters = new Map();
        for (const id of job.body.variantIds)
          rosters.set(id, await readGalleryRoster(id, C.BIPED));
        const pick = selectGalleryPrint(job, recipes, rosters, directory);
        expect(pick.asset.id).toBe(model);
        for (const {
          strip: { surfaces: body },
        } of [pick.studio, pick.board]) {
          const mesh = stripMesh(body, G.Upper);
          const seed = fitGalleryCuts(body, pick.geometry).filter(
            (c) => c.group === G.Upper,
          );
          const refined = refineGalleryCuts(body, pick.geometry, seed);
          const fitted = clearArmShards(body, refined, C.BIPED);
          const check = createSectionGeometryCheck(body);
          for (const [sign, side, shoulder, elbow] of [
            [-1, S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
            [1, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
          ] as const) {
            // Independent midpoints from these artist prints distinguish the inner
            // socket, the elbow link, and the small parts hidden in the casing.
            const limb = mesh.shells.filter(
              (s) => (sign * (s.lo[0] + s.hi[0])) / 2 > midArm,
            );
            const gun = limb.filter((s) => (s.lo[1] + s.hi[1]) / 2 > midGun);
            expect(limb).toHaveLength(links + pieces);
            expect(gun).toHaveLength(pieces);
            for (const section of [side, shoulder, elbow]) {
              const cut = fitted.find((c) => c.section === section)!;
              expect(check(cut)).toEqual([]);
              const omitted = sectionSubtree(section, C.BIPED);
              const selected = fitted.filter((c) =>
                omitted.includes(c.section),
              );
              const after = segmentBodySurfaces(body, omitted, selected);
              expect(countOpenSeams(body, after.surfaces, selected)).toBe(0);
              if (section !== side) {
                expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
                expect(
                  selectsExactly(
                    body,
                    mesh,
                    cut,
                    section === elbow ? gun : limb,
                  ),
                ).toBe(true);
                expect(after.capTriangles).toBe(0);
                continue;
              }
              const rest = stripMesh(after.surfaces, G.Upper);
              const eye = rest.shells.find((s) =>
                s.triangles.some((t) => rest.materialByTriangle[t] === M.Eye),
              )!;
              const joined = legContacts(rest).component(eye, rest.shells);
              // The originals contain hidden inserts without surface intersections.
              // No isolated *new* lip may appear on the damaged side of the hull.
              expect(
                rest.shells.filter(
                  (s) =>
                    !joined.includes(s) && (sign * (s.lo[0] + s.hi[0])) / 2 > 1,
                ),
              ).toEqual([]);
            }
          }
        }
      },
      60000,
    );
  }
});
