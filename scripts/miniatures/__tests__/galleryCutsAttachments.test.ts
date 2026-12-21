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
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { registerTorsoAttachments } from '../gallery/cutsAttachments';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const box = (
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
  material = M.Armor,
): IMiniatureSurface => {
  const geometry = new BoxGeometry(w, d, h).translate(x, y, z);
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
    indices: Uint32Array.from(geometry.getIndex()!.array),
  };
};

const torso = box(0, 0, 30, 23, 14, 20);
const glass = box(0, 7, 38, 4, 1, 2, M.Eye);
const head: ISectionCut = {
  group: G.Upper,
  section: S.HEAD,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [0, 0, 35], normal: [0, 0, 1] },
  clipBounds: true,
  bounds: { lo: [-4, -12, 34], hi: [4, 12, 55] },
};
const flank = (sign: number): ISectionCut => ({
  group: G.Upper,
  section: sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [sign * 7, 0, 0], normal: [sign, 0, 0] },
});
const cuts = [head, flank(-1), flank(1)];
const root = (sign: number): IRemoval => ({
  location: sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
  kind: 'shell',
  rear: false,
  center: [sign * 10, 4, 43],
  width: 6,
  height: 7,
  openings: 6,
  reach: 1,
  removedTriangles: 12,
  capTriangles: 0,
});
const housing = (sign: number, material = M.Trim) =>
  box(sign * 10, -2, 43, 10, 12, 10, material);
const left = housing(-1),
  right = housing(1);
const fix = (body: readonly IMiniatureSurface[], paired: readonly IRemoval[]) =>
  registerTorsoAttachments(body, cuts, paired, C.BIPED);
const corners = (s: IMiniatureSurface) =>
  Array.from(s.indices, (v) => [
    ...s.positions.slice(3 * v, 3 * v + 3),
    ...s.normals.slice(3 * v, 3 * v + 3),
  ]);

describe('damage on a shoulder installation', () => {
  it('clears the inboard lip of an integral gun plate without taking a central mounting patch', () => {
    // The plate and center hull share an edge at x = 10. Cutting at the
    // collar edge (x = 7) leaves a quarter-unit fin above the hull.
    const hull = box(0, 0, 30, 20, 6, 14);
    const plate = box(8.375, 0, 40, 3.25, 6, 6, M.Trim);
    const body = [hull, glass, plate];
    const gun: IRemoval = {
      ...root(1),
      center: [8, 3, 39],
      width: 2,
      height: 2,
      openings: undefined,
      axis: {
        width: 2,
        height: 2,
        reach: 1,
        frame: {
          origin: [8, 4, 39],
          forward: [0, 1, 0],
          up: [0, 0, 1],
          scale: 1,
        },
      },
    };
    const selected = fix(body, [gun]);
    const after = segmentBodySurfaces(body, [S.RIGHT_TORSO], selected);
    expect(after.surfaces.some((s) => s.material === M.Trim)).toBe(false);
    expect(
      selected.find((c) => c.section === S.RIGHT_TORSO)!.plane.point[0],
    ).toBeCloseTo(6.75, 2);
    expect(
      fix(body, [
        gun,
        { ...gun, location: L.CENTER_TORSO, center: [5.9, 3, 33] },
      ]),
    ).toEqual(cuts);
    expect(fix(body, [{ ...gun, rear: true }])).toEqual(cuts);
    expect(fix(body, [{ ...gun, axis: undefined }])).toEqual(cuts);
    expect(fix(body, [{ ...gun, center: [8, 2, 39] }])).toEqual(cuts);
  });
  for (const { referenceId, print, onRail } of [
    {
      referenceId: 'tundra-wolf-2',
      print: 'tundra-wolf-4',
      // A narrow band on the inner wall of the left gun carries eye paint.
      // Trim the flat shelf outside the glass as well as the barrel and heel.
      onRail: (x: number, y: number, z: number) =>
        (x >= 3.05 && (z > 47.6 || (y < -8 && z > 46.5))) ||
        (x >= 4.35 && z > 47.17),
    },
    {
      referenceId: 'blackjack-bj2-o',
      print: 'blackjack-bj2-oa',
      // The integral bearing projects above the center hull. Both inner
      // walls are outside the helmet, at x = -6.311 and x = 6.455.
      onRail: (x: number, _y: number, z: number) =>
        x > 6.3 && x < 6.7 && z > 45.5,
    },
  ]) {
    itWithModels(
      `takes the whole ${print} shoulder plate on both meshes while preserving the painted visor`,
      async () => {
        const {
          jobs: [job],
          recipes,
          directory,
        } = readGalleryJobs([referenceId]);
        const rosters = new Map();
        for (const id of job.body.variantIds)
          rosters.set(id, await readGalleryRoster(id, C.BIPED));
        const pick = selectGalleryPrint(job, recipes, rosters, directory);
        expect(pick.asset.id).toBe(print);
        const { geometry } = pick;
        const rail = (body: readonly IMiniatureSurface[], sign: number) =>
          body.some(
            (s) =>
              s.group === G.Upper &&
              s.indices.some((v) => {
                const [x, y, z] = s.positions.subarray(3 * v, 3 * v + 3);
                return onRail(sign * x, y, z);
              }),
          );
        const eyes = (body: readonly IMiniatureSurface[]) =>
          body.filter((s) => s.material === M.Eye).map(corners);
        for (const { strip, paired } of [pick.studio, pick.board]) {
          const body = strip.surfaces;
          const seed = fitGalleryCuts(body, geometry);
          const collars = registerTorsoCollars(
            body,
            refineGalleryCuts(body, geometry, seed),
            paired,
            geometry.configuration,
          );
          const selected = registerTorsoAttachments(
            body,
            collars,
            paired,
            geometry.configuration,
          );
          if (referenceId === 'tundra-wolf-2') {
            // A separate insert just ahead of the shelf must stop the
            // bevel alone, even when it sits outside the original rail.
            const insert = box(-4.6, 15, 47.32, 0.1, 0.1, 0.1, M.Trim);
            const guarded = registerTorsoAttachments(
              [...body, insert],
              collars,
              paired,
              geometry.configuration,
            );
            expect(guarded).toEqual(
              selected.filter(
                (c) => c.section !== S.LEFT_TORSO || c.plane.normal[2] === 0,
              ),
            );
          }
          for (const sign of [-1, 1]) {
            const section = sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO;
            const omitted = sectionSubtree(section, geometry.configuration);
            const after = segmentBodySurfaces(body, omitted, selected).surfaces;
            expect(rail(body, sign)).toBe(true);
            expect(rail(after, sign)).toBe(false);
            expect(rail(after, -sign)).toBe(true);
            expect(eyes(after)).toEqual(eyes(body));
            // Intact paint can still be floating on a detached sliver.
            const mesh = stripMesh(after, G.Upper);
            const painted = mesh.shells.filter((s) =>
              s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
            );
            const hull = painted.find((s) => s.lo[0] < 0 && s.hi[0] > 0)!;
            const contacts = new ShellContacts(mesh);
            for (const s of painted)
              if (s !== hull)
                expect(contacts.neighbors(s.id)).toContain(hull.id);
            expect(
              countOpenSeams(
                body,
                after,
                selected.filter((c) => omitted.includes(c.section)),
              ),
            ).toBe(0);
          }
        }
      },
      90000,
    );
  }
  it.each([-1, 1])(
    'takes the entire housing of the mounted flank %i without moving its wall or trimming the other one',
    (sign) => {
      const body = [torso, glass, left, right];
      const selected = fix(body, [root(-1), root(1)]);
      const side = flank(sign);
      const after = segmentBodySurfaces(body, [side.section], selected);
      const visible = after.surfaces.filter((s) => s.material === M.Trim);
      expect(visible.reduce((n, s) => n + s.indices.length, 0)).toBe(36);
      expect(
        visible.every((s) =>
          s.positions.every((v, i) => i % 3 !== 0 || v * sign < 0),
        ),
      ).toBe(true);
      expect(selected).toContainEqual(side);
      expect(
        after.surfaces.filter((s) => s.material === M.Eye).map(corners),
      ).toEqual([corners(glass)]);
      expect(
        countOpenSeams(
          body,
          after.surfaces,
          selected.filter((c) => c.section === side.section),
        ),
      ).toBe(0);
    },
  );
  it('does not treat a central fitting, a neighboring plate, a protected housing or an unmatched ray as a side attachment', () => {
    const body = [torso, glass, left, right];
    const r = root(-1);
    for (const sample of [
      [],
      [{ ...r, rear: true }],
      [{ ...r, location: L.LEFT_ARM }],
      [{ ...r, center: [-10, 3, 43] as const }],
      [r, { ...r, location: L.CENTER_TORSO, center: [-6, 4, 43] as const }],
    ])
      expect(fix(body, sample)).toEqual(cuts);
    for (const piece of [
      box(-5, -2, 43, 12, 12, 10, M.Trim),
      housing(-1, M.Helmet),
      housing(-1, M.Glint),
    ])
      expect(fix([torso, glass, piece], [r])).toEqual(cuts);
  });
  it('removes a raised dorsal mast and its inset banner as a unit but keeps an unrelated aerial intact', () => {
    const mast = box(-7.6, -7.5, 44, 3, 9, 18, M.Trim);
    const banner = box(-7.7, -8, 44, 1.5, 7, 15, M.Trim);
    const fin = box(-3, -8, 43, 1, 2, 12, M.Weapon);
    const body = [torso, glass, mast, banner, fin];
    const selected = fix(body, []);
    const after = segmentBodySurfaces(body, [S.LEFT_TORSO], selected);
    expect(after.surfaces.some((s) => s.material === M.Trim)).toBe(false);
    expect(
      after.surfaces.filter((s) => s.material === M.Weapon).map(corners),
    ).toEqual([corners(fin)]);
  });
});
