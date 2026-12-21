/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { legContacts } from '../gallery/cutsLegSeams';
import { registerQuadRackDamage } from '../gallery/quadRackDamage';
import { stripMesh } from '../gallery/stripMesh';
import { createSectionGeometryCheck } from '../gallery/verifySections';

function block(
  center: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const g = new BoxGeometry(...size).translate(...center);
  return {
    group: G.Lower,
    material,
    indices: Uint32Array.from(g.getIndex()!.array),
    positions: Float32Array.from(g.getAttribute('position').array),
    normals: Float32Array.from(g.getAttribute('normal').array),
  };
}

function corners(surfaces: readonly IMiniatureSurface[]) {
  return surfaces
    .flatMap((s) =>
      Array.from({ length: s.indices.length / 3 }, (_, t) =>
        JSON.stringify([
          s.group,
          s.material,
          Array.from(s.indices.subarray(3 * t, 3 * t + 3), (i) => [
            ...s.positions.slice(3 * i, 3 * i + 3),
            ...s.normals.slice(3 * i, 3 * i + 3),
          ]),
        ]),
      ),
    )
    .sort();
}

const hull = block([0, 2, 6.25], [6, 12, 4]);
const glass = block([0, 7.75, 8.25], [2, 1, 1], M.Eye);
const legs = [-1, 1].flatMap((sign) =>
  [-3, 5].map((y) => block([sign * 3, y, 2.5], [2, 2, 5], M.Frame)),
);
const center = [hull, glass, ...legs];
const rack = (s: number) => [
  block([s * 4, 0, 9], [4, 4, 4], M.Trim),
  block([s * 6.75, 0, 8.5], [2, 2, 2], M.Weapon),
];
const left = rack(-1),
  right = rack(1),
  body = [...center, ...left, ...right];
const flank = (s: number): ISectionCut => ({
  group: G.Lower,
  section: s < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [s * 3.5, 0, 0], normal: [s, 0, 0] },
  clipBounds: true,
  bounds: { lo: [-8, -5, 8], hi: [8, 9, 12] },
});
const head: ISectionCut = {
  group: G.Lower,
  section: S.HEAD,
  mode: Mode.CLIP_AND_CAP,
  plane: { point: [0, 0, 7.5], normal: [0, 0, 1] },
  clipBounds: true,
  bounds: { lo: [-3.25, -5, 7], hi: [3.25, 9, 12] },
};
const legsCuts = legChainsForConfiguration(C.QUAD).map(
  ({ thigh }): ISectionCut => ({
    group: G.Lower,
    section: thigh,
    mode: Mode.CLIP_AND_CAP,
    plane: { point: [0, 0, 4.5], normal: [0, 0, -1] },
  }),
);
const cuts = [head, flank(-1), flank(1), ...legsCuts];
function plate(s: number): IRemoval {
  return {
    kind: 'shell',
    location: s < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
    rear: false,
    center: [s * 4, 2, 9],
    width: 3,
    height: 3,
    openings: 4,
    reach: 0.5,
    removedTriangles: 40,
    capTriangles: 0,
    face: {
      frame: { ...IDENTITY_FRAME, origin: [s * 4, 2.5, 9] },
      width: 3,
      height: 3,
      outline: [
        [-1.5, -1.5],
        [1.5, -1.5],
        [1.5, 1.5],
        [-1.5, 1.5],
      ],
      wells: [-1, 1].flatMap((x) =>
        [-1, 1].map((z) => ({ x: x * 0.7, z: z * 0.7, radius: 0.35 })),
      ),
    },
  };
}
const roots = [plate(-1), plate(1)];
const fit = (
  surfaces: readonly IMiniatureSurface[] = body,
  paired: readonly IRemoval[] = roots,
  initial = cuts,
) => registerQuadRackDamage(surfaces, initial, paired, C.QUAD);

describe('separate launcher assemblies behind a rigid quad cockpit', () => {
  it('removes the entire rack on each side and leaves both on head loss', () => {
    const hash = surfaceDigest(body);
    const revised = fit();
    for (const [section, kept] of [
      [S.LEFT_TORSO, right],
      [S.RIGHT_TORSO, left],
    ] as const) {
      const lost = segmentBodySurfaces(body, [section], revised);
      expect(lost.removedTriangles).toBe(24);
      expect(lost.capTriangles).toBe(0);
      expect(corners(lost.surfaces)).toEqual(corners([...center, ...kept]));
    }
    const both = segmentBodySurfaces(
      body,
      [S.LEFT_TORSO, S.RIGHT_TORSO],
      revised,
    );
    expect(corners(both.surfaces)).toEqual(corners(center));
    const decapitated = segmentBodySurfaces(body, [S.HEAD], revised);
    expect(decapitated.surfaces.some((s) => s.material === M.Eye)).toBe(false);
    expect(
      corners(
        decapitated.surfaces.filter(
          (s) => s.material === M.Trim || s.material === M.Weapon,
        ),
      ),
    ).toEqual(corners([...left, ...right]));
    expect(
      revised.slice(0, 3).flatMap(createSectionGeometryCheck(body)),
    ).toEqual([]);
    expect(revised.slice(3)).toEqual(legsCuts);
    expect(surfaceDigest(body)).toBe(hash);
    expect(registerQuadRackDamage(body, revised, roots, C.QUAD)).toBe(revised);
  });

  it('rejects hidden, ambiguous or missing evidence on either flank', () => {
    const [a, b] = roots;
    for (const invalid of [
      [a],
      [a, b, a],
      [a, { ...b, rear: true }],
      [a, { ...b, face: undefined }],
      [a, { ...b, center: [4, 2.5, 9] as const }],
      [a, { ...b, openings: 5 }],
      [a, { ...b, location: L.CENTER_TORSO }],
    ])
      expect(fit(body, invalid)).toBe(cuts);
    expect(registerQuadRackDamage(body, cuts, roots, C.BIPED)).toBe(cuts);
    const missing = cuts.slice(0, -1);
    expect(fit(body, roots, missing)).toBe(missing);
  });

  it('rejects a leg contact, protected shell, second hull or unrelated detail selected by the same bounds', () => {
    const brace = block([-6.75, 0, 5.8], [1, 1, 4], M.Frame);
    const bridge = block([0, -1.5, 10], [9, 1.5, 1]);
    const hidden = block([-6.75, 0, 8.5], [0.1, 0.1, 0.1]);
    for (const extra of [brace, bridge, hidden])
      expect(fit([...body, extra])).toBe(cuts);
    expect(
      fit([...center, ...left, right[0], { ...right[1], material: M.Helmet }]),
    ).toBe(cuts);
  });
});

describe('rigid quad armor bridging the front thigh and torso', () => {
  const pose = [
    block([0, 0, 7.5], [8, 10, 8]),
    block([0, 5, 9], [1, 1, 1], M.Eye),
    ...[-1, 1].flatMap((s) =>
      [-3, 3].map((y) => block([s * 4, y, 3.75], [2, 2, 7.5], M.Frame)),
    ),
  ];
  const guard = (sign: number, shift = 0) => {
    const plate = block([sign * (5.4 + shift), 3.3, 5.5], [0.9, 1, 3], M.Trim);
    for (let i = 0; i < plate.positions.length; i += 3)
      plate.positions[i] -= sign * 0.45 * (plate.positions[i + 2] - 5.5);
    return plate;
  };
  const plan: ISectionCut[] = [
    head,
    ...[-1, 1].map(
      (sign): ISectionCut => ({
        ...flank(sign),
        plane: { normal: [sign, 0, 0], point: [sign * 2.5, 0, 0] },
        bounds: { lo: [-8, -6, 5], hi: [8, 6, 12] },
      }),
    ),
    ...legsCuts.map(
      (c): ISectionCut => ({
        ...c,
        plane: { normal: [0, 0, -1], point: [0, 0, 3.5] },
      }),
    ),
  ];
  const loose = (surfaces: readonly IMiniatureSurface[]) => {
    const mesh = stripMesh(surfaces, G.Lower);
    const eye = mesh.shells.find((s) =>
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
    )!;
    return (
      mesh.shells.length - legContacts(mesh).component(eye, mesh.shells).length
    );
  };
  it.each([-1, 1])(
    'keeps a capped thigh guard on the leg after side %i torso loss',
    (sign) => {
      const source = [...pose, guard(sign)];
      const hash = surfaceDigest(source);
      const id = sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO;
      const original = segmentBodySurfaces(source, [id], plan);
      expect(loose(source)).toBe(0);
      expect(loose(original.surfaces)).toBe(1);
      const revised = fit(source, [], plan);
      const updated = revised.find((c) => c.section === id)!;
      const cut = segmentBodySurfaces(source, [id], revised);
      expect(loose(cut.surfaces)).toBe(0);
      expect(cut.removedTriangles).toBeGreaterThan(0);
      expect(cut.capTriangles).toBeGreaterThan(0);
      expect(createSectionGeometryCheck(source)(updated)).toEqual([]);
      expect(updated.bounds?.lo[2]).toBe(6);
      expect(revised.every((c, i) => c.section === id || c === plan[i])).toBe(
        true,
      );
      expect(surfaceDigest(source)).toBe(hash);
      expect(registerQuadRackDamage(source, revised, [], C.QUAD)).toBe(revised);
    },
  );
  it('keeps the original cut for loose, protected, still-detached or already-supported details', () => {
    for (const part of [
      guard(1, 1),
      { ...guard(1), material: M.Helmet },
      guard(1, 0.4),
      guard(1, -0.4),
    ])
      expect(fit([...pose, part], [], plan)).toBe(plan);
    const source = [...pose, guard(1)];
    // This pre-existing loose ornament disappears with the cut. Checking
    // only the surviving mesh would mistake it for a healthy source.
    const floating = block([7, 0, 9], [0.5, 0.5, 0.5]);
    expect(fit([...source, floating], [], plan)).toBe(plan);
    expect(registerQuadRackDamage(source, plan, [], C.BIPED)).toBe(plan);
    expect(fit(source, [plate(1)], plan)).toBe(plan);
    const missing = plan.slice(0, -1);
    expect(fit(source, [], missing)).toBe(missing);
  });
});
