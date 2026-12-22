/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { retryReach } from '../gallery/cutsReach';
import {
  createSectionGeometryCheck,
  closedCascade,
} from '../gallery/verifySections';

/** A slanted panel crosses the inner wall just beyond the wrist. The
 * combined wrist and elbow cut can clip the newly capped wall again. */
function fixture(sign: number, down: boolean) {
  const group = G.Upper;
  function panel(shape: BoxGeometry, slope = 0): IMiniatureSurface {
    const geo = shape.toNonIndexed();
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i),
        z = sign * (p.getZ(i) - 10);
      const x = sign * (p.getX(i) + slope * (y - 4.0003));
      p.setXYZ(i, x, down ? z : y, 10 + (down ? -y : z));
    }
    geo.computeVertexNormals();
    return {
      group,
      material: M.Armor,
      positions: new Float32Array(p.array),
      normals: new Float32Array(geo.getAttribute('normal').array),
      indices: Uint32Array.from({ length: p.count }, (_, i) => i),
    };
  }
  const body = [
    panel(new BoxGeometry(8, 12, 3).translate(4, 0, 4)),
    panel(new BoxGeometry(4, 10, 6).translate(7, 1, 10), 0.01),
  ];
  const left = sign < 0;
  const mode = Mode.CLIP_AND_CAP;
  const shoulder = (section: S, x: number): ISectionCut => ({
    section,
    group,
    mode,
    plane: { point: [sign * x, 0, 0], normal: [sign, 0, 0] },
  });
  const joint = (section: S, y: number): ISectionCut => ({
    section,
    group,
    mode,
    clipBounds: true,
    bounds: { lo: [left ? -12 : 5, -10, 0], hi: [left ? -5 : 12, 10, 20] },
    plane: {
      point: down ? [sign * 5, 0, 10 - y] : [sign * 5, y, 0],
      normal: down ? [0, 0, -1] : [0, 1, 0],
    },
  });
  const torso = shoulder(left ? S.LEFT_TORSO : S.RIGHT_TORSO, 3);
  const arm = shoulder(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM, 5);
  const forearm = joint(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM, 1);
  const hand = joint(left ? S.LEFT_HAND : S.RIGHT_HAND, 4);
  const check = createSectionGeometryCheck(body);
  return { body, torso, arm, forearm, hand, check };
}
it.each([
  [-1, false],
  [1, false],
  [-1, true],
  [1, true],
] as const)(
  'closes the nested wrist on side %s, downward %s without changing the forearm stump',
  (sign, down) => {
    const { body, torso, arm, forearm, hand, check } = fixture(sign, down);
    const cuts = [torso, arm, forearm, hand];
    const before = surfaceDigest(body);
    expect(cuts.flatMap(check)).toEqual([]);
    expect(closedCascade(body, cuts, forearm)).toBe(false);
    const fixed = retryReach(body, torso, arm, forearm, hand, check);
    expect(fixed).toBeDefined();
    const [shoulder, elbow, wrist] = fixed!;
    expect(shoulder).toBe(arm);
    expect(elbow).toBe(forearm);
    expect(wrist.plane).toEqual(hand.plane);
    const edge = sign < 0 ? 'hi' : 'lo';
    const shift = sign * (wrist.bounds![edge][0] - hand.bounds![edge][0]);
    expect(shift).toBeGreaterThan(0);
    expect(shift).toBeLessThanOrEqual(0.002);
    const row = [torso, ...fixed!];
    expect(row.flatMap(check)).toEqual([]);
    for (const c of row) expect(closedCascade(body, row, c)).toBe(true);
    const single = segmentBodySurfaces(body, [forearm.section], row);
    const all = segmentBodySurfaces(body, [forearm.section, hand.section], row);
    expect(all.removedTriangles).toBe(single.removedTriangles);
    expect(surfaceDigest(all.surfaces)).toBe(surfaceDigest(single.surfaces));
    expect(surfaceDigest(body)).toBe(before);
    expect(retryReach(body, torso, arm, forearm, wrist, check)).toBeUndefined();
  },
);
it('does not adopt an unverified wrist or move an already distinct wall', () => {
  const { body, torso, arm, forearm, hand, check } = fixture(1, false);
  const guarded = (c: ISectionCut) =>
    c !== hand && c.section === hand.section
      ? ['cut-visor:right-hand']
      : check(c);
  expect(retryReach(body, torso, arm, forearm, hand, guarded)).toBeUndefined();
  const narrow = {
    ...hand,
    bounds: { ...hand.bounds!, lo: [5.00001, -10, 0] as FrameVec3 },
  };
  expect(retryReach(body, torso, arm, forearm, narrow, check)).toBeUndefined();
});

/** The shoulder has a separate guard, the forearm has a rear weight, and
 * a knuckle sits inside the shoulder line. Only the shoulder touches the hull. */
function bent(sign: number) {
  const group = G.Upper;
  const box = (
    at: FrameVec3,
    size: FrameVec3,
    open = false,
  ): IMiniatureSurface => {
    const shape = new BoxGeometry(...size).translate(...at).toNonIndexed();
    const count = shape.getAttribute('position').count - (open ? 6 : 0);
    return {
      group,
      material: M.Armor,
      positions: new Float32Array(shape.getAttribute('position').array).slice(
        0,
        count * 3,
      ),
      normals: new Float32Array(shape.getAttribute('normal').array).slice(
        0,
        count * 3,
      ),
      indices: Uint32Array.from({ length: count }, (_, i) => i),
    };
  };
  const trunk = box([0, 0, 10], [8, 6, 8]);
  const upper = box([sign * 6.5, -2, 11], [6, 4, 6]);
  const plate = box([sign * 8, -3, 14], [1.5, 2, 2]);
  const limb = box([sign * 9, 2.5, 8.5], [4, 11, 3], true);
  const heel = box([sign * 10.3, -3.5, 8.5], [1.4, 3, 2]);
  const palm = box([sign * 8.25, 8.5, 8.5], [3.5, 3.5, 2]);
  const tip = box([sign * 5.8, 10, 8.5], [2, 2, 1]);
  const body = [trunk, upper, plate, limb, heel, palm, tip];
  const left = sign < 0;
  const torso: ISectionCut = {
    section: left ? S.LEFT_TORSO : S.RIGHT_TORSO,
    group,
    mode: Mode.CLIP_AND_CAP,
    plane: { point: [sign * 3, 0, 0], normal: [sign, 0, 0] },
  };
  const arm: ISectionCut = {
    section: left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM,
    group,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [sign * 6, 0, 0], normal: [sign, 0, 0] },
  };
  const joint = (section: S, y: number): ISectionCut => ({
    section,
    group,
    mode: Mode.CLIP_AND_CAP,
    clipBounds: true,
    plane: { point: [sign * 6, y, 0], normal: [0, 1, 0] },
    bounds: { lo: [left ? -11 : 6, -5, 6], hi: [left ? -6 : 11, 11, 15] },
  });
  const forearm = joint(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM, 3);
  const hand = joint(left ? S.LEFT_HAND : S.RIGHT_HAND, 9.5);
  return { box, body, torso, arm, forearm, hand };
}
it.each([-1, 1])(
  'keeps the shoulder guard while taking the whole rear weight and bent fingers on side %s',
  (sign) => {
    const { body, torso, arm, forearm, hand } = bent(sign);
    const check = createSectionGeometryCheck(body);
    expect(check(forearm)).toEqual([expect.stringMatching(/^cut-open:/)]);
    expect([torso, arm, hand].flatMap(check)).toEqual([]);
    const fixed = retryReach(body, torso, arm, forearm, hand, check);
    expect(fixed).toBeDefined();
    for (const [i, cut] of fixed!.entries()) {
      expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
      expect(check(cut)).toEqual([]);
      const result = segmentBodySurfaces(body, [cut.section], [cut]);
      expect(surfaceDigest(result.surfaces)).toBe(
        surfaceDigest(body.slice(0, [1, 3, 5][i])),
      );
      expect(closedCascade(body, fixed!, cut)).toBe(true);
    }
    expect(closedCascade(body, [torso, ...fixed!], torso)).toBe(true);
  },
);
it('rejects a second attachment, a loose rear weight or contact with a leg', () => {
  const { box, body, torso, arm, forearm, hand } = bent(1);
  const chest = box([3.8, 8.5, 8.7], [6, 2, 1.5]);
  const dangling = box([9.5, -7, 8.5], [1, 1, 1]);
  const leg = { ...box([5.5, 10, 7.9], [1.5, 1.5, 1.4]), group: G.Lower };
  for (const extra of [chest, dangling, leg]) {
    const extended = [...body, extra];
    expect(
      retryReach(
        extended,
        torso,
        arm,
        forearm,
        hand,
        createSectionGeometryCheck(extended),
      ),
    ).toBeUndefined();
  }
});

it('uses the free shoulder margin to close both walls of the elbow without moving the wrist', () => {
  const {
    body: [hull],
    torso,
    arm,
    forearm,
    hand,
  } = fixture(1, false);
  const detail = (points: number[]): IMiniatureSurface => ({
    ...hull,
    material: M.Trim,
    positions: new Float32Array(points),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  });
  // One open edge crosses the inner side wall, the other the elbow plane.
  // Moving either one in isolation cannot close the result.
  const body = [
    hull,
    detail([4.84, 2, 4, 4.92, 3, 4, 5.1, 2, 4]),
    detail([6, 0.84, 4, 7, 0.94, 4, 6, 1.1, 4]),
  ];
  const check = createSectionGeometryCheck(body);
  const shoulder = (x: number): ISectionCut => ({
    ...arm,
    plane: { point: [x, 0, 0], normal: [1, 0, 0] },
  });
  const parent = shoulder(4.75);
  expect(check(forearm)).toEqual([expect.stringMatching(/^cut-open:/)]);
  expect([torso, parent, hand].flatMap(check)).toEqual([]);
  const fixed = retryReach(body, torso, parent, forearm, hand, check);
  expect(fixed).toBeDefined();
  const [upper, elbow, wrist] = fixed!;
  expect(upper).toBe(parent);
  expect(wrist).toBe(hand);
  expect(elbow.mode).toBe(Mode.CLIP_AND_CAP);
  expect(elbow.bounds!.lo[0]).toBeGreaterThan(parent.plane.point[0]);
  expect(elbow.bounds!.lo[0]).toBeLessThan(5);
  expect(elbow.plane.point[1]).toBeLessThan(forearm.plane.point[1]);
  expect(check({ ...forearm, bounds: elbow.bounds })).not.toEqual([]);
  expect(check({ ...forearm, plane: elbow.plane })).not.toEqual([]);
  const cuts = [torso, ...fixed!];
  expect(cuts.flatMap(check)).toEqual([]);
  for (const root of cuts) expect(closedCascade(body, cuts, root)).toBe(true);
  for (const root of [upper, elbow]) {
    const stump = segmentBodySurfaces(body, [root.section], cuts);
    const combined = segmentBodySurfaces(
      body,
      [root.section, elbow.section, wrist.section],
      cuts,
    );
    expect(surfaceDigest(combined.surfaces)).toBe(
      surfaceDigest(stump.surfaces),
    );
  }
  expect(retryReach(body, torso, arm, forearm, hand, check)).toBeUndefined();
  expect(
    retryReach(body, torso, shoulder(3.9), forearm, hand, check),
  ).toBeUndefined();
});
