/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionTreeForConfiguration,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
  type Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from '../gallery/types';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { createSectionGeometryCheck } from '../gallery/verifySections';

function block(
  group: G,
  material: M,
  [x, y, z]: Vec3,
  [w, d, h]: Vec3,
): IMiniatureSurface {
  // Several rows give the clipper genuine interior edges, including on
  // surfaces with different normals at a shared position.
  const mesh = new BoxGeometry(w, d, h, 4, 4, 6)
    .translate(x, y, z)
    .toNonIndexed();
  return {
    group,
    material,
    positions: new Float32Array(mesh.getAttribute('position').array),
    normals: new Float32Array(mesh.getAttribute('normal').array),
    indices: Uint32Array.from(
      { length: mesh.getAttribute('position').count },
      (_, i) => i,
    ),
  };
}

function profile(configuration: C, rigid = false): IGalleryGeometry {
  return {
    configuration,
    rigid,
    waist: 50,
    cockpit: [0, 15, 75, 6, -4],
    sections: sectionTreeForConfiguration(configuration).map((n) => n.id),
  };
}

const biped = [
  block(G.Lower, M.Frame, [0, 0, 45], [26, 16, 10]),
  block(G.Lower, M.Trim, [-10, 6, 22], [10, 10, 44]),
  block(G.Lower, M.Weapon, [10, -12, 22], [12, 10, 44]),
  block(G.Upper, M.Armor, [0, 0, 70], [34, 24, 40]),
  block(G.Upper, M.Helmet, [2, 10, 92], [14, 13, 16]),
  block(G.Upper, M.Eye, [2, 16, 92], [11, 3, 3]),
  block(G.Upper, M.Trim, [-25, 15, 68], [14, 42, 14]),
  block(G.Upper, M.Weapon, [24, 0, 58], [12, 15, 54]),
];

it('fits a raised neck to the remaining margin when a flank collar sits just under its edge', () => {
  const head = {
    section: S.HEAD,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    bounds: { lo: [-6, -20, 85] as const, hi: [10, 25, 100] as const },
    clipBounds: true,
    plane: { point: [0, 0, 86] as const, normal: [0, 0, 1] as const },
  };
  const flank = {
    section: S.LEFT_TORSO,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [-10, 0, 0] as const, normal: [-1, 0, 0] as const },
  };
  const root = {
    location: L.LEFT_TORSO,
    rear: false,
    kind: 'shell' as const,
    center: [-5.65, 12, 72] as const,
    width: 2,
    height: 2,
    removedTriangles: 20,
    capTriangles: 0,
  };
  const [neck, wall] = registerTorsoCollars(biped, [head, flank], [root]);
  expect(-wall.plane.point[0]).toBeLessThanOrEqual(5.15);
  expect(-wall.plane.point[0]).toBeGreaterThanOrEqual(4.75);
  expect(neck.bounds?.lo[0]).toBe(wall.plane.point[0]);
  for (const cut of [neck, wall])
    expect(createSectionGeometryCheck(biped)(cut)).toEqual([]);
  const conflict = { ...root, center: [-5.1, 12, 72] as const };
  expect(registerTorsoCollars(biped, [head, flank], [conflict])).toEqual([
    head,
    flank,
  ]);
});

it('keeps matched side guns behind a projecting cockpit on their own side of the torso cut', () => {
  const nose = [
    ...biped.filter((s) => s.material !== M.Eye),
    block(G.Upper, M.Eye, [0, 21, 63], [16, 2, 4]),
  ];
  const cuts = fitGalleryCuts(nose, profile(C.BIPED));
  const root = (x: number) => ({
    location: x < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
    center: [x, 12, 72] as const,
    kind: 'shell' as const,
    rear: false,
    width: 3,
    height: 3,
    removedTriangles: 20,
    capTriangles: 0,
  });
  const left = root(-9),
    right = root(8);
  const fixed = registerTorsoCollars(nose, cuts, [left, right]);
  for (const sign of [-1, 1]) {
    const id = sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO;
    const cut = fixed.find((c) => c.section === id)!;
    expect(cut).not.toBe(cuts.find((c) => c.section === id));
    expect(sign * cut.plane.point[0]).toBeGreaterThan(4);
    expect(sign * cut.plane.point[0]).toBeLessThan(8);
    expect(cut.bounds!.hi[1]).toBeLessThan(20);
    expect(createSectionGeometryCheck(nose)(cut)).toEqual([]);
  }
  expect(registerTorsoCollars(nose, cuts, [left])).toEqual(cuts);
  expect(registerTorsoCollars(nose, cuts, [left, root(2)])).toEqual(cuts);
  expect(
    registerTorsoCollars(nose, cuts, [left, { ...right, rear: true }]),
  ).toEqual(cuts);
  expect(
    registerTorsoCollars(nose, cuts, [left, { ...right, center: [8, 22, 72] }]),
  ).toEqual(cuts);
});

const digest = (s: readonly IMiniatureSurface[], group: G, material?: M) =>
  surfaceDigest(
    s.filter(
      (t) => t.group === group && (!material || t.material === material),
    ),
  );

function openFace(z: number, halfHeight: number, x = -10): IMiniatureSurface {
  return {
    group: G.Lower,
    material: M.Helmet,
    positions: new Float32Array([
      x - 1,
      -2,
      z - halfHeight,
      x,
      -2,
      z + halfHeight,
      x + 1,
      -2,
      z - halfHeight,
    ]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2]),
  };
}

describe('fitting section cuts to the actual presentation mesh', () => {
  it('closes a one-float endpoint mismatch at the original unbounded plane', () => {
    const geometry = profile(C.BIPED);
    const box = block(G.Upper, M.Armor, [0, 0, 0], [2, 2, 2]);
    // The rear paint panel uses the adjacent float32 coordinate.
    box.positions.forEach((value, i) => {
      if (i % 3 === 1 && box.normals[i] === -1)
        box.positions[i] = value + 2 ** -24;
    });
    const body = [
      box,
      block(G.Upper, M.Trim, [-3, 0, 0], [2, 4, 4]),
      block(G.Lower, M.Frame, [0, 0, -2], [2, 2, 2]),
    ];
    const torso = {
      section: S.RIGHT_TORSO,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0.17, 0, 0], normal: [1, 0, 0] },
    } as const;
    const check = createSectionGeometryCheck(body);
    expect(check(torso)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const [fixed] = refineGalleryCuts(body, geometry, [torso]);
    expect(check(fixed)).toEqual([]);
    expect(fixed).toEqual({
      ...torso,
      clipBounds: true,
      bounds: { lo: [-4, -2, -2], hi: [1, 2, 2] },
    });
  });

  it('repairs an open section locally, only after passing independent geometry checks', () => {
    const geometry = profile(C.BIPED);
    const cuts = fitGalleryCuts(biped, geometry);
    const shin = cuts.find((c) => c.section === S.LEFT_SHIN)!;
    const right = cuts.find((c) => c.section === S.RIGHT_SHIN)!;
    const z = shin.plane.point[2];
    const body = [...biped, openFace(z, 0.05)];
    const check = createSectionGeometryCheck(body);
    expect(check(shin)).toEqual([expect.stringMatching(/^cut-open:/)]);
    expect(check(right)).toEqual([]);
    const result = refineGalleryCuts(body, geometry, [shin, right]);
    expect(result).toHaveLength(2);
    expect(result[1]).toBe(right);
    expect(result[0]).toEqual({
      ...shin,
      plane: { ...shin.plane, point: [0, 0, expect.any(Number)] },
    });
    expect(check(result[0])).toEqual([]);
    expect(Math.abs(result[0].plane.point[2] - z)).toBeLessThanOrEqual(1);
    expect(shin.plane.point[2]).toBe(z);
    expect(refineGalleryCuts(body, geometry, [shin, right])).toEqual(result);
  });

  it('keeps an unrepairable seam and invalid cuts visible to review', () => {
    const geometry = profile(C.BIPED);
    const cuts = fitGalleryCuts(biped, geometry);
    const shin = cuts.find((c) => c.section === S.LEFT_SHIN)!;
    const body = [...biped, openFace(shin.plane.point[2], 10)];
    const hidden = {
      ...shin,
      plane: { ...shin.plane, point: [0, 0, -0.01] as const },
    };
    const check = createSectionGeometryCheck(body);
    expect(check(shin)).toEqual([expect.stringMatching(/^cut-open:/)]);
    expect(check(hidden)).toContain('cut-empty:' + S.LEFT_SHIN);
    const unresolved = refineGalleryCuts(body, geometry, [shin, hidden]);
    expect(unresolved[0]).toBe(shin);
    expect(unresolved[1]).toBe(hidden);
  });

  it('can clear two overlapping open edges with a tiny centered tilt', () => {
    const geometry = profile(C.BIPED);
    const shin = fitGalleryCuts(biped, geometry).find(
      (c) => c.section === S.LEFT_SHIN,
    )!;
    const z = shin.plane.point[2];
    // No horizontal plane within one unit can avoid both open faces.
    const body = [
      ...biped,
      openFace(z + 1, 1.005, -12),
      openFace(z - 1, 1.005, -3),
    ];
    const check = createSectionGeometryCheck(body);
    expect(check(shin)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const [cut] = refineGalleryCuts(body, geometry, [shin]);
    expect(check(cut)).toEqual([]);
    expect(cut.bounds).toBe(shin.bounds);
    expect(cut.plane.point[2]).toBe(z);
    expect(cut.plane.normal[2]).toBeLessThan(-0.9999);
    expect(Math.hypot(...cut.plane.normal)).toBeCloseTo(1, 10);
    expect(Math.abs(cut.plane.normal[0])).toBeGreaterThan(0);
  });

  it('widens an open head wall only inside both final torso planes', () => {
    const geometry = profile(C.BIPED);
    const mesh = [
      ...biped.filter((s) => s.material !== M.Eye),
      block(G.Upper, M.Eye, [0, 16, 92], [8, 3, 3]),
    ];
    const cuts = fitGalleryCuts(mesh, geometry);
    const head = cuts.find((c) => c.section === S.HEAD)!;
    const left = cuts.find((c) => c.section === S.LEFT_TORSO)!;
    const right = cuts.find((c) => c.section === S.RIGHT_TORSO)!;
    const { lo, hi } = head.bounds!;
    const x = hi[0];
    // A vertical open face crosses the lateral wall above every possible
    // neck plane. Only a change to the box itself can close this seam.
    const body = [
      ...mesh,
      {
        ...openFace(94, 1),
        group: G.Upper,
        positions: new Float32Array([
          x - 0.06,
          -2,
          93,
          x,
          -2,
          95,
          x + 0.06,
          -2,
          93,
        ]),
      },
    ];
    const check = createSectionGeometryCheck(body);
    expect(check(head)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const [fixed] = refineGalleryCuts(body, geometry, [head, left, right]);
    expect(check(fixed)).toEqual([]);
    expect(fixed).toEqual({
      ...head,
      bounds: {
        lo: [lo[0] - 0.125, lo[1], lo[2]],
        hi: [hi[0] + 0.125, hi[1], hi[2]],
      },
    });
    // The point alone clears the widened box. Its forward corner does
    // cross this tilted torso plane, even on the side opposite the seam.
    const length = Math.hypot(1, 0.003);
    const close = {
      ...left,
      plane: {
        point: [lo[0] - 0.2, 0, 0] as const,
        normal: [-1 / length, 0.003 / length, 0] as const,
      },
    };
    expect(check(close)).toEqual([]);
    expect(refineGalleryCuts(body, geometry, [head, close, right])[0]).toBe(
      head,
    );
    expect(refineGalleryCuts(body, geometry, [head, left])[0]).toBe(head);
    const blind = body.filter((s) => s.material !== M.Eye);
    expect(refineGalleryCuts(blind, geometry, [head, left, right])[0]).toBe(
      head,
    );
  });

  it('keeps the torso retry outside the protected head and central hull', () => {
    const geometry = profile(C.BIPED);
    const cuts = fitGalleryCuts(biped, geometry);
    const head = cuts.find((c) => c.section === S.HEAD)!;
    const torso = {
      ...cuts.find((c) => c.section === S.RIGHT_TORSO)!,
      plane: { point: [13, 0, 0] as const, normal: [1, 0, 0] as const },
    };
    const [x, y, z] = head.bounds!.hi;
    const broadHead = {
      ...head,
      bounds: { ...head.bounds!, hi: [x + 2, y, z] as const },
    };
    const body = [
      ...biped,
      {
        ...openFace(68, 2),
        group: G.Upper,
        positions: new Float32Array([
          11.5, -14, 65, 14.5, -14, 68, 11.5, -14, 71,
        ]),
      },
    ];
    const check = createSectionGeometryCheck(body);
    expect(check(torso)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const [moved] = refineGalleryCuts(body, geometry, [torso, head]);
    expect(check(moved)).toEqual([]);
    expect(moved.plane.point[0]).toBeGreaterThan(x);
    expect(moved.plane.point[0]).toBeGreaterThanOrEqual(13 * 0.8);
    const [held] = refineGalleryCuts(body, geometry, [torso, broadHead]);
    expect(held).toBe(torso);
  });

  it('removes a separate pose shell as a whole, leaving the overlapping pelvis untouched', () => {
    const separated = [
      ...biped.filter((s) => s.group === G.Upper),
      block(G.Lower, M.Frame, [0, 0, 45], [26, 16, 10]),
      block(G.Lower, M.Trim, [-10, 6, 20], [10, 10, 40]),
      block(G.Lower, M.Weapon, [10, -12, 20], [12, 10, 40]),
    ];
    const cuts = fitGalleryCuts(separated, profile(C.BIPED));
    expect(cuts.find((c) => c.section === S.LEFT_THIGH)?.mode).toBe(
      SectionCutMode.REMOVE_SHELLS,
    );
    for (const cut of cuts) {
      if (cut.mode === SectionCutMode.CLIP_AND_CAP && cut.bounds)
        expect(cut).toHaveProperty('clipBounds', true);
      else expect(cut).not.toHaveProperty('clipBounds');
    }
    const lost = segmentBodySurfaces(separated, [S.LEFT_THIGH], cuts);
    expect(
      lost.surfaces.some((s) => s.group === G.Lower && s.material === M.Trim),
    ).toBe(false);
    expect(digest(lost.surfaces, G.Lower, M.Frame)).toEqual(
      digest(separated, G.Lower, M.Frame),
    );
  });

  it('keeps a fused limb on a plane when removing its shell would erase the central support', () => {
    const fused = [
      ...biped.filter((s) => s.group === G.Upper),
      block(G.Lower, M.Armor, [0, 0, 25], [34, 18, 50]),
      block(G.Lower, M.Trim, [-10, 3, 11], [2, 2, 2]),
    ];
    const cuts = fitGalleryCuts(fused, profile(C.BIPED));
    expect(cuts.find((c) => c.section === S.LEFT_THIGH)?.mode).toBe(
      SectionCutMode.CLIP_AND_CAP,
    );
    const lost = segmentBodySurfaces(fused, [S.LEFT_THIGH], cuts);
    expect(
      lost.surfaces.some((s) => s.group === G.Lower && s.material === M.Armor),
    ).toBe(true);
  });

  it('rejects a collapsed pose group before emitting an invalid section plane', () => {
    const collapsed = biped.map((s) =>
      s.group === G.Upper
        ? { ...s, positions: s.positions.map((v, i) => (i % 3 === 2 ? 90 : v)) }
        : s,
    );
    expect(() => fitGalleryCuts(collapsed, profile(C.BIPED))).toThrow(
      /extent/i,
    );
  });

  it('nudges a shin cut away from an open seam without reaching the knee or foot', () => {
    const mesh = biped.map((s) => {
      if (s.group !== G.Lower || s.material !== M.Trim) return s;
      // Remove a small vertical patch where the default shin plane crosses.
      // The surrounding cross-sections still admit a closed cap.
      const indices = s.indices.filter((_, i) => {
        const face = i - (i % 3);
        const v = [face, face + 1, face + 2].map((k) => s.indices[k] * 3);
        const slice = v.map((k) => s.positions[k + 2]);
        return !(
          v.every((k) => s.positions[k] === -15) &&
          Math.min(...slice) < 28 &&
          Math.max(...slice) > 28
        );
      });
      return { ...s, indices };
    });
    const cuts = fitGalleryCuts(mesh, profile(C.BIPED));
    const shin = cuts.find((c) => c.section === S.LEFT_SHIN)!;
    const lost = segmentBodySurfaces(mesh, [S.LEFT_SHIN], cuts);
    expect(shin.plane.point[2]).toBeGreaterThan(22);
    expect(shin.plane.point[2]).toBeLessThan(34);
    expect(lost.removedTriangles).toBeGreaterThan(0);
    expect(lost.capTriangles).toBeGreaterThan(0);
  });

  it('removes a fixed cockpit with the head and preserves it during leg loss', () => {
    const mesh = biped.filter((s) => s.material !== M.Eye);
    mesh.push(block(G.Lower, M.Eye, [0, 11, 36], [8, 2, 3]));
    const cuts = fitGalleryCuts(mesh, profile(C.BIPED));
    expect(cuts.find((c) => c.section === S.HEAD)?.group).toBe(G.Lower);
    expect(cuts.find((c) => c.section === S.LEFT_TORSO)?.group).toBe(G.Upper);
    const head = segmentBodySurfaces(mesh, [S.HEAD], cuts);
    expect(head.surfaces.some((s) => s.material === M.Eye)).toBe(false);
    expect(digest(head.surfaces, G.Upper)).toEqual(digest(mesh, G.Upper));
    for (const thigh of [S.LEFT_THIGH, S.RIGHT_THIGH]) {
      const leg = segmentBodySurfaces(mesh, [thigh], cuts);
      expect(leg.removedTriangles).toBeGreaterThan(0);
      expect(digest(leg.surfaces, G.Lower, M.Eye)).toBe(
        digest(mesh, G.Lower, M.Eye),
      );
    }
  });

  it('fits a reaching arm and a hanging arm separately and respects missing actuators', () => {
    const geometry = profile(C.BIPED);
    const cuts = fitGalleryCuts(biped, {
      ...geometry,
      sections: geometry.sections.filter((s) => s !== S.RIGHT_HAND),
    });
    expect(cuts.find((c) => c.section === S.LEFT_HAND)?.plane.normal).toEqual([
      0, 1, 0,
    ]);
    expect(
      cuts.find((c) => c.section === S.RIGHT_FOREARM)?.plane.normal,
    ).toEqual([0, 0, -1]);
    expect(cuts.some((c) => c.section === S.RIGHT_HAND)).toBe(false);
    const leftArm = segmentBodySurfaces(biped, [S.LEFT_UPPER_ARM], cuts);
    expect(leftArm.removedTriangles).toBeGreaterThan(0);
    expect(digest(leftArm.surfaces, G.Upper, M.Eye)).toEqual(
      digest(biped, G.Upper, M.Eye),
    );
    expect(digest(leftArm.surfaces, G.Lower)).toEqual(digest(biped, G.Lower));
    const leg = segmentBodySurfaces(biped, [S.RIGHT_THIGH], cuts);
    expect(leg.removedTriangles).toBeGreaterThan(0);
    expect(digest(leg.surfaces, G.Upper)).toEqual(digest(biped, G.Upper));
    expect(digest(leg.surfaces, G.Lower, M.Trim)).toEqual(
      digest(biped, G.Lower, M.Trim),
    );
  });

  it.each([-1, 1])(
    'follows a reaching fist back inside its shoulder line (%s)',
    (sign) => {
      const left = sign < 0;
      const geometry = profile(C.BIPED);
      const palm = block(G.Upper, M.Weapon, [sign * 18, 24, 66], [10, 12, 8]);
      const body = [
        ...biped.filter(
          (s) =>
            s.group === G.Lower ||
            s.material === M.Armor ||
            s.material === M.Eye,
        ),
        block(G.Upper, M.Helmet, [sign * 23, 0, 74], [12, 14, 14]),
        block(G.Upper, M.Trim, [sign * 24, 10, 66], [12, 22, 10]),
        {
          ...palm,
          indices: palm.indices.filter((v) => palm.normals[3 * v + 1] !== 1),
        },
        block(G.Upper, M.Glint, [sign * 14, 27, 67], [5, 5, 4]),
      ];
      const lateral = (section: S, x: number) =>
        ({
          section,
          group: G.Upper,
          mode: SectionCutMode.CLIP_AND_CAP,
          plane: { point: [sign * x, 0, 0], normal: [sign, 0, 0] },
        }) as const;
      const forward = (section: S, y: number) =>
        ({
          section,
          group: G.Upper,
          mode: SectionCutMode.CLIP_AND_CAP,
          plane: { point: [sign * 20, y, 0], normal: [0, 1, 0] },
          bounds: {
            lo: [left ? -30 : 20, -12, 50],
            hi: [left ? -20 : 30, 30, 90],
          },
          clipBounds: true,
        }) as const;
      const cuts = [
        lateral(left ? S.LEFT_TORSO : S.RIGHT_TORSO, 10),
        lateral(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM, 20),
        forward(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM, 12),
        forward(left ? S.LEFT_HAND : S.RIGHT_HAND, 22),
      ];
      const check = createSectionGeometryCheck(body);
      expect(check(cuts[2])).toEqual([expect.stringMatching(/^cut-open:/)]);
      const fixed = refineGalleryCuts(body, geometry, cuts);
      for (const [i, cut] of fixed.entries()) {
        if (!i) continue;
        expect(cut.mode).toBe(SectionCutMode.REMOVE_SHELLS);
        expect(cut.clipBounds).toBeUndefined();
        expect(check(cut)).toEqual([]);
        const lost = segmentBodySurfaces(body, [cut.section], fixed);
        const kept = lost.surfaces
          .filter((s) => s.group === G.Upper)
          .map((s) => s.material);
        expect(kept).toEqual([
          M.Armor,
          M.Eye,
          ...[M.Helmet, M.Trim].slice(0, i - 1),
        ]);
      }
      // A second unconnected detail beyond the wrist cannot join the fist.
      const loose = block(G.Upper, M.Frame, [sign * 16, 25, 82], [2, 3, 2]);
      const rejected = refineGalleryCuts([...body, loose], geometry, cuts);
      expect(rejected[2].mode).toBe(SectionCutMode.CLIP_AND_CAP);
    },
  );

  it('ignores a detached low detail when measuring a reaching arm', () => {
    const geometry = profile(C.BIPED);
    const detail = block(G.Upper, M.Glint, [-25, 26, 20], [3, 4, 5]);
    const fine = [...biped, detail];
    const base = fitGalleryCuts(biped, geometry);
    const cuts = fitGalleryCuts(fine, geometry);
    for (const id of [S.LEFT_FOREARM, S.LEFT_HAND]) {
      const expected = base.find((c) => c.section === id)!.plane;
      const fitted = cuts.find((c) => c.section === id)!.plane;
      expect(fitted.normal).toEqual(expected.normal);
      fitted.point.forEach((value, axis) =>
        expect(value).toBeCloseTo(expected.point[axis], 10),
      );
      const lost = segmentBodySurfaces(fine, [id], cuts);
      expect(lost.removedTriangles).toBeGreaterThan(0);
      expect(digest(lost.surfaces, G.Upper, M.Glint)).toBe(
        digest(fine, G.Upper, M.Glint),
      );
    }
  });

  it('selects the real low nose visor instead of clipping the top of tall shoulder pods', () => {
    const nose = [
      ...biped.filter((s) => s.material !== M.Eye && s.material !== M.Helmet),
      block(G.Upper, M.Eye, [0, 20, 64], [8, 2, 3]),
      block(G.Upper, M.Helmet, [0, 14, 63], [14, 15, 15]),
      block(G.Upper, M.Weapon, [24, 0, 90], [18, 18, 20]),
    ];
    const cuts = fitGalleryCuts(nose, profile(C.BIPED));
    expect(cuts.find((c) => c.section === S.HEAD)?.plane.normal).toEqual([
      0, 1, 0,
    ]);
    const head = segmentBodySurfaces(nose, [S.HEAD], cuts);
    expect(head.surfaces.some((s) => s.material === M.Eye)).toBe(false);
    expect(groupBounds(head.surfaces, G.Upper).hi[2]).toBe(100);
    for (const section of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
      const torso = segmentBodySurfaces(nose, [section], cuts);
      expect(torso.removedTriangles).toBeGreaterThan(0);
      expect(digest(torso.surfaces, G.Upper, M.Eye)).toEqual(
        digest(nose, G.Upper, M.Eye),
      );
    }
  });

  it('takes only a separate helmet when a neck plane opens its rim', () => {
    const geometry = profile(C.BIPED);
    const helmet = block(G.Upper, M.Helmet, [0, 0, 88], [12, 12, 8]);
    const eye = block(G.Upper, M.Eye, [0, 0, 96], [12, 12, 8]);
    const rim = {
      ...helmet,
      indices: helmet.indices.filter((v) => helmet.normals[3 * v + 1] !== -1),
    };
    const body = [
      ...biped.filter((s) => s.material !== M.Eye && s.material !== M.Helmet),
      rim,
      eye,
    ];
    const head = {
      group: G.Upper,
      section: S.HEAD,
      plane: { point: [0, 0, 88], normal: [0, 0, 1] },
      bounds: { lo: [-6.5, -30, 83], hi: [6.5, 36, 100] },
      mode: SectionCutMode.CLIP_AND_CAP,
      clipBounds: true,
    } as const;
    const check = createSectionGeometryCheck(body);
    expect(check(head)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const [fixed] = refineGalleryCuts(body, geometry, [head]);
    expect(fixed.mode).toBe(SectionCutMode.REMOVE_SHELLS);
    expect(fixed.clipBounds).toBeUndefined();
    expect(check(fixed)).toEqual([]);
    const lost = segmentBodySurfaces(body, [S.HEAD], [fixed]);
    expect(lost.removedTriangles).toBe(
      (rim.indices.length + eye.indices.length) / 3,
    );
    expect(lost.capTriangles).toBe(0);
    expect(digest(lost.surfaces, G.Upper, M.Armor)).toBe(
      digest(body, G.Upper, M.Armor),
    );
    // A second raised part inside the selector must stay with the body.
    const antenna = block(G.Upper, M.Frame, [2, -12, 93], [1, 2, 8]);
    expect(refineGalleryCuts([...body, antenna], geometry, [head])).toEqual([
      head,
    ]);
    // A shell welded to a deep neck below the head box is not detachable.
    const neck = block(G.Upper, M.Frame, [0, 0, 81], [12, 12, 6]);
    expect(refineGalleryCuts([...body, neck], geometry, [head])).toEqual([
      head,
    ]);
  });

  it('can raise a nose boundary clear of a seam below the visor', () => {
    const geometry = profile(C.BIPED);
    const nose = [
      ...biped.filter((s) => s.material !== M.Eye),
      block(G.Upper, M.Eye, [0, 20, 64], [8, 2, 3]),
      block(G.Upper, M.Helmet, [0, 14, 63], [14, 15, 15]),
    ];
    const head = fitGalleryCuts(nose, geometry).find(
      (c) => c.section === S.HEAD,
    )!;
    const low = head.bounds!.lo[2];
    const y = head.plane.point[1];
    const body = [
      ...nose,
      {
        ...openFace(0, 1),
        group: G.Upper,
        positions: new Float32Array([
          -1,
          y - 2,
          low + 0.2,
          0,
          y + 2,
          low + 0.4,
          1,
          y - 2,
          low + 0.2,
        ]),
      },
    ];
    const check = createSectionGeometryCheck(body);
    expect(check(head)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const [moved] = refineGalleryCuts(body, geometry, [head]);
    expect(check(moved)).toEqual([]);
    expect(moved.plane).toEqual(head.plane);
    expect(moved.bounds!.lo[2]).toBeGreaterThan(low);
    expect(moved.bounds!.lo[2]).toBeLessThan(62.5);
  });

  it('keeps a rigid biped on its one pose group and protects both feet during torso loss', () => {
    const rigid = biped.map((s) => ({ ...s, group: G.Lower }));
    const cuts = fitGalleryCuts(rigid, profile(C.BIPED, true));
    expect(cuts.every((c) => c.group === G.Lower)).toBe(true);
    const lost = segmentBodySurfaces(
      rigid,
      [S.LEFT_TORSO, S.LEFT_UPPER_ARM],
      cuts,
    );
    expect(lost.removedTriangles).toBeGreaterThan(0);
    expect(
      lost.surfaces.filter((s) =>
        s.positions.some((v, i) => i % 3 === 2 && v === 0),
      ),
    ).toHaveLength(2);
    const leg = segmentBodySurfaces(rigid, [S.LEFT_THIGH], cuts);
    expect(leg.removedTriangles).toBeGreaterThan(0);
    expect(digest(leg.surfaces, G.Lower, M.Eye)).toEqual(
      digest(rigid, G.Lower, M.Eye),
    );
  });

  it.each([C.QUAD, C.QUADVEE])(
    'separates four distinct feet on a rigid %s and retains the pelvis',
    (configuration) => {
      const legs = [
        [S.FRONT_LEFT_THIGH, M.Trim, -17, 26],
        [S.FRONT_RIGHT_THIGH, M.Weapon, 18, 18],
        [S.REAR_LEFT_THIGH, M.Helmet, -24, -12],
        [S.REAR_RIGHT_THIGH, M.Glint, 16, -18],
      ] as const;
      const hull = [
        block(G.Lower, M.Armor, [0, 0, 70], [36, 46, 60]),
        block(G.Lower, M.Eye, [0, 24, 72], [11, 3, 4]),
        ...legs.map(([, m, x, y]) =>
          block(G.Lower, m, [x, y, 24], [12, 10, 48]),
        ),
      ];
      const cuts = fitGalleryCuts(hull, profile(configuration, true));
      expect(cuts.every((c) => c.group === G.Lower)).toBe(true);
      expect(cuts.some((c) => c.section === S.LEFT_UPPER_ARM)).toBe(false);
      for (const [section, target] of legs) {
        const lost = segmentBodySurfaces(hull, [section], cuts);
        expect(lost.removedTriangles).toBeGreaterThan(0);
        expect(
          lost.surfaces.some(
            (s) =>
              s.material === target &&
              s.positions.some((p, i) => i % 3 === 2 && p === 0),
          ),
        ).toBe(false);
        for (const material of [M.Armor, M.Eye, ...legs.map((l) => l[1])]) {
          if (material !== target)
            expect(digest(lost.surfaces, G.Lower, material)).toEqual(
              digest(hull, G.Lower, material),
            );
        }
      }
    },
  );

  it('separates complete quad leg shells from low central belly plates', () => {
    const geometry = { ...profile(C.QUAD, true), waist: 70 };
    const legs = [
      [S.FRONT_LEFT_THIGH, M.Trim, -25, 24],
      [S.FRONT_RIGHT_THIGH, M.Weapon, 25, 24],
      [S.REAR_LEFT_THIGH, M.Helmet, -25, -24],
      [S.REAR_RIGHT_THIGH, M.Glint, 25, -24],
    ] as const;
    const body = [
      block(G.Lower, M.Armor, [0, 0, 73], [12, 44, 54]),
      block(G.Lower, M.Eye, [0, 24, 82], [8, 3, 4]),
      ...legs.flatMap(([, m, x, y]) => [
        block(G.Lower, m, [x, y, 31], [12, 10, 62]),
        block(G.Lower, M.Frame, [Math.sign(x) * 3, y / 2, 47], [4, 8, 10]),
      ]),
    ];
    const cuts = fitGalleryCuts(body, geometry);
    for (const [id, own] of legs) {
      const thigh = cuts.find((c) => c.section === id)!;
      expect(thigh.mode).toBe(SectionCutMode.REMOVE_SHELLS);
      expect(thigh.clipBounds).toBeUndefined();
      const lost = segmentBodySurfaces(body, [id], cuts);
      expect(lost.surfaces.some((s) => s.material === own)).toBe(false);
      for (const m of [M.Eye, M.Armor, M.Frame, ...legs.map((l) => l[1])]) {
        if (m !== own)
          expect(digest(lost.surfaces, G.Lower, m)).toEqual(
            digest(body, G.Lower, m),
          );
      }
    }
    // A second, separate shin detail in the same foot lane would be left
    // behind by the guarded selector, so retain a planar cut for that leg.
    const blocked = fitGalleryCuts(
      [...body, block(G.Lower, M.Trim, [-3, 15, 30], [1, 1, 2])],
      geometry,
    );
    expect(blocked.find((c) => c.section === S.FRONT_LEFT_THIGH)?.mode).toBe(
      SectionCutMode.CLIP_AND_CAP,
    );
  });

  it('removes a separate quad foot without shaving the shin that enters its ankle', () => {
    const geometry = { ...profile(C.QUADVEE), waist: 75 };
    const base = [
      block(G.Upper, M.Armor, [0, 0, 90], [40, 40, 20]),
      block(G.Lower, M.Frame, [0, 0, 72], [36, 46, 12]),
      block(G.Lower, M.Eye, [0, 22, 73], [9, 2, 3]),
      block(G.Lower, M.Helmet, [-20, 22, 33], [12, 16, 66]),
      block(G.Lower, M.Weapon, [-20, -20, 33], [12, 16, 66]),
      block(G.Lower, M.Weapon, [20, -20, 33], [12, 16, 66]),
      block(G.Lower, M.Trim, [20, 24, 4.5], [14, 18, 9]),
      block(G.Lower, M.Trim, [20, 17, 1.5], [12, 9, 3]),
    ];
    const pose = (bottom: number, upper: number) => [
      ...base,
      block(
        G.Lower,
        M.Glint,
        [20, 23, (upper + bottom) / 2],
        [10, 14, upper - bottom],
      ),
    ];
    const foot = (body: IMiniatureSurface[]) =>
      fitGalleryCuts(body, geometry).find(
        (c) => c.section === S.FRONT_RIGHT_FOOT,
      )!;
    const body = pose(2, 66);
    const cut = foot(body);
    expect(cut.mode).toBe(SectionCutMode.REMOVE_SHELLS);
    expect(cut.clipBounds).toBeUndefined();
    expect(createSectionGeometryCheck(body)(cut)).toEqual([]);
    const lost = segmentBodySurfaces(body, [cut.section], [cut]);
    expect(lost.capTriangles).toBe(0);
    expect(lost.surfaces.some((s) => s.material === M.Trim)).toBe(false);
    for (const m of [M.Glint, M.Eye, M.Frame, M.Helmet, M.Weapon])
      expect(digest(lost.surfaces, G.Lower, m)).toEqual(
        digest(body, G.Lower, m),
      );
    // Contact continuing up past the ankle is a fused foot. A floating
    // plate that ends before the knee is not an intact shin either.
    expect(foot(pose(0, 66)).mode).toBe(SectionCutMode.CLIP_AND_CAP);
    expect(foot(pose(2, 19)).mode).toBe(SectionCutMode.CLIP_AND_CAP);
  });

  it('keeps a forward-reaching rear shin on its own side of the front foot', () => {
    const geometry = { ...profile(C.QUAD, true), waist: 75 };
    const quad = [
      block(G.Lower, M.Frame, [0, 0, 80], [48, 32, 40]),
      block(G.Lower, M.Eye, [0, 18, 86], [8, 3, 4]),
      block(G.Lower, M.Weapon, [20, -28, 31], [12, 12, 62]),
      block(G.Lower, M.Helmet, [20, 14, 31], [12, 12, 62]),
      block(G.Lower, M.Glint, [-20, 12, 31], [12, 12, 62]),
      block(G.Lower, M.Trim, [-20, -42, 15], [10, 10, 30]),
      block(G.Lower, M.Armor, [-20, -22, 44], [12, 36, 36]),
    ];
    const cuts = fitGalleryCuts(quad, geometry);
    const front = cuts.find((c) => c.section === S.FRONT_LEFT_SHIN)!;
    const rear = cuts.find((c) => c.section === S.REAR_LEFT_SHIN)!;
    const gap = front.bounds!.lo[1];
    expect(gap).toBeGreaterThan(-4);
    expect(gap).toBeLessThan(6);
    expect(rear.bounds!.hi[1]).toBe(gap);
    const lost = segmentBodySurfaces(quad, [front.section], cuts);
    for (const m of [M.Trim, M.Armor, M.Weapon, M.Helmet])
      expect(digest(lost.surfaces, G.Lower, m)).toEqual(
        digest(quad, G.Lower, m),
      );
    const opposite = segmentBodySurfaces(quad, [rear.section], cuts);
    expect(digest(opposite.surfaces, G.Lower, M.Glint)).toEqual(
      digest(quad, G.Lower, M.Glint),
    );
    // A second gap inside the same stride makes ownership ambiguous.
    // Keep the contact-based split instead of assigning the loose piece.
    const ambiguous = fitGalleryCuts(
      [...quad, block(G.Lower, M.Armor, [-20, 0, 35], [3, 2, 4])],
      geometry,
    );
    expect(
      ambiguous.find((c) => c.section === S.FRONT_LEFT_SHIN)!.bounds!.lo[1],
    ).toBeLessThan(-4);
  });

  it('cuts two lifted diagonal feet at their own ankles while keeping the supporting feet', () => {
    const walking = [
      block(G.Lower, M.Armor, [0, 0, 70], [36, 46, 60]),
      block(G.Lower, M.Eye, [0, 24, 72], [11, 3, 4]),
      block(G.Lower, M.Trim, [-20, 24, 30], [10, 12, 36]),
      block(G.Lower, M.Glint, [20, -24, 30], [10, 12, 36]),
      block(G.Lower, M.Weapon, [20, 24, 24], [10, 12, 48]),
      block(G.Lower, M.Helmet, [-20, -24, 24], [10, 12, 48]),
    ];
    const cuts = fitGalleryCuts(walking, profile(C.QUAD, true));
    for (const [id, material] of [
      [S.FRONT_LEFT_FOOT, M.Trim],
      [S.REAR_RIGHT_FOOT, M.Glint],
    ] as const) {
      const lost = segmentBodySurfaces(walking, [id], cuts);
      expect(lost.removedTriangles).toBeGreaterThan(0);
      const leg = groupBounds(
        lost.surfaces.filter((s) => s.material === material),
        G.Lower,
      );
      expect(leg.lo[2]).toBeGreaterThan(12);
      expect(leg.lo[2]).toBeLessThan(24);
      expect(leg.hi[2]).toBe(48);
      for (const support of [M.Weapon, M.Helmet])
        expect(digest(lost.surfaces, G.Lower, support)).toBe(
          digest(walking, G.Lower, support),
        );
    }
  });

  it.each([-1, 1])(
    'preserves left/right identity when a striding biped overlaps in X (stride %s)',
    (direction) => {
      const walking = [
        ...biped.filter((s) => s.group === G.Upper),
        block(G.Lower, M.Frame, [0, 0, 45], [26, 16, 10]),
        block(G.Lower, M.Trim, [-3, direction * 14, 22], [14, 16, 44]),
        block(G.Lower, M.Weapon, [3, -direction * 14, 22], [14, 16, 44]),
      ];
      const cuts = fitGalleryCuts(walking, profile(C.BIPED));
      for (const [section, own, opposite] of [
        [S.LEFT_SHIN, M.Trim, M.Weapon],
        [S.RIGHT_SHIN, M.Weapon, M.Trim],
      ] as const) {
        const lost = segmentBodySurfaces(walking, [section], cuts);
        const kept = lost.surfaces.filter((s) => s.material === own);
        expect(groupBounds(kept, G.Lower).lo[2]).toBeGreaterThan(20);
        expect(digest(lost.surfaces, G.Lower, opposite)).toBe(
          digest(walking, G.Lower, opposite),
        );
      }
    },
  );

  it.each([-1, 1])(
    'keeps a narrow stride and its overlapping knee guard on the correct leg (%s)',
    (direction) => {
      const geometry = profile(C.BIPED);
      const shin = (side: number, material: M) => {
        const part = block(
          G.Lower,
          material,
          [side * 4, side * direction * 9, 20],
          [16, 16, 40],
        );
        // Both open soles cross the center line. Their two complete shin
        // shells have a shared gap of just two percent in the walking axis.
        const count = part.indices.findIndex(
          (v) => part.normals[3 * v + 2] === -1,
        );
        return {
          ...part,
          indices: part.indices.slice(0, count),
          positions: part.positions.slice(0, 3 * count),
          normals: part.normals.slice(0, 3 * count),
        };
      };
      const body = [
        ...biped.filter((s) => s.group === G.Upper),
        block(G.Lower, M.Armor, [0, 0, 45], [26, 16, 10]),
        shin(-1, M.Trim),
        shin(1, M.Weapon),
        block(G.Lower, M.Glint, [-7, 0, 33], [6, 10, 12]),
      ];
      const original = fitGalleryCuts(body, geometry).filter(
        (c) => c.group === G.Lower,
      );
      const check = createSectionGeometryCheck(body);
      expect(original.flatMap(check).length).toBeGreaterThanOrEqual(2);
      const fixed = refineGalleryCuts(body, geometry, original);
      expect(fixed.flatMap(check)).toEqual([]);
      for (const [side, target, other, thigh, shin, foot] of [
        [-1, M.Trim, M.Weapon, S.LEFT_THIGH, S.LEFT_SHIN, S.LEFT_FOOT],
        [1, M.Weapon, M.Trim, S.RIGHT_THIGH, S.RIGHT_SHIN, S.RIGHT_FOOT],
      ] as const) {
        for (const id of [thigh, shin, foot]) {
          const lost = segmentBodySurfaces(body, [id], fixed);
          expect(digest(lost.surfaces, G.Lower, other)).toBe(
            digest(body, G.Lower, other),
          );
          expect(digest(lost.surfaces, G.Lower, M.Armor)).toBe(
            digest(body, G.Lower, M.Armor),
          );
          if (side < 0 && id === thigh)
            expect(
              lost.surfaces.some(
                (s) => s.group === G.Lower && s.material === M.Glint,
              ),
            ).toBe(false);
          else
            expect(digest(lost.surfaces, G.Lower, M.Glint)).toBe(
              digest(body, G.Lower, M.Glint),
            );
          const kept = lost.surfaces.filter((s) => s.material === target);
          if (id === thigh) expect(groupBounds(kept, G.Lower).has).toBe(false);
          else
            expect(groupBounds(kept, G.Lower).lo[2]).toBeGreaterThan(
              id === shin ? 24 : 6,
            );
        }
      }
      // A central low strut links both paths. Neither limb can claim it.
      const blocked = [...body, block(G.Lower, M.Armor, [0, 0, 16], [2, 6, 6])];
      expect(refineGalleryCuts(blocked, geometry, original)).toEqual(original);
      // A rigid print shares its pose group with the arms. A lateral
      // whole-leg selector would also claim the raised left arm.
      const rigid = [
        shin(-1, M.Trim),
        shin(1, M.Weapon),
        block(G.Lower, M.Armor, [0, 0, 70], [26, 16, 60]),
        block(G.Lower, M.Glint, [-20, 0, 80], [16, 15, 18]),
      ];
      expect(
        refineGalleryCuts(rigid, profile(C.BIPED, true), original),
      ).toEqual(original);
    },
  );

  it('moves a shared stride boundary only when both entire chains close', () => {
    const geometry = profile(C.BIPED);
    const walking = [
      ...biped.filter((s) => s.group === G.Upper),
      block(G.Lower, M.Frame, [0, 0, 45], [26, 16, 10]),
      block(G.Lower, M.Trim, [-3, 14, 28], [14, 16, 56]),
      block(G.Lower, M.Weapon, [3, -14, 28], [14, 16, 56]),
    ];
    const legs = fitGalleryCuts(walking, geometry).filter(
      (c) => c.group === G.Lower,
    );
    expect(legs).toHaveLength(6);
    const seam = (span: number) => ({
      ...openFace(0, 1),
      positions: new Float32Array([-1, -span, 16, 0, span, 16, 1, -span, 16]),
    });
    const body = [...walking, seam(0.2)];
    const check = createSectionGeometryCheck(body);
    expect(legs.flatMap(check).length).toBeGreaterThanOrEqual(2);
    const result = refineGalleryCuts(body, geometry, legs);
    expect(result.flatMap(check)).toEqual([]);
    const mid = result.find((c) => c.section === S.LEFT_SHIN)!.bounds!.lo[1];
    expect(Math.abs(mid)).toBeGreaterThan(0.2);
    expect(Math.abs(mid)).toBeLessThanOrEqual(3);
    for (const c of result) {
      const face = c.section.startsWith('left-') ? 'lo' : 'hi';
      expect(c.bounds![face][1]).toBe(mid);
    }
    // If one side still fails, neither chain may adopt a partial change.
    const rejected = refineGalleryCuts([...walking, seam(5)], geometry, legs);
    expect(rejected).toEqual(legs);
  });

  it('isolates a tripod center leg from both lateral legs', () => {
    const tripod = [
      ...biped.filter((s) => s.group === G.Upper),
      block(G.Lower, M.Frame, [0, 0, 45], [40, 18, 10]),
      block(G.Lower, M.Trim, [-18, -2, 22], [9, 12, 44]),
      block(G.Lower, M.Weapon, [12, -4, 22], [9, 12, 44]),
      block(G.Lower, M.Helmet, [-3, 22, 22], [8, 13, 44]),
    ];
    const cuts = fitGalleryCuts(tripod, profile(C.TRIPOD));
    const lost = segmentBodySurfaces(tripod, [S.CENTER_THIGH], cuts);
    expect(lost.removedTriangles).toBeGreaterThan(0);
    for (const m of [M.Trim, M.Weapon])
      expect(digest(lost.surfaces, G.Lower, m)).toEqual(
        digest(tripod, G.Lower, m),
      );
    expect(
      lost.surfaces.some(
        (s) =>
          s.material === M.Helmet &&
          s.positions.some((p, i) => i % 3 === 2 && p === 0),
      ),
    ).toBe(false);
  });
});
