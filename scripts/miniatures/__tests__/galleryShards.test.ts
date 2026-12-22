/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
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
import { clearArmShards } from '../gallery/cutsShard';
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

function damage(body: Body, cuts: readonly ISectionCut[], root: S) {
  const loss = sectionSubtree(root, C.BIPED);
  const after = segmentBodySurfaces(body, loss, cuts).surfaces;
  const affected = cuts.filter((c) => loss.includes(c.section));
  expect(countOpenSeams(body, after, affected)).toBe(0);
  return after;
}

const head: ISectionCut = {
  group: G.Upper,
  section: S.HEAD,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [0, 2, 35], normal: [0, 1, 0] },
  clipBounds: true,
  bounds: { lo: [-2, -5, 33], hi: [2, 10, 40] },
};
const torso: ISectionCut = {
  group: G.Upper,
  section: S.LEFT_TORSO,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [-5, 0, 0], normal: [-1, 0, 0] },
  clipBounds: true,
  bounds: { lo: [-15, -5, 24], hi: [10, 2, 40] },
};
const arm: ISectionCut = {
  group: G.Upper,
  section: S.LEFT_UPPER_ARM,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [-12, 0, 0], normal: [-1, 0, 0] },
};

const cuts = [head, torso, arm];
const core = [box(0, -2, 32, 17, 6, 16), box(0, 2, 35, 3, 3, 1, M.Eye)];
const shoulder = box(-10, 0, 32, 4, 3, 4);
const gun = box(-12, 5, 32, 2, 9, 3, M.Trim);
const body = [...core, shoulder, gun];
const repair = (surfaces: Body) => clearArmShards(surfaces, cuts, C.BIPED);

async function pickBiped(id: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const rosters = new Map();
  for (const stock of job.body.variantIds)
    rosters.set(stock, await readGalleryRoster(stock, C.BIPED));
  return selectGalleryPrint(job, recipes, rosters, directory);
}

function priorCuts(
  pick: Awaited<ReturnType<typeof pickBiped>>,
  { strip, paired }: typeof pick.studio,
) {
  const { surfaces } = strip;
  const g = pick.geometry;
  const refined = refineGalleryCuts(surfaces, g, fitGalleryCuts(surfaces, g));
  const collars = registerTorsoCollars(
    surfaces,
    refined,
    paired,
    g.configuration,
  );
  return registerTorsoAttachments(
    surfaces,
    registerPodShoulders(surfaces, collars, paired),
    paired,
    g.configuration,
  );
}

describe('arms crossing the limited side torso cut', () => {
  it('takes a capped arm chip with the shoulder, leaving the neck and flank unmoved', () => {
    const before = damage(body, cuts, S.LEFT_TORSO);
    expect(before.some((s) => s.material === M.Trim)).toBe(true);
    const corrected = repair(body);
    const after = damage(body, corrected, S.LEFT_TORSO);
    expect(after.some((s) => s.material === M.Trim)).toBe(false);
    expect(corrected.slice(0, 2)).toEqual([head, torso]);
    expect(corrected[2].plane.point[0]).toBeGreaterThan(-11);
    expect(corrected[2].plane.point[0]).toBeLessThan(-10.9);
    // Clipping may reorder indices without changing any visible face.
    const visor = (surfaces: Body) =>
      surfaces
        .filter((s) => s.material === M.Eye)
        .flatMap((s) =>
          Array.from(s.indices, (v) => [
            ...s.positions.subarray(v * 3, v * 3 + 3),
            ...s.normals.subarray(v * 3, v * 3 + 3),
          ]),
        );
    expect(visor(after)).toEqual(visor(core));
  });

  it('does not claim a loose print ornament, an attached part or a separate support in the new volume', () => {
    expect(repair([...core, gun])).toBe(cuts);
    expect(
      repair([...body, { ...box(-11.5, 6, 30.4, 1, 2, 2), group: G.Lower }]),
    ).toBe(cuts);
    expect(repair([...body, box(-9, 7, 37, 5, 2, 2)])).toBe(cuts);
    expect(repair([...body, box(-7, 6, 32, 9, 2, 1)])).toBe(cuts);
    expect(
      repair([...core, shoulder, box(-12, 5, 32, 2, 9, 3, M.Helmet)]),
    ).toBe(cuts);
  });

  it('requires an unambiguous path from the crossed knuckle to one shoulder', () => {
    const distal = (section: S, y: number): ISectionCut => ({
      ...arm,
      section,
      plane: { point: [-6.8, y, 0], normal: [0, 1, 0] },
      clipBounds: true,
      bounds: { lo: [-10, -4, 0], hi: [-6.8, 15, 30] },
    });
    const row: ISectionCut[] = [
      {
        ...arm,
        section: S.LEFT_TORSO,
        plane: { point: [-3, 0, 0], normal: [-1, 0, 0] },
      },
      { ...arm, plane: { point: [-6.8, 0, 0], normal: [-1, 0, 0] } },
      distal(S.LEFT_FOREARM, 5),
      distal(S.LEFT_HAND, 9),
    ];
    // An open underside crosses both the shoulder and elbow planes.
    const upper = box(-7.4, 3.8, 20, 4, 5.2, 3);
    const chain = [
      box(0, -1, 20, 10, 6, 8),
      box(0, 0, 24.25, 2, 3, 1.5, M.Eye),
      box(-5.5, 0, 20, 3, 4, 4),
      { ...upper, indices: upper.indices.slice(0, -6) },
      box(-5, 9, 20, 6, 6.8, 2.5),
    ];
    const fist = box(-1.2, 12.8, 20, 3.8, 3, 2, M.Helmet);
    const run = (...end: Body) =>
      clearArmShards([...chain, ...end], row, C.BIPED);
    const fit = run(fist);
    expect(fit.every((c) => c.mode === Mode.REMOVE_SHELLS)).toBe(true);
    for (const [i, cut] of fit.entries())
      expect(damage([...chain, fist], fit, cut.section)).toHaveLength(i + 2);
    expect(run({ ...fist, material: M.Glint })).toBe(row);
    expect(run(fist, { ...box(-1, 12, 15, 2, 2, 10), group: G.Lower })).toBe(
      row,
    );
    expect(run(fist, box(0, 13, 25, 2, 2, 1))).toBe(row);
    // Never overwrite the separate cut for a registered attachment, or
    // broaden a side that a prior pass explicitly bounded at the nose.
    const retained = [...row, { ...row[0], mode: Mode.REMOVE_SHELLS }];
    expect(clearArmShards([...chain, fist], retained, C.BIPED)).toBe(retained);
    const bounded = [
      {
        ...row[0],
        clipBounds: true,
        bounds: { lo: [-10, -4, 0], hi: [10, 3, 30] },
      },
      ...row.slice(1),
    ] as const;
    expect(clearArmShards([...chain, fist], bounded, C.BIPED)).toBe(bounded);
  });

  it('keeps the shoulder on gun-arm loss and rejects ambiguous supports', () => {
    const side: ISectionCut = {
      ...arm,
      section: S.LEFT_TORSO,
      plane: torso.plane,
    };
    const elbow: ISectionCut = {
      ...arm,
      section: S.LEFT_FOREARM,
      plane: { point: [-12, 7, 0], normal: [0, 1, 0] },
      bounds: { lo: [-17, -5, 22], hi: [-12, 12, 39] },
      clipBounds: true,
    };
    const row = [side, arm, elbow];
    const chain = [
      box(0, 0, 30, 14, 10, 16),
      box(0, 0, 38, 2, 3, 2, M.Eye),
      box(-10, 0, 34, 8, 6, 6, M.Trim),
      box(-14, 0, 30, 5, 4, 5, M.Frame),
    ];
    const barrel = box(-14, 6, 27, 6, 12, 5, M.Weapon);
    const model = [...chain, barrel];
    const fit = clearArmShards(model, row, C.BIPED);
    expect(fit[0]).toBe(side);
    expect(fit.slice(1).map((c) => c.mode)).toEqual([
      Mode.REMOVE_SHELLS,
      Mode.REMOVE_SHELLS,
    ]);
    expect(damage(model, fit, S.LEFT_UPPER_ARM).map((s) => s.material)).toEqual(
      [M.Armor, M.Eye, M.Trim],
    );
    expect(damage(model, fit, S.LEFT_FOREARM).map((s) => s.material)).toEqual([
      M.Armor,
      M.Eye,
      M.Trim,
      M.Frame,
    ]);
    const brace = { ...box(-14, 9, 21, 3, 3, 10), group: G.Lower };
    expect(clearArmShards([...model, brace], row, C.BIPED)).toBe(row);
    expect(
      clearArmShards(
        [...chain, { ...barrel, material: M.Helmet }],
        row,
        C.BIPED,
      ),
    ).toBe(row);
    expect(
      clearArmShards([...model, box(-10, 4, 26, 8, 4, 3)], row, C.BIPED),
    ).toBe(row);
  });

  itWithModels(
    'removes both Tundra Wolf gun arms at their artist seams without detached cuffs',
    async () => {
      const pick = await pickBiped('tundra-wolf-2');
      expect(pick.asset.id).toBe('tundra-wolf-4');
      for (const level of [pick.studio, pick.board]) {
        const surfaces = level.strip.surfaces;
        const fitted = priorCuts(pick, level);
        const fixed = clearArmShards(surfaces, fitted, C.BIPED);
        const source = stripMesh(surfaces, G.Upper);
        for (const [sign, upper, elbow, gunParts] of [
          [-1, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, 1],
          [1, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM, 3],
        ] as const) {
          for (const section of [upper, elbow]) {
            const after = stripMesh(damage(surfaces, fixed, section), G.Upper);
            expect(source.shells.length - after.shells.length).toBe(
              gunParts + Number(section === upper),
            );
            const flank = after.shells.filter(
              (s) => (sign < 0 ? -s.lo[0] : s.hi[0]) > 15,
            );
            expect(
              flank.map((s) => (s.hi[2] > 44 ? 'shoulder' : 'elbow')),
            ).toEqual(section === upper ? ['shoulder'] : ['shoulder', 'elbow']);
            const contacts = new ShellContacts(after);
            for (const s of flank)
              expect(contacts.neighbors(s.id).length).toBeGreaterThan(0);
          }
        }
      }
    },
    90000,
  );

  for (const [id, print] of [
    ['bruin-unknown', 'bruin-standard'],
    ['ostscout-ott-7j', 'ostscout-mid-jump'],
  ])
    itWithModels(
      `keeps the real ${print} arm chain connected after every loss in both detail levels`,
      async () => {
        const pick = await pickBiped(id);
        expect(pick.asset.id).toBe(print);
        const g = pick.geometry;
        for (const level of [pick.studio, pick.board]) {
          const surfaces = level.strip.surfaces;
          const digest = surfaceDigest(surfaces);
          const fitted = priorCuts(pick, level);
          const corrected = clearArmShards(
            surfaces,
            fitted,
            g.configuration,
            level.paired,
          );
          expect(surfaceDigest(surfaces)).toBe(digest);
          for (const c of fitted) {
            if (
              [
                S.HEAD,
                S.LEFT_THIGH,
                S.RIGHT_THIGH,
                S.LEFT_SHIN,
                S.RIGHT_SHIN,
                S.LEFT_FOOT,
                S.RIGHT_FOOT,
              ].includes(c.section)
            ) {
              expect(corrected).toContain(c);
              continue;
            }
            const after = damage(surfaces, corrected, c.section);
            const mesh = stripMesh(after, c.group);
            if (g.rigid) {
              // The intact jumping pose, exhaust and feet are one welded shell.
              expect(mesh.shells).toHaveLength(1);
            } else {
              const sign = c.section.startsWith('left-') ? -1 : 1;
              if (c.section === S.LEFT_TORSO || c.section === S.RIGHT_TORSO) {
                // An attached shelf beyond the Bruin's nose still sticks
                // out after torso loss even when the seam itself is closed.
                const wall = sign * c.plane.point[0];
                for (const s of mesh.shells)
                  expect(sign * (sign < 0 ? s.lo[0] : s.hi[0])).toBeLessThan(
                    wall + 1e-4,
                  );
              }
              const support = new ShellContacts(mesh);
              const loose = mesh.shells.filter(
                (s) =>
                  (sign < 0 ? -s.hi[0] : s.lo[0]) > 15 &&
                  !support.neighbors(s.id).length,
              );
              expect(loose.map((s) => s.triangles.length)).toEqual([]);
              expect(
                surfaceDigest(after.filter((s) => s.group === G.Lower)),
              ).toBe(
                surfaceDigest(surfaces.filter((s) => s.group === G.Lower)),
              );
            }
          }
        }
      },
      90000,
    );

  itWithModels(
    'follows the standing Cossack fist across the centerline and keeps the shoulder on forearm loss',
    async () => {
      const pick = await pickBiped('cossack-c-sk1');
      expect(pick.asset.id).toBe('cossack-standing');
      for (const { strip } of [pick.studio, pick.board]) {
        const surfaces = strip.surfaces;
        const digest = surfaceDigest(surfaces);
        const source = stripMesh(surfaces, G.Upper);
        const refined = refineGalleryCuts(
          surfaces,
          pick.geometry,
          fitGalleryCuts(surfaces, pick.geometry),
        );
        const fixed = clearArmShards(surfaces, refined, C.BIPED);
        for (const [section, removed] of [
          [S.LEFT_HAND, 18],
          [S.LEFT_FOREARM, 26],
          [S.LEFT_UPPER_ARM, 28],
          [S.LEFT_TORSO, 34],
        ] as const) {
          expect(fixed.find((c) => c.section === section)?.mode).toBe(
            Mode.REMOVE_SHELLS,
          );
          const after = damage(surfaces, fixed, section);
          const mesh = stripMesh(after, G.Upper);
          const count = source.shells.length - mesh.shells.length;
          expect(count).toBe(removed);
          const contacts = new ShellContacts(mesh);
          const reached = new Set([0]);
          for (const id of reached)
            for (const other of contacts.neighbors(id)) reached.add(other);
          expect(reached.size).toBe(mesh.shells.length);
          expect(mesh.shells.some((s) => s.lo[1] > 18 && s.hi[0] > 0)).toBe(
            false,
          );
          for (const group of [G.Lower, M.Eye] as const) {
            const part = (body: Body) =>
              body.filter((s) =>
                group === G.Lower ? s.group === group : s.material === group,
              );
            expect(surfaceDigest(part(after))).toBe(
              surfaceDigest(part(surfaces)),
            );
          }
        }
        expect(surfaceDigest(surfaces)).toBe(digest);
        // A second support from the pelvis makes this ownership ambiguous.
        const brace = { ...box(-1, 22, 30, 2, 2, 16), group: G.Lower };
        expect(clearArmShards([...surfaces, brace], refined, C.BIPED)).toBe(
          refined,
        );
      }
    },
    90000,
  );
});
