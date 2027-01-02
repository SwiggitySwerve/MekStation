/**
 * Orbit sculpt adapter: the fitted Tabletop sculpt drawn in the 3D view
 * through the shared ground pass, batched into a constant set of buffers.
 */

import * as THREE from 'three';

import type { IToken3D } from '../battleView3d.model';

import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../tabletop/mechKit';
import { MechPosture, type IMechPose } from '../../tabletop/mechMeshGround';
import {
  mergeSculpts,
  SCULPT_SHADOW_LIFT,
  sameSculptedTokens,
  selectSculptedTokens,
  type ISculptPlacement,
} from '../BattleView3D.sculptBatch';
import {
  buildSculptLocalMesh,
  SCULPT_BUCKETS,
  SculptBucket,
  sculptBucketFor,
  sculptLocalMesh,
  type ISculptLocalMesh,
} from '../BattleView3D.sculptGeometry';
import {
  SCULPT_BASE_HEIGHT,
  sculptPicker,
} from '../BattleView3D.sculptPicking';

const STANDING: IMechPose = {
  headingSteps: 0,
  twistSteps: 0,
  posture: MechPosture.Standing,
};

function part(overrides: Partial<IMechPart> & Pick<IMechPart, 'id'>) {
  return {
    material: MechPartMaterial.Armor,
    group: MechPartGroup.Lower,
    center: [0, 0, 5] as const,
    size: [4, 4, 10] as const,
    bevel: 1,
    ...overrides,
  } satisfies IMechPart;
}

/** A small original test figure: feet, legs, torso, arms, visor and glint. */
const FIGURE: readonly IMechPart[] = [
  part({ id: 'foot-l', center: [-4, 2, 1], size: [4, 7, 2], bevel: 0.6 }),
  part({ id: 'foot-r', center: [4, -1, 1], size: [4, 7, 2], bevel: 0.6 }),
  part({
    id: 'leg-l',
    material: MechPartMaterial.Frame,
    center: [-4, 1, 9],
    size: [3, 4, 14],
    pitch: 8,
  }),
  part({
    id: 'leg-r',
    material: MechPartMaterial.Frame,
    center: [4, -1, 9],
    size: [3, 4, 14],
    pitch: -6,
  }),
  part({
    id: 'torso',
    group: MechPartGroup.Upper,
    center: [0, 0, 22],
    size: [14, 10, 10],
    bevel: 2,
  }),
  part({
    id: 'gun',
    material: MechPartMaterial.Weapon,
    group: MechPartGroup.Upper,
    center: [9, 4, 22],
    size: [3, 12, 3],
    yaw: 10,
    roll: 5,
  }),
  part({
    id: 'helmet',
    material: MechPartMaterial.Helmet,
    group: MechPartGroup.Upper,
    center: [0, 1, 30],
    size: [8, 7, 6],
    bevel: 1.5,
  }),
  part({
    id: 'visor',
    material: MechPartMaterial.Eye,
    group: MechPartGroup.Upper,
    center: [0, 4.6, 30],
    size: [5, 1, 2],
    bevel: 0.3,
  }),
  part({
    id: 'glint',
    material: MechPartMaterial.Glint,
    group: MechPartGroup.Upper,
    center: [1.5, 5.2, 30.5],
    size: [1, 0.4, 0.6],
    bevel: 0,
  }),
  part({
    id: 'trim',
    material: MechPartMaterial.Trim,
    group: MechPartGroup.Upper,
    center: [0, 5.2, 22],
    size: [10, 0.8, 3],
    bevel: 0.3,
  }),
];

type Triple = [number, number, number];

function vertices(mesh: ISculptLocalMesh): Triple[] {
  const out: Triple[] = [];
  for (const bucket of SCULPT_BUCKETS) {
    const p = mesh.buckets[bucket].positions;
    for (let i = 0; i < p.length; i += 3)
      out.push([p[i]!, p[i + 1]!, p[i + 2]!]);
  }
  return out;
}

/** Bounding-box centre; a vertex mean is skewed by the fan triangulation. */
/**
 * Per triangle, the cosine between its winding normal (Orbit space) and the
 * mean of its vertex normals; positive means it faces outward. Degenerate
 * triangles are skipped.
 */
function triangleFacings(
  p: Float32Array,
  n: Float32Array,
  indices: Uint32Array,
): number[] {
  const out: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [
      indices[t]! * 3,
      indices[t + 1]! * 3,
      indices[t + 2]! * 3,
    ];
    const e1 = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
    const e2 = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    const cross = [
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ];
    const mean = [0, 1, 2].map((k) => n[a + k]! + n[b + k]! + n[c + k]!);
    const len = Math.hypot(...cross) * Math.hypot(...mean);
    if (len < 1e-12) continue;
    out.push(
      (cross[0]! * mean[0]! + cross[1]! * mean[1]! + cross[2]! * mean[2]!) /
        len,
    );
  }
  return out;
}

function centroid(points: readonly Triple[]): Triple {
  const mid = (k: number): number => {
    const values = points.map((p) => p[k]!);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  return [mid(0), mid(1), mid(2)];
}

const MATERIAL_RGB: Readonly<Record<MechPartMaterial, Triple>> = {
  [MechPartMaterial.Armor]: [0.1, 0.2, 0.3],
  [MechPartMaterial.Trim]: [0.4, 0.5, 0.6],
  [MechPartMaterial.Frame]: [0.15, 0.15, 0.2],
  [MechPartMaterial.Helmet]: [0.9, 0.85, 0.8],
  [MechPartMaterial.Eye]: [0.2, 0.9, 1],
  [MechPartMaterial.Weapon]: [0.05, 0.05, 0.06],
  [MechPartMaterial.Glint]: [1, 1, 1],
};

const MATERIAL_HEX: Readonly<Record<MechPartMaterial, string>> = {
  [MechPartMaterial.Armor]: '#3a5f8a',
  [MechPartMaterial.Trim]: '#8fb0d4',
  [MechPartMaterial.Frame]: '#4a5468',
  [MechPartMaterial.Helmet]: '#ece6dc',
  [MechPartMaterial.Eye]: '#5fd4ff',
  [MechPartMaterial.Weapon]: '#2a303c',
  [MechPartMaterial.Glint]: '#fffdf6',
};

function placement(
  unitId: string,
  origin: { x: number; y: number; z: number },
  mesh = sculptLocalMesh(FIGURE, STANDING),
): ISculptPlacement {
  return { unitId, origin, mesh, colour: (m) => MATERIAL_RGB[m] };
}

describe('Orbit sculpt local mesh', () => {
  it('faces the model forward toward Orbit north (-z) at heading 0', () => {
    const nose = [part({ id: 'nose', center: [0, 20, 5] })];
    const [x, , z] = centroid(vertices(buildSculptLocalMesh(nose, STANDING)));
    expect(x).toBeCloseTo(0, 6);
    expect(z).toBeCloseTo(-20 / 40, 6);
  });

  it('turns heading 1 clockwise from above, toward the north-east', () => {
    const nose = [part({ id: 'nose', center: [0, 20, 5] })];
    const pose = { ...STANDING, headingSteps: 1 };
    const [x, , z] = centroid(vertices(buildSculptLocalMesh(nose, pose)));
    expect(x).toBeCloseTo((Math.sin(Math.PI / 3) * 20) / 40, 6);
    expect(z).toBeCloseTo((-Math.cos(Math.PI / 3) * 20) / 40, 6);
  });

  it("keeps the model's right side on Orbit +x, so the figure is not mirrored", () => {
    const right = [part({ id: 'right', center: [8, 0, 5] })];
    const [x] = centroid(vertices(buildSculptLocalMesh(right, STANDING)));
    expect(x).toBeCloseTo(8 / 40, 6);
  });

  it('scales Tabletop units to Orbit units and stands the feet on the ground', () => {
    const mesh = buildSculptLocalMesh(FIGURE, STANDING);
    const ys = vertices(mesh).map((v) => v[1]);
    expect(Math.min(...ys)).toBeCloseTo(0, 6);
    expect(Math.max(...ys)).toBeCloseTo(mesh.top, 6);
    expect(mesh.top).toBeCloseTo(33 / 40, 6);
  });

  it('winds every triangle counter-clockwise about its outward vertex normals', () => {
    const poses: IMechPose[] = [
      STANDING,
      { headingSteps: 2, twistSteps: 1, posture: MechPosture.Standing },
      { headingSteps: 5, twistSteps: -1, posture: MechPosture.Prone },
      { headingSteps: 3, twistSteps: 0, posture: MechPosture.Wrecked },
    ];
    for (const pose of poses) {
      const mesh = buildSculptLocalMesh(FIGURE, pose);
      let triangles = 0;
      for (const bucket of SCULPT_BUCKETS) {
        const { positions, normals, indices } = mesh.buckets[bucket];
        expect(normals.length).toBe(positions.length);
        expect(indices.length % 3).toBe(0);
        expect(Math.max(...indices)).toBeLessThan(positions.length / 3);
        for (let v = 0; v < normals.length; v += 3) {
          expect(
            Math.hypot(normals[v]!, normals[v + 1]!, normals[v + 2]!),
          ).toBeCloseTo(1, 4);
        }
        for (const facing of triangleFacings(positions, normals, indices)) {
          expect(facing).toBeGreaterThan(0);
          triangles += 1;
        }
      }
      expect(triangles).toBeGreaterThan(FIGURE.length * 8);
    }
  });

  it('points a standing torso top up and its front toward the model heading', () => {
    const torso = [
      part({ id: 'torso', center: [0, 0, 22], size: [14, 10, 10], bevel: 0 }),
    ];
    const { positions: p, normals: n } = buildSculptLocalMesh(torso, STANDING)
      .buckets[SculptBucket.Painted];
    const normals = new Set<string>();
    for (let i = 0; i < n.length; i += 3)
      normals.add(
        [n[i], n[i + 1], n[i + 2]]
          .map((v) => Math.round(v! * 1000) / 1000 + 0)
          .join(','),
      );
    expect(normals).toContain('0,1,0');
    expect(normals).toContain('0,0,-1');
    expect(normals).toContain('1,0,0');
    expect(p.length).toBe(n.length);
  });

  it('routes cockpit visor and glint to the glow bucket, frame and weapons to metal', () => {
    expect(sculptBucketFor(MechPartMaterial.Eye)).toBe(SculptBucket.Glow);
    expect(sculptBucketFor(MechPartMaterial.Glint)).toBe(SculptBucket.Glow);
    expect(sculptBucketFor(MechPartMaterial.Frame)).toBe(SculptBucket.Metal);
    expect(sculptBucketFor(MechPartMaterial.Weapon)).toBe(SculptBucket.Metal);
    expect(sculptBucketFor(MechPartMaterial.Armor)).toBe(SculptBucket.Painted);
    expect(sculptBucketFor(MechPartMaterial.Trim)).toBe(SculptBucket.Painted);
    expect(sculptBucketFor(MechPartMaterial.Helmet)).toBe(SculptBucket.Painted);
    const mesh = buildSculptLocalMesh(FIGURE, STANDING);
    const glow = mesh.buckets[SculptBucket.Glow].runs.map((r) => r.material);
    expect(glow).toEqual([MechPartMaterial.Eye, MechPartMaterial.Glint]);
    for (const bucket of SCULPT_BUCKETS) {
      const { runs, positions } = mesh.buckets[bucket];
      expect(runs.reduce((s, r) => s + r.vertexCount, 0) * 3).toBe(
        positions.length,
      );
    }
  });

  it('fits a contact shadow under the feet', () => {
    const mesh = buildSculptLocalMesh(FIGURE, STANDING);
    const { cx, cz, rx, rz } = mesh.footprint;
    expect(Math.abs(cx)).toBeLessThan(0.05);
    expect(Math.abs(cz)).toBeLessThan(0.05);
    // Feet span x -6..6 and z -5.5..4.5 Tabletop units, padded.
    expect(rx).toBeGreaterThan(6 / 40);
    expect(rz).toBeGreaterThan(4 / 40);
    expect(rx).toBeLessThan(0.4);
    expect(rz).toBeLessThan(0.4);
  });
});

describe('Orbit sculpt cache', () => {
  it('reuses the mesh for the same parts and pose and rebuilds on a change', () => {
    const parts = [...FIGURE];
    const first = sculptLocalMesh(parts, STANDING);
    expect(sculptLocalMesh(parts, { ...STANDING })).toBe(first);
    expect(sculptLocalMesh(parts, { ...STANDING, headingSteps: 1 })).not.toBe(
      first,
    );
    expect(sculptLocalMesh(parts, { ...STANDING, twistSteps: 1 })).not.toBe(
      first,
    );
    expect(
      sculptLocalMesh(parts, { ...STANDING, posture: MechPosture.Prone }),
    ).not.toBe(first);
    expect(sculptLocalMesh([...FIGURE], STANDING)).not.toBe(first);
  });
});

describe('Orbit sculpt batch', () => {
  it('keeps one buffer per bucket however many units are drawn', () => {
    const one = mergeSculpts([placement('a', { x: 0, y: 0, z: 0 })]);
    const five = mergeSculpts(
      ['a', 'b', 'c', 'd', 'e'].map((id, i) =>
        placement(id, { x: i * 1.5, y: 0.4 * i, z: -i }),
      ),
    );
    expect(Object.keys(five.buckets).sort()).toEqual(
      [...SCULPT_BUCKETS].sort(),
    );
    for (const bucket of SCULPT_BUCKETS) {
      const { vertexCount, indices } = five.buckets[bucket];
      const single = one.buckets[bucket];
      expect(vertexCount).toBe(5 * single.vertexCount);
      expect(indices.length).toBe(5 * single.indices.length);
      // The last unit's triangles point at the last unit's vertices.
      const tail = indices.slice(4 * single.indices.length);
      expect(Math.min(...tail)).toBe(
        4 * single.vertexCount + Math.min(...single.indices),
      );
      expect(Math.max(...indices)).toBeLessThan(vertexCount);
    }
    expect(five.shadow.vertexCount).toBe(5 * one.shadow.vertexCount);
    expect(mergeSculpts([]).buckets[SculptBucket.Painted].vertexCount).toBe(0);
  });

  it('places each unit at its hex centre on the terrain height', () => {
    const mesh = sculptLocalMesh(FIGURE, STANDING);
    const batch = mergeSculpts([placement('a', { x: 3, y: 0.8, z: -2 }, mesh)]);
    const local = mesh.buckets[SculptBucket.Painted].positions;
    const placed = batch.buckets[SculptBucket.Painted].positions;
    expect(placed[0]).toBeCloseTo(local[0]! + 3, 5);
    expect(placed[1]).toBeCloseTo(local[1]! + 0.8, 5);
    expect(placed[2]).toBeCloseTo(local[2]! - 2, 5);
    expect(batch.buckets[SculptBucket.Painted].normals[0]).toBe(
      mesh.buckets[SculptBucket.Painted].normals[0],
    );
  });

  it("paints each material run in the unit's palette colour", () => {
    const placed = placement('a', { x: 0, y: 0, z: 0 });
    const batch = mergeSculpts([placed]);
    const retrimmed = mergeSculpts([
      {
        ...placed,
        colour: (m) =>
          m === MechPartMaterial.Trim ? [1, 0, 0] : placed.colour(m),
      },
    ]);
    const before = batch.buckets[SculptBucket.Painted];
    const after = retrimmed.buckets[SculptBucket.Painted];
    expect(after.colours).not.toEqual(before.colours);
    expect(after.positions).toEqual(before.positions);
    expect(after.indices).toEqual(before.indices);
    const glow = batch.buckets[SculptBucket.Glow];
    expect(Array.from(glow.colours.slice(0, 3))).toEqual(
      MATERIAL_RGB[MechPartMaterial.Eye].map((v) => Math.fround(v)),
    );
    const last = glow.colours.length - 3;
    expect(Array.from(glow.colours.slice(last))).toEqual(
      MATERIAL_RGB[MechPartMaterial.Glint].map((v) => Math.fround(v)),
    );
  });

  it('lays a soft shadow just above the terrain, dark at the centre and clear at the rim', () => {
    const batch = mergeSculpts([placement('a', { x: 3, y: 0.8, z: -2 })]);
    const { positions, colours, vertexCount } = batch.shadow;
    expect(colours.length).toBe(vertexCount * 4);
    const alphas: number[] = [];
    for (let i = 0; i < vertexCount; i++) {
      expect(positions[i * 3 + 1]).toBeCloseTo(0.8 + SCULPT_SHADOW_LIFT, 6);
      expect(colours[i * 4]).toBe(0);
      alphas.push(colours[i * 4 + 3]!);
    }
    expect(Math.max(...alphas)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...alphas)).toBeGreaterThan(0.2);
    expect(Math.min(...alphas)).toBe(0);
    // Front faces point up, so the default culling keeps the shadow visible.
    for (let t = 0; t < vertexCount * 3; t += 9) {
      const up =
        (positions[t + 5]! - positions[t + 2]!) *
          (positions[t + 6]! - positions[t]!) -
        (positions[t + 3]! - positions[t]!) *
          (positions[t + 8]! - positions[t + 2]!);
      expect(up).toBeGreaterThan(0);
    }
  });
});

describe('Orbit sculpt selection', () => {
  const token = (
    unitId: string,
    shape: IToken3D['shape'],
    dimmed = false,
  ): IToken3D => ({
    unitId,
    name: unitId,
    hex: { q: 0, r: 0 },
    world: { x: 0, z: 0 },
    baseY: 0,
    rotationY: 0,
    scale: 1,
    shape,
    hasShoulderPods: false,
    bodyColour: '#ffffff',
    selectionRingColour: null,
    targetMark: null,
    isSelected: false,
    isActive: false,
    dimmed,
  });

  it('draws sculpts only for visible mechs that have a fitted miniature', () => {
    const miniature = {
      parts: FIGURE,
      pose: STANDING,
      palette: MATERIAL_HEX,
    };
    const miniatures = new Map(
      ['mech', 'dim', 'tank', 'contact', 'squad'].map((id) => [id, miniature]),
    );
    const tokens = [
      token('mech', 'mech'),
      token('bare', 'mech'),
      token('dim', 'mech', true),
      token('tank', 'vehicle'),
      token('contact', 'contact', true),
      token('squad', 'small'),
    ];
    const sculpted = selectSculptedTokens(tokens, miniatures);
    expect([...sculpted.keys()]).toEqual(['mech']);
    expect(sculpted.get('mech')?.miniature).toBe(miniature);
    expect(sculpted.get('mech')?.token).toBe(tokens[0]);
  });

  it('treats a selection-only token update as the same sculpt batch', () => {
    const palette = { ...MATERIAL_HEX };
    const base = { parts: FIGURE, pose: STANDING, palette };
    const select = (
      t: IToken3D,
      m: typeof base,
    ): ReturnType<typeof selectSculptedTokens<typeof base>> =>
      selectSculptedTokens([t], new Map([[t.unitId, m]]));
    const before = select(token('mech', 'mech'), base);
    const selected = select(
      {
        ...token('mech', 'mech'),
        isSelected: true,
        selectionRingColour: '#ff0',
      },
      { ...base, palette: { ...MATERIAL_HEX } },
    );
    expect(sameSculptedTokens(before, selected)).toBe(true);

    const moved = select(
      { ...token('mech', 'mech'), world: { x: 1.5, z: 0 } },
      base,
    );
    const raised = select({ ...token('mech', 'mech'), baseY: 0.4 }, base);
    const turned = select(token('mech', 'mech'), {
      ...base,
      pose: { ...STANDING, headingSteps: 2 },
    });
    const wrecked = select(token('mech', 'mech'), {
      ...base,
      palette: { ...MATERIAL_HEX, [MechPartMaterial.Armor]: '#333333' },
    });
    const retrimmed = select(token('mech', 'mech'), {
      ...base,
      palette: { ...MATERIAL_HEX, [MechPartMaterial.Trim]: '#ff0000' },
    });
    expect(sameSculptedTokens(before, retrimmed)).toBe(false);
    const refitted = select(token('mech', 'mech'), {
      ...base,
      parts: [...FIGURE],
    });
    const other = select(token('other', 'mech'), base);
    for (const changed of [moved, raised, turned, wrecked, refitted, other]) {
      expect(sameSculptedTokens(before, changed)).toBe(false);
    }
    expect(sameSculptedTokens(before, new Map())).toBe(false);
  });

  // @spec docs/miniature-weapon-mounts.md
  describe('shared Orbit pointer target', () => {
    function scene(
      markerX: number,
      reverse = false,
      withBody = true,
      markerZ = 1,
    ) {
      const rear = { ...token('rear', 'mech'), baseY: 0.4 };
      const front = {
        ...token('front', 'contact', true),
        baseY: 0.4,
        world: { x: markerX, z: markerZ },
      };
      const tokens = withBody ? [rear, front] : [front];
      if (reverse) tokens.reverse();
      const sculpted = selectSculptedTokens(
        tokens,
        new Map([
          [
            rear.unitId,
            {
              parts: [
                part({ id: 'plate', center: [0, 0, 20], size: [14, 12, 40] }),
              ],
              palette: MATERIAL_HEX,
              pose: STANDING,
            },
          ],
        ]),
      );
      const obj = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.8, 0.8, 1, 12),
        new THREE.MeshBasicMaterial(),
        tokens.length,
      );
      tokens.forEach((t, i) => {
        const height = sculpted.has(t.unitId) ? SCULPT_BASE_HEIGHT : 1.6;
        obj.setMatrixAt(
          i,
          new THREE.Matrix4()
            .makeScale(1, height, 1)
            .setPosition(t.world.x, t.baseY + height / 2, t.world.z),
        );
      });
      const matrix = new THREE.Matrix4()
        .makeScale(0.2, 1, 0.2)
        .setPosition(markerX, 0.9, markerZ);
      const markers = [{ owners: [front.unitId], matrices: [matrix] }];
      obj.raycast = sculptPicker(
        tokens,
        sculpted,
        markers,
        new THREE.BoxGeometry(),
      );
      obj.visible = false;
      obj.position.set(2, 0.25, 0);
      obj.updateMatrixWorld();
      function hit(x: number, height: number) {
        const ray = new THREE.Raycaster(
          new THREE.Vector3(2 + x, height + 0.65, 4),
          new THREE.Vector3(0, 0, -1),
        );
        const first = ray.intersectObject(obj, false)[0];
        if (first?.instanceId === undefined) return;
        expect(first.object).toBe(obj);
        return { unit: tokens[first.instanceId]!.unitId, z: first.point.z };
      }
      return { hit };
    }

    it.each([false, true])(
      'air around a marker cannot steal a visible sculpt, reversed %s',
      (reverse) => {
        const { hit } = scene(0.45, reverse);
        expect(hit(0, 0.5)?.unit).toBe('rear');
        expect(hit(0.45, 0.5)?.unit).toBe('front');
        expect(hit(-0.63, 0.05)?.unit).toBe('rear');
        expect(hit(-0.63, 0.5)).toBeUndefined();
      },
    );

    it('preserves the actual front surface and depth of a foreground marker', () => {
      const first = scene(0).hit(0, 0.5);
      expect(first?.unit).toBe('front');
      expect(first?.z).toBeCloseTo(1.1, 5);
    });

    it('picks the sculpt when the overlapping marker is behind it', () => {
      const first = scene(0, false, true, -1).hit(0, 0.5);
      expect(first?.unit).toBe('rear');
      expect(first?.z).toBeGreaterThan(0);
    });

    it('keeps the normal forgiving target when there are only markers', () => {
      expect(scene(0.45, false, false).hit(0, 0.5)?.unit).toBe('front');
    });

    it('picks the marker that is seen past the air round the one in front', () => {
      const places = [
        { unitId: 'rear', x: 0, z: 0 },
        { unitId: 'front', x: 0.45, z: 1 },
      ];
      const tokens = places.map(({ unitId, x, z }) => ({
        ...token(unitId, 'mech'),
        world: { x, z },
      }));
      const obj = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.8, 0.8, 1, 12),
        new THREE.MeshBasicMaterial(),
        tokens.length,
      );
      places.forEach(({ x, z }, i) =>
        obj.setMatrixAt(i, new THREE.Matrix4().setPosition(x, 0.5, z)),
      );
      const matrices = places.map(({ x, z }) =>
        new THREE.Matrix4().makeScale(0.2, 1, 0.2).setPosition(x, 0.5, z),
      );
      obj.raycast = sculptPicker(
        tokens,
        new Map(),
        [{ owners: places.map(({ unitId }) => unitId), matrices }],
        new THREE.BoxGeometry(),
      );
      obj.updateMatrixWorld();
      const at = (x: number) =>
        new THREE.Raycaster(
          new THREE.Vector3(x, 0.5, 4),
          new THREE.Vector3(0, 0, -1),
        ).intersectObject(obj, false)[0]?.instanceId;
      expect(at(0)).toBe(0);
      expect(at(0.45)).toBe(1);
      // Air still counts for the unit it surrounds.
      expect(at(0.2)).toBe(1);
    });
  });
});
