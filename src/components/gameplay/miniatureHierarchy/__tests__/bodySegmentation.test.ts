import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

/**
 * Tests for real artist-mesh body section segmentation and cross-section capping.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '../bodySegmentation';
import {
  ChassisSource,
  SectionCutMode,
  hardpointTableErrors,
  type ISectionCut,
} from '../hardpoints';
import {
  SECTION_TREE,
  SectionId,
  omittedSectionsForLocations,
} from '../sectionHierarchy';

function makeBoxSurface(
  group: MechPartGroup,
  material: MechPartMaterial,
  lo: readonly [number, number, number],
  hi: readonly [number, number, number],
  omitTopFace = false,
): IMiniatureSurface {
  const [x0, y0, z0] = lo;
  const [x1, y1, z1] = hi;
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  const addQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    n: readonly [number, number, number],
  ) => {
    const base = positions.length / 3;
    for (const p of [p0, p1, p2, p3]) {
      positions.push(p[0], p[1], p[2]);
      normals.push(n[0], n[1], n[2]);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Outward CCW quads in right-handed (+X right, +Y forward, +Z up)
  addQuad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [0, 0, -1]); // bottom
  if (!omitTopFace) {
    addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]); // top
  }
  addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]); // back (-Y)
  addQuad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [0, 1, 0]); // front (+Y)
  addQuad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [-1, 0, 0]); // left (-X)
  addQuad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]); // right (+X)

  return {
    group,
    material,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

function mergeIntoOneSurface(
  group: MechPartGroup,
  material: MechPartMaterial,
  boxes: readonly IMiniatureSurface[],
): IMiniatureSurface {
  const posLen = boxes.reduce((n, b) => n + b.positions.length, 0);
  const idxLen = boxes.reduce((n, b) => n + b.indices.length, 0);
  const positions = new Float32Array(posLen);
  const normals = new Float32Array(posLen);
  const indices = new Uint32Array(idxLen);
  let pOff = 0;
  let iOff = 0;
  for (const b of boxes) {
    positions.set(b.positions, pOff);
    normals.set(b.normals, pOff);
    const vOff = pOff / 3;
    for (let i = 0; i < b.indices.length; i++) {
      indices[iOff++] = b.indices[i] + vOff;
    }
    pOff += b.positions.length;
  }
  return { group, material, positions, normals, indices };
}

function totalTriangles(surfaces: readonly IMiniatureSurface[]): number {
  return surfaces.reduce((n, s) => n + s.indices.length / 3, 0);
}

describe('bodySegmentation', () => {
  it.each([
    [SectionId.FRONT_LEFT_THIGH, SectionId.FRONT_LEFT_SHIN],
    [SectionId.CENTER_THIGH, SectionId.CENTER_SHIN],
  ] as const)(
    'always clips %s before its distal cut, regardless of input order',
    (thigh, shin) => {
      const body = [
        makeBoxSurface(
          MechPartGroup.Lower,
          MechPartMaterial.Armor,
          [-3, -3, 0],
          [3, 3, 18],
        ),
      ];
      const legCut = (section: SectionId, height: number): ISectionCut => ({
        section,
        group: MechPartGroup.Lower,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [0, 0, height], normal: [0, 0, -1] },
      });
      const parent = legCut(thigh, 13),
        child = legCut(shin, 5);
      const expected = segmentBodySurfaces(body, [thigh], [parent]);
      expect(expected.capTriangles).toBeGreaterThan(0);
      const actual = segmentBodySurfaces(body, [thigh, shin], [child, parent]);
      expect(actual.removedTriangles).toBe(expected.removedTriangles);
      expect(actual.capTriangles).toBe(expected.capTriangles);
      expect(actual.surfaces).toEqual(expected.surfaces);
    },
  );

  it('returns the exact same surfaces reference when omitted is empty (intact 84/84 fast path)', () => {
    const input = [
      makeBoxSurface(
        MechPartGroup.Upper,
        MechPartMaterial.Armor,
        [-6, -4, 24],
        [6, 4, 42],
      ),
    ];
    const result = segmentBodySurfaces(input, []);
    expect(result.surfaces).toBe(input);
    expect(result.removedTriangles).toBe(0);
    expect(result.capTriangles).toBe(0);
  });

  it('drops overlapping limb shells with REMOVE_SHELLS without gouging the torso', () => {
    // Torso X=[-7, 7] overlaps Left Arm X=[-15, -5] in X (just like Panther & Catapult!)
    const torso = makeBoxSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [-7, -4, 30],
      [7, 4, 44],
    );
    const leftArm = makeBoxSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [-15, -3, 28],
      [-5, 5, 42],
    );
    const combinedUpper = mergeIntoOneSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [torso, leftArm],
    );

    const cuts: ISectionCut[] = [
      {
        section: SectionId.LEFT_UPPER_ARM,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.REMOVE_SHELLS,
        plane: { point: [-6.5, 0, 0], normal: [-1, 0, 0] },
      },
    ];

    const res = segmentBodySurfaces(
      [combinedUpper],
      [SectionId.LEFT_UPPER_ARM],
      cuts,
    );
    // Entire 12-triangle arm shell dropped, all 12 torso triangles intact
    expect(res.removedTriangles).toBe(12);
    expect(res.capTriangles).toBe(0);
    expect(totalTriangles(res.surfaces)).toBe(12);

    // Verify all surviving vertices lie within the torso bounds X=[-7, 7]
    for (const s of res.surfaces) {
      for (let i = 0; i < s.positions.length; i += 3) {
        expect(s.positions[i]).toBeGreaterThanOrEqual(-7.001);
        expect(s.positions[i]).toBeLessThanOrEqual(7.001);
      }
    }
  });

  it('strictly scopes cuts to cut.group so Lower leg cuts never clip hanging Upper arms', () => {
    // Hanging left arm in Upper dips down to Z=24, while Lower left leg spans Z=[0, 28]
    const hangingArm = makeBoxSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [-14, -4, 24],
      [-10, 2, 38],
    );
    const leftLeg = makeBoxSurface(
      MechPartGroup.Lower,
      MechPartMaterial.Armor,
      [-8, -3, 0],
      [-2, 3, 28],
    );
    const rightLeg = makeBoxSurface(
      MechPartGroup.Lower,
      MechPartMaterial.Armor,
      [2, -3, 0],
      [8, 3, 28],
    );

    const cuts: ISectionCut[] = [
      {
        section: SectionId.LEFT_THIGH,
        group: MechPartGroup.Lower,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [-1, 0, 0], normal: [-1, 0, 0] },
      },
    ];

    const res = segmentBodySurfaces(
      [hangingArm, leftLeg, rightLeg],
      omittedSectionsForLocations(['left_leg']),
      cuts,
    );

    const upperTris = totalTriangles(
      res.surfaces.filter((s) => s.group === MechPartGroup.Upper),
    );
    const lowerTris = totalTriangles(
      res.surfaces.filter((s) => s.group === MechPartGroup.Lower),
    );
    expect(upperTris).toBe(12); // Hanging arm completely untouched!
    expect(lowerTris).toBe(12); // Only right leg remains in Lower
    expect(res.removedTriangles).toBe(12);
  });

  it('clips a fused box with CLIP_AND_CAP, emits unit normals and outward M.Frame cap triangles, and passes partsFromSurfaces', () => {
    // Box X=[-8, 8], Y=[-4, 4], Z=[20, 40]. Cut Left Torso at X=-3 (normal [-1, 0, 0]).
    // Cross-section at X=-3 is Y=[-4, 4] (8) × Z=[20, 40] (20) -> area = 160.
    const torso = makeBoxSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [-8, -4, 20],
      [8, 4, 40],
    );
    const cuts: ISectionCut[] = [
      {
        section: SectionId.LEFT_TORSO,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [-3, 0, 0], normal: [-1, 0, 0] },
      },
    ];

    const res = segmentBodySurfaces([torso], [SectionId.LEFT_TORSO], cuts);
    expect(res.removedTriangles).toBeGreaterThan(0);
    expect(res.capTriangles).toBeGreaterThanOrEqual(2);

    // Every surviving vertex has X >= -3 - eps
    for (const s of res.surfaces) {
      for (let i = 0; i < s.positions.length; i += 3) {
        expect(s.positions[i]).toBeGreaterThanOrEqual(-3 - 1e-3);
      }
      // Every normal must be unit length (decode.ts partsFromSurfaces enforces |len^2 - 1| < 0.001)
      for (let i = 0; i < s.normals.length; i += 3) {
        const len2 =
          s.normals[i] ** 2 + s.normals[i + 1] ** 2 + s.normals[i + 2] ** 2;
        expect(Math.abs(len2 - 1)).toBeLessThan(0.001);
      }
    }

    // Cap surface must be MechPartMaterial.Frame facing normal [-1, 0, 0] with area 160
    const capSurf = res.surfaces.find(
      (s) =>
        s.group === MechPartGroup.Upper &&
        s.material === MechPartMaterial.Frame,
    );
    expect(capSurf).toBeDefined();
    let capArea = 0;
    for (let i = 0; i < capSurf!.indices.length; i += 3) {
      const a = capSurf!.indices[i];
      const b = capSurf!.indices[i + 1];
      const c = capSurf!.indices[i + 2];
      const ax = capSurf!.positions[3 * a],
        ay = capSurf!.positions[3 * a + 1],
        az = capSurf!.positions[3 * a + 2];
      const bx = capSurf!.positions[3 * b],
        by = capSurf!.positions[3 * b + 1],
        bz = capSurf!.positions[3 * b + 2];
      const cx = capSurf!.positions[3 * c],
        cy = capSurf!.positions[3 * c + 1],
        cz = capSurf!.positions[3 * c + 2];
      const ux = bx - ax,
        uy = by - ay,
        uz = bz - az;
      const vx = cx - ax,
        vy = cy - ay,
        vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      // Dot with cut normal [-1, 0, 0] must be positive (CCW outward winding)
      const signedTwiceArea = nx * -1 + ny * 0 + nz * 0;
      expect(signedTwiceArea).toBeGreaterThan(0);
      capArea += signedTwiceArea / 2;
      // Vertex normals equal [-1, 0, 0]
      expect(capSurf!.normals[3 * a]).toBeCloseTo(-1, 5);
    }
    expect(capArea).toBeCloseTo(160, 2);

    // partsFromSurfaces accepts the segmented output cleanly
    const parts = partsFromSurfaces('test-mech', res.surfaces);
    expect(parts.length).toBe(res.surfaces.length);
  });

  it('applies REMOVE_SHELLS before CLIP_AND_CAP when both match omitted sections', () => {
    // Torso X=[-7, 7] + overlapping Left Arm shell X=[-15, -5].
    // On LT loss (which omits LT + LUpperArm), arm shell must be removed FIRST,
    // then torso clipped at X=-3, leaving a clean cap of ONLY the torso cross-section!
    const torso = makeBoxSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [-7, -4, 30],
      [7, 4, 44],
    );
    const leftArm = makeBoxSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [-15, -3, 28],
      [-2, 5, 42], // arm reaches X=-2, straddling X=-3!
    );
    const combined = mergeIntoOneSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [torso, leftArm],
    );
    // Intentionally put CLIP_AND_CAP before REMOVE_SHELLS in the array to prove
    // segmentBodySurfaces enforces REMOVE_SHELLS-first ordering!
    const cuts: ISectionCut[] = [
      {
        section: SectionId.LEFT_TORSO,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [-3, 0, 0], normal: [-1, 0, 0] },
      },
      {
        section: SectionId.LEFT_UPPER_ARM,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.REMOVE_SHELLS,
        plane: { point: [-6.5, 0, 0], normal: [-1, 0, 0] },
      },
    ];

    const res = segmentBodySurfaces(
      [combined],
      omittedSectionsForLocations(['left_torso']),
      cuts,
    );
    // If CLIP_AND_CAP had run first, the arm stub X=[-3, -2] would survive!
    // With REMOVE_SHELLS first, no vertex has Y > 4 (torso Y is [-4, 4], arm Y reached 5).
    for (const s of res.surfaces) {
      for (let i = 0; i < s.positions.length; i += 3) {
        expect(s.positions[i + 1]).toBeLessThanOrEqual(4.001);
      }
    }
    expect(res.capTriangles).toBeGreaterThanOrEqual(2);
  });

  it('skips open contours gracefully without throwing on non-manifold / open meshes', () => {
    const openBox = makeBoxSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [-8, -4, 20],
      [8, 4, 40],
      true, // omit top face so cut boundary is open!
    );
    const cuts: ISectionCut[] = [
      {
        section: SectionId.LEFT_TORSO,
        group: MechPartGroup.Upper,
        mode: SectionCutMode.CLIP_AND_CAP,
        plane: { point: [-3, 0, 0], normal: [-1, 0, 0] },
      },
    ];
    expect(() =>
      segmentBodySurfaces([openBox], [SectionId.LEFT_TORSO], cuts),
    ).not.toThrow();
    const res = segmentBodySurfaces([openBox], [SectionId.LEFT_TORSO], cuts);
    expect(res.removedTriangles).toBeGreaterThan(0);
    expect(res.capTriangles).toBe(0);
  });

  it('derives valid deterministic defaultBipedSectionCuts for gallery prints without calibrated cuts', () => {
    const upper = makeBoxSurface(
      MechPartGroup.Upper,
      MechPartMaterial.Armor,
      [-15, -5, 22],
      [15, 5, 46],
    );
    const lower = makeBoxSurface(
      MechPartGroup.Lower,
      MechPartMaterial.Armor,
      [-10, -4, 0],
      [10, 4, 22],
    );
    const cuts = defaultBipedSectionCuts([lower, upper]);
    expect(cuts.length).toBeGreaterThanOrEqual(7);
    // Valid under hardpointTableErrors
    expect(
      hardpointTableErrors({
        version: 1,
        chassisId: 'gallery-biped',
        source: ChassisSource.PREPARED_BODY,
        configuration: MechConfiguration.BIPED,
        sections: SECTION_TREE.map((n) => n.id),
        joints: [],
        hardpoints: [],
        sectionCuts: cuts,
      }),
    ).toEqual([]);

    // Omitting left_arm with no explicit cuts uses defaultBipedSectionCuts and clips & caps
    const res = segmentBodySurfaces(
      [lower, upper],
      omittedSectionsForLocations(['left_arm']),
    );
    expect(res.removedTriangles).toBeGreaterThan(0);
    expect(res.capTriangles).toBeGreaterThan(0);
  });
});
