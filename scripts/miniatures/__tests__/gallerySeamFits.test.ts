/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { refineGalleryCuts } from '../gallery/cuts';
import { retryNeckSeam, retryOpenCut } from '../gallery/cutsSeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';

const box = { lo: [-30, -15, 0], hi: [30, 15, 100] } as const;
const torso: ISectionCut = {
  section: S.LEFT_TORSO,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [-8, 0, 0], normal: [-1, 0, 0] },
};
const flank: ISectionCut = {
  ...torso,
  clipBounds: true,
  bounds: { lo: [-30, -15, 45], hi: [0, 15, 100] },
};

// A separate open detail crosses the indicated cut wall. All other walls
// intersect a closed box, so moving the wrong plane cannot fix this seam.
function bodyWithDetail(vertices: number[]): IMiniatureSurface[] {
  const mesh = new BoxGeometry(60, 30, 100).translate(0, 0, 50).toNonIndexed();
  const hull: IMiniatureSurface = {
    group: G.Upper,
    material: M.Armor,
    positions: new Float32Array(mesh.getAttribute('position').array),
    normals: new Float32Array(mesh.getAttribute('normal').array),
    indices: Uint32Array.from(
      { length: mesh.getAttribute('position').count },
      (_, i) => i,
    ),
  };
  return [
    hull,
    {
      ...hull,
      material: M.Trim,
      positions: new Float32Array(vertices),
      normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2]),
    },
  ];
}

const withDetail = (vertices: number[]) =>
  createSectionGeometryCheck(bodyWithDetail(vertices));

it('raises an internal torso floor without changing the primary plane', () => {
  const check = withDetail([-19, 3, 44.94, -18, 3, 45.06, -17, 3, 44.94]);
  expect(check(flank)).toEqual([expect.stringMatching(/^cut-open:/)]);
  const fit = retryOpenCut(flank, 1, box, [flank], check);
  expect(check(fit)).toEqual([]);
  expect(fit).toEqual({
    ...flank,
    bounds: { lo: [-30, -15, 45.125], hi: [0, 15, 100] },
  });
});

it('can lift an upright neck while preserving half the measured visor clearance', () => {
  const head: ISectionCut = {
    ...flank,
    section: S.HEAD,
    plane: { point: [0, 0, 60], normal: [0, 0, 1] },
    bounds: { lo: [-8, -15, 50], hi: [8, 15, 100] },
  };
  const check = withDetail([-2, 3, 58.5, 0, 3, 61.5, 2, 3, 58.5]);
  expect(check(head)).toEqual([expect.stringMatching(/^cut-open:/)]);
  const fit = retryOpenCut(head, 1, box, [head], check, 66);
  expect(check(fit)).toEqual([]);
  expect(fit).toEqual({
    ...head,
    plane: { ...head.plane, point: [0, 0, 63] },
  });
  // Leave at least two percent of total height under the visor. Do not
  // infer its location from the head box when the glass is absent.
  expect(retryOpenCut(head, 1, box, [head], check, 63.8)).toBe(head);
  expect(retryOpenCut(head, 1, box, [head], check)).toBe(head);
});

it.each([0.6, 1.5])(
  'finds the nearest clear neck below a %f deep opening',
  (depth) => {
    const head: ISectionCut = {
      ...flank,
      section: S.HEAD,
      plane: { point: [0, 0, 60], normal: [0, 0, 1] },
      bounds: { lo: [-8, -15, 56], hi: [8, 15, 100] },
    };
    const check = withDetail([-2, 3, 60 - depth, 0, 3, 64, 2, 3, 60 - depth]);
    expect(check(head)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const fit = retryNeckSeam(head, 1, check);
    expect(check(fit)).toEqual([]);
    expect(fit).toEqual({
      ...head,
      plane: { ...head.plane, point: [0, 0, depth < 1 ? 59.375 : 58.375] },
    });
    expect(retryNeckSeam(fit, 1, check)).toBe(fit);
    const shallow = {
      ...head,
      bounds: { lo: [-8, -15, 58.5] as const, hi: box.hi },
    };
    expect(retryNeckSeam(shallow, 1, check)).toBe(shallow);
  },
);

it('never reopens a valid cut or relaxes another head check', () => {
  const head: ISectionCut = {
    ...flank,
    section: S.HEAD,
    plane: { point: [0, 0, 60], normal: [0, 0, 1] },
  };
  const open = ['cut-open:head@2'];
  for (const other of [
    { ...head, section: S.LEFT_FOREARM },
    { ...head, clipBounds: false },
    { ...head, mode: SectionCutMode.REMOVE_SHELLS },
    { ...head, plane: { point: [0, 1, 60], normal: [0, 1, 0] } as const },
  ]) {
    expect(retryNeckSeam(other, 1, (c) => (c === other ? open : []))).toBe(
      other,
    );
  }
  for (const issues of [[], [...open, 'cut-visor:head'], ['cut-empty:head']]) {
    expect(retryNeckSeam(head, 1, (c) => (c === head ? issues : []))).toBe(
      head,
    );
  }
  expect(
    retryNeckSeam(head, 1, (c) => (c === head ? open : ['cut-visor:head'])),
  ).toBe(head);
});

it('uses the lower neck only after the earlier gallery fits fail on a measured visor', () => {
  const head: ISectionCut = {
    ...flank,
    section: S.HEAD,
    plane: { point: [0, 0, 60], normal: [0, 0, 1] },
    bounds: { lo: [-8, -15, 56], hi: [8, 15, 100] },
  };
  const [hull, detail] = bodyWithDetail([-2, 3, 58.5, 0, 3, 64, 2, 3, 58.5]);
  const bare = [hull, detail, { ...hull, group: G.Lower }];
  const eye = {
    ...detail,
    material: M.Eye,
    positions: new Float32Array([-1, 5, 63, 0, 5, 64, 1, 5, 63]),
  };
  const geometry = {
    configuration: C.BIPED,
    waist: 50,
    rigid: false,
    cockpit: [0, 5, 63, 4, -4] as const,
    sections: [S.HEAD],
  };
  expect(refineGalleryCuts(bare, geometry, [head])[0]).toBe(head);
  const body = [...bare, eye];
  const check = createSectionGeometryCheck(body);
  expect(check(head)).toEqual([expect.stringMatching(/^cut-open:/)]);
  const [fit] = refineGalleryCuts(body, geometry, [head]);
  expect(check(fit)).toEqual([]);
  expect(fit.plane.point[2]).toBe(58.375);
  expect(refineGalleryCuts(body, geometry, [fit])[0]).toBe(fit);
});

it.each([-1, 1])('narrows only the inner forearm wall on side %i', (side) => {
  const arm: ISectionCut = {
    ...flank,
    section: side < 0 ? S.LEFT_FOREARM : S.RIGHT_FOREARM,
    plane: { point: [15 * side, 2, 0], normal: [0, 1, 0] },
    bounds: {
      lo: [side < 0 ? -30 : 15, -15, 0],
      hi: [side < 0 ? -15 : 30, 15, 100],
    },
  };
  const check = withDetail([
    14.25 * side,
    8,
    49,
    15 * side,
    8,
    51,
    15.75 * side,
    8,
    49,
  ]);
  expect(check(arm)).toEqual([expect.stringMatching(/^cut-open:/)]);
  const fit = retryOpenCut(arm, 1, box, [arm], check);
  expect(check(fit)).toEqual([]);
  expect(fit).toEqual({
    ...arm,
    bounds: {
      lo: [side < 0 ? -30 : 16, -15, 0],
      hi: [side < 0 ? -16 : 30, 15, 100],
    },
  });
});

it('allows a longer torso retry only with sufficient joint clearance', () => {
  const check = withDetail([-9.25, 3, 49, -5.75, 3, 51, -9.25, 3, 53]);
  expect(check(torso)).toEqual([expect.stringMatching(/^cut-open:/)]);
  const fit = retryOpenCut(torso, 1, box, [torso], check);
  expect(check(fit)).toEqual([]);
  expect(fit.plane.point).toEqual([-9.375, 0, 0]);
  const shoulder: ISectionCut = {
    ...torso,
    section: S.LEFT_UPPER_ARM,
    plane: { ...torso.plane, point: [-13, 0, 0] },
  };
  expect(retryOpenCut(torso, 1, box, [torso, shoulder], check)).toBe(torso);
});

it('fits a narrow tilted torso corridor without crossing the shoulder margin at either end', () => {
  const [hull, back] = bodyWithDetail([
    -8.52, -12, 49, -5.75, -12, 51, -8.52, -12, 53,
  ]);
  const [, front] = bodyWithDetail([-10, 12, 49, -8.48, 12, 51, -10, 12, 53]);
  const check = createSectionGeometryCheck([hull, back, front]);
  expect(check(torso)).toEqual([expect.stringMatching(/^cut-open:/)]);
  const fit = retryOpenCut(torso, 1, box, [torso], check);
  expect(check(fit)).toEqual([]);
  expect(fit.bounds).toEqual(box);
  expect(fit.clipBounds).toBe(true);
  expect(fit.plane.point).toEqual([-8.5, 0, 0]);
  expect(fit.plane.normal[1]).toBeCloseTo(0.003 / Math.hypot(1, 0.003), 10);
  expect(Math.hypot(...fit.plane.normal)).toBeCloseTo(1, 10);
  // The center shift fits within 20% of this gap, but the rear edge
  // of the tilted cut would consume too much of the shoulder.
  const shoulder: ISectionCut = {
    ...torso,
    section: S.LEFT_UPPER_ARM,
    plane: { ...torso.plane, point: [-10.6, 0, 0] },
  };
  expect(retryOpenCut(torso, 1, box, [torso, shoulder], check)).toBe(torso);
});

it('keeps dormant, tiny, or unsafe bounds unchanged and preserves unresolved issues', () => {
  for (const cut of [
    { ...flank, clipBounds: false },
    { ...flank, bounds: box },
    { ...flank, bounds: { lo: [-30, -15, 99] as const, hi: box.hi } },
  ]) {
    const check = (trial: ISectionCut) =>
      trial.bounds === cut.bounds ? ['cut-open:left-torso@1'] : [];
    expect(retryOpenCut(cut, 1, box, [cut], check)).toBe(cut);
  }
  const unsafe = (trial: ISectionCut) =>
    trial.bounds === flank.bounds
      ? ['cut-open:left-torso@1']
      : ['cut-visor:left-torso'];
  expect(retryOpenCut(flank, 1, box, [flank], unsafe)).toBe(flank);
});
