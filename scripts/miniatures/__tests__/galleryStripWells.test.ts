/**
 * Blind launcher wells on the same welded shell as the armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Vector3,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SECTION_TREE } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
  type Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from '../gallery/types';

import { pairedCappedRack } from '../gallery/cappedRack';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { backingWells } from '../gallery/stripWellsBacking';
import { crosses } from '../mounts/checks';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const layout: IGalleryGeometry = {
  configuration: MechConfiguration.BIPED,
  sections: SECTION_TREE.map((s) => s.id),
  rigid: false,
  waist: 50,
  cockpit: [0, 6, 92, 8, 4],
};
const rack = (
  name = 'SRM 4',
  location = L.LEFT_TORSO,
  rear = false,
): IMiniatureMount => ({
  instanceId: name + location,
  equipmentId: name,
  name,
  location,
  isRearMounted: rear,
});
function surface(
  b: BufferGeometry,
  group = G.Upper,
  material = M.Armor,
): IMiniatureSurface {
  return {
    group,
    material,
    positions: Float32Array.from(b.getAttribute('position').array),
    normals: Float32Array.from(b.getAttribute('normal').array),
    indices: Uint32Array.from(b.index!.array),
  };
}
const body = [
  surface(new BoxGeometry(9, 5, 25).translate(0, 0, 12.5), G.Lower),
  surface(new BoxGeometry(36, 1, 1).translate(0, -8, 30)),
];
interface IFixture {
  z?: number;
  tilt?: number;
  rear?: boolean;
  columns?: number;
  shallow?: boolean;
  shield?: M;
  open?: boolean;
  slit?: boolean;
  narrow?: boolean;
  raised?: boolean;
  wide?: boolean;
}
// Each cell shares its front and back edges with its neighbors. The eight
// vertices around each opening lead to a separate floor inside the housing.
function armor({
  z = 35,
  tilt = 0,
  rear = false,
  columns = 2,
  shallow = false,
  shield,
  open,
  slit,
  narrow,
  raised,
  wide,
}: IFixture = {}): IMiniatureSurface[] {
  const p: number[] = [],
    indices: number[] = [],
    protectedIndices: number[] = [];
  const point = (x: number, y: number, h: number) => {
    const wallX = wide && Math.abs(x) >= 2 ? x + Math.sign(x) : x;
    const v = new Vector3(wallX, y, h)
      .applyAxisAngle(new Vector3(1, 0, 0), tilt)
      .applyAxisAngle(new Vector3(0, 0, 1), rear ? Math.PI : 0);
    p.push(v.x - 6, v.y + (rear ? -3 : 3), v.z + z);
    return p.length / 3 - 1;
  };
  const dirs = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
  ];
  for (let x = 1 - columns; x < columns; x += 2)
    for (const h of [-1, 1]) {
      const first = x === 1 - columns && h === -1;
      const floor = shallow && first ? -0.28 : -0.6;
      const corners = (y: number) =>
        dirs.map(([dx, dz]) => point(x + dx, y, h + dz));
      const circle = (y: number) =>
        dirs.map(([dx, dz]) => {
          const r = (narrow && first ? 0.2 : 0.6) / Math.hypot(dx, dz);
          return point(x + r * dx, y, h + r * dz * (slit ? 0.1 : 1));
        });
      const edge = corners(0),
        back = corners(-9),
        rim = circle(0),
        bottom = circle(floor);
      const base = point(x, -9, h),
        center = point(x, floor, h);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        indices.push(
          edge[i],
          edge[j],
          rim[j],
          edge[i],
          rim[j],
          rim[i],
          base,
          back[j],
          back[i],
        );
        indices.push(rim[i], rim[j], bottom[j], rim[i], bottom[j], bottom[i]);
        if (!(open && first && i === 0))
          (shield && first ? protectedIndices : indices).push(
            center,
            bottom[i],
            bottom[j],
          );
        const [a, b] = dirs[i],
          [c, d] = dirs[j];
        if (
          (a === c && Math.abs(x + a) === columns) ||
          (b === d && Math.abs(h + b) === 2)
        ) {
          const rail = (u: number, v: number, scale: number) =>
            point((x + u) * scale, 0.3, (h + v) * scale);
          const wall = (m: number, n: number, r: number, s: number) =>
            indices.push(n, m, r, n, r, s);
          if (raised) {
            const a1 = rail(a, b, 1),
              a2 = rail(a, b, 1.15);
            const b1 = rail(c, d, 1),
              b2 = rail(c, d, 1.15);
            wall(edge[i], edge[j], a1, b1);
            wall(a1, b1, a2, b2);
            wall(a2, b2, back[i], back[j]);
          } else wall(edge[i], edge[j], back[i], back[j]);
        }
      }
    }
  const part = (triangles: number[], m: M) => {
    const b = new BufferGeometry();
    b.setAttribute('position', new Float32BufferAttribute(p, 3));
    b.setIndex(triangles);
    b.computeVertexNormals();
    return surface(b, G.Upper, m);
  };
  return [
    part(indices, M.Trim),
    ...(shield ? [part(protectedIndices, shield)] : []),
  ];
}
const strip = (plate: IMiniatureSurface[], stock = [rack()]) =>
  stripGalleryWeapons([...body, ...plate], layout, stock);
function manifold(surfaces: readonly IMiniatureSurface[]) {
  const { indices } = stripMesh(surfaces, G.Upper);
  const edges = new Map<string, number[]>();
  for (let t = 0; t < indices.length; t += 3)
    for (let j = 0; j < 3; j++) {
      const a = indices[t + j],
        b = indices[t + ((j + 1) % 3)],
        key = Math.min(a, b) + ',' + Math.max(a, b);
      const list = edges.get(key) ?? [];
      list.push(a < b ? 1 : -1);
      edges.set(key, list);
    }
  return [...edges.values()].every(
    (list) => list.length === 2 && list[0] === -list[1],
  );
}
describe('recessed launcher removal', () => {
  const duplicate = (
    options: IFixture = {},
    blockers: IMiniatureSurface[] = [],
    offset = 0,
    depth = 0.6,
  ) => {
    const insert = surface(
      new BoxGeometry(3.4, 1.5, 3.4).translate(-6, 2.5, 35),
    );
    const source = [
      ...armor({ raised: true, ...options }),
      insert,
      ...blockers,
    ];
    const mesh = stripMesh(source, G.Upper);
    const fit = backingWells(
      mesh,
      { shell: 1, support: 0, center: [-6, 3 - depth, 35] },
      {
        frame: {
          origin: [-6 + offset, 3, 35],
          forward: [0, 1, 0],
          up: [0, 0, 1],
          scale: 1,
        },
        width: 3.4,
        height: 3.4,
        outline: [
          [-1.7, -1.7],
          [1.7, -1.7],
          [1.7, 1.7],
          [-1.7, 1.7],
        ],
        wells: [-1, 1].flatMap((x) =>
          [-1, 1].map((z) => ({ x, z, radius: 0.6 })),
        ),
      },
    );
    return { fit, source, mesh };
  };
  it('recesses a matching second pattern as a closed seat with the same raised edge and material', () => {
    const { fit, source, mesh } = duplicate();
    expect(fit).toBeTruthy();
    const edits = new StripEdits(mesh);
    expect(
      edits.closeWells(
        [...mesh.shells[1].triangles, ...fit!.removed],
        fit!.patch,
        fit!.support,
      ),
    ).toBe(true);
    const bare = edits.apply(source);
    expect(manifold(bare)).toBe(true);
    expect(bare.every((p) => p.material === M.Trim)).toBe(true);
    const clean = stripMesh(bare, G.Upper);
    for (const x of [-7, -6, -5])
      expect(frontFace(clean, undefined, x, 35, 1).depth).toBeCloseTo(2.4);
    expect(frontFace(clean, undefined, -8.1, 35, 1).depth).toBeCloseTo(3.3);
  });
  it('blocks unsafe second plates and leaves unrelated details and protected armor alone', () => {
    expect(duplicate({ raised: false }).fit).toBeNull();
    expect(duplicate({}, [], 0, 0.3).fit).toBeNull();
    expect(
      duplicate({}, [
        surface(new BoxGeometry(0.2, 1, 0.2).translate(-6, 2.4, 35)),
      ]).fit,
    ).toBeNull();
    expect(duplicate({}, [], 1).fit).toBeUndefined();
    expect(duplicate({ shield: M.Eye }).fit).toBeUndefined();
    expect(duplicate({ open: true }).fit).toBeFalsy();
  });
  it('leaves a broad armor panel intact even when its four holes line up', () => {
    expect(duplicate({ wide: true }).fit).toBeNull();
  });
  it('uses a shallow raised surround only when both capped meshes agree', () => {
    const root = strip(armor({ raised: true })).removals[0];
    const low = root.cappedRack!;
    const ledge = low.ledge!;
    const pair = pairedCappedRack(root, root);
    expect(pair?.board.face?.wells).toHaveLength(4);
    expect(pair?.studio.reach).toBeCloseTo(0.3);
    expect(root.face).toBeUndefined();
    expect(
      pairedCappedRack(root, {
        ...root,
        cappedRack: { ...low, forward: [0.1, 0.99, 0] },
      }),
    ).toBeUndefined();
    for (const cappedRack of [
      { ...low, ledge: undefined },
      { ...low, ledge: { ...ledge, rise: 0.15 } },
      { ...low, ledge: { ...ledge, face: { ...ledge.face, width: 5 } } },
      { ...low, forward: [0.1, 0.99, 0] as const },
      { ...low, holes: low.holes.slice(1) },
      { ...low, holes: [low.holes[1], ...low.holes.slice(1)] },
      { ...low, holes: low.holes.map((w) => ({ ...w, depth: w.depth * 1.1 })) },
      {
        ...low,
        holes: low.holes.map((w) => ({ ...w, radius: w.radius * 1.5 })),
      },
    ])
      expect(pairedCappedRack({ ...root, cappedRack }, root)).toBeUndefined();
  });
  it.each([false, true])(
    'retains the six-well face over a closed recessed floor (raised=%s)',
    (raised) => {
      const result = strip(armor({ raised, columns: 3 }), [rack('SRM 6')]);
      expect(result.removals[0]?.face?.wells).toHaveLength(6);
      expect(result.removals[0]?.reach).toBeCloseTo(0.6);
      expect(manifold(result.surfaces)).toBe(true);
      const clean = stripMesh(result.surfaces, G.Upper);
      for (const x of [-8, -7, -6, -5, -4])
        expect(frontFace(clean, undefined, x, 35, 1).depth).toBeCloseTo(2.4);
      if (raised)
        expect(frontFace(clean, undefined, -9.1, 35, 1).depth).toBeCloseTo(3.3);
    },
  );
  it.each([false, true])(
    'preserves a painted web between wells (raised=%s)',
    (raised) => {
      const [plate] = armor({ raised, columns: 3 });
      // This web triangle touches a bore at only one vertex. A check of
      // the faces sharing a full edge with the bore misses it.
      const painted = {
        ...plate,
        indices: plate.indices.slice(0, 3),
        material: M.Armor,
      };
      const rest = { ...plate, indices: plate.indices.slice(3) };
      const result = strip([rest, painted], [rack('SRM 6')]);
      expect(result.removals[0]?.kind).toBe('wells');
      expect(result.removals[0].face).toBeUndefined();
      expect(result.surfaces).toContain(painted);
      expect(manifold(result.surfaces)).toBe(true);
    },
  );
  it('checks attachment to the selected shell faces only', () => {
    const fitting = surface(
      new BoxGeometry(0.2, 0.4, 0.2).translate(-7, 2.9, 35),
    );
    const mesh = stripMesh([...armor({ columns: 3 }), fitting], G.Upper);
    const neighbors = shellTree(mesh, 1);
    expect(crosses(neighbors, shellTree(mesh, 0))).toBe(true);
    const rear = mesh.shells[0].triangles.filter((t) =>
      [0, 1, 2].every(
        (j) => mesh.positions[3 * mesh.indices[3 * t + j] + 1] < 2,
      ),
    );
    expect(rear.length).toBeGreaterThan(0);
    expect(crosses(neighbors, shellTree(mesh, 0, rear))).toBe(false);
    expect(shellTree(mesh, 0, []).box.isEmpty()).toBe(true);
  });
  it.each([false, true])(
    'keeps a separate fitting embedded in the launcher web (raised=%s)',
    (raised) => {
      const fitting = surface(
        new BoxGeometry(0.2, 0.4, 0.2).translate(-7, 2.9, 35),
      );
      const result = strip(
        [...armor({ raised, columns: 3 }), fitting],
        [rack('SRM 6')],
      );
      expect(result.removals[0]?.kind).toBe('wells');
      expect(result.removals[0].face).toBeUndefined();
      expect(result.surfaces).toContain(fitting);
      expect(
        frontFace(stripMesh(result.surfaces, G.Upper), undefined, -6, 35, 1)
          .depth,
      ).toBeCloseTo(3);
    },
  );
  itWithModels(
    'clears the nine matching wells molded into the Tundra Wolf forearm while keeping its actual seat and surrounding rim',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['tundra-wolf-2']);
      const rosters = new Map();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, MechConfiguration.BIPED));
      const pick = selectGalleryPrint(job, recipes, rosters, directory);
      expect(pick.asset.id).toBe('tundra-wolf-4');
      for (const { strip: result, original } of [pick.studio, pick.board]) {
        const root = result.removals.find((r) => r.location === L.LEFT_ARM)!;
        const { frame, wells } = root.face!;
        expect(wells).toHaveLength(9);
        const local = invertFrame(frame);
        const depth = applyFrame(local, root.center)[1];
        expect(depth).toBeCloseTo(-0.747, 3);
        const sample = (parts: readonly IMiniatureSurface[]) => {
          const mesh = stripMesh(parts, G.Upper);
          return (x: number, z: number) => {
            const [u, , v] = applyFrame(frame, [x, 0, z]);
            const hit = frontFace(mesh, undefined, u, v, 1);
            return applyFrame(local, [u, hit.depth, v])[1];
          };
        };
        const before = sample(original),
          after = sample(result.surfaces);
        // Sample the web between tubes too. The old pattern had nine
        // correct floors and a web still flush with the launcher's lip.
        for (const { x, z } of wells!) {
          expect(after(x, z)).toBeCloseTo(depth, 4);
          expect(after(x / 2, z / 2)).toBeCloseTo(depth, 4);
        }
        for (const x of [-3.1, 3.1]) {
          expect(before(x, 0)).toBeGreaterThan(0);
          expect(after(x, 0)).toBeCloseTo(before(x, 0), 10);
        }
        expect(root.capTriangles).toBeGreaterThan(0);
        expect(result.warnings).toEqual([]);
      }
    },
    90000,
  );
  it('excises four wells into the original rim, preserving the supporting shell, paint and opposite pose group', () => {
    const original = armor(),
      before = surfaceDigest(original);
    expect(manifold(original)).toBe(true);
    const r = strip(original);
    expect(r.warnings).toEqual([]);
    expect(r.removals).toEqual([
      expect.objectContaining({
        kind: 'wells',
        openings: 4,
        location: L.LEFT_TORSO,
        center: [-6, 3, 35],
        rear: false,
        removedTriangles: 96,
        capTriangles: 24,
      }),
    ]);
    expect(r.removals[0].reach).toBeUndefined();
    expect(r.removals[0].width).toBeCloseTo(3.2);
    expect(r.removals[0].height).toBeCloseTo(3.2);
    expect(r.surfaces).toContain(body[0]);
    expect(r.surfaces).toContain(body[1]);
    expect(manifold(r.surfaces)).toBe(true);
    const repaired = r.surfaces.filter((s) => s.material === M.Trim);
    expect(repaired.reduce((n, s) => n + s.indices.length / 3, 0)).toBe(152);
    expect(
      repaired.every((s) =>
        s.indices.every((v) => [3, -6].includes(s.positions[3 * v + 1])),
      ),
    ).toBe(true);
    expect(surfaceDigest(original)).toBe(before);
    expect(surfaceDigest(strip(original).surfaces)).toBe(
      surfaceDigest(r.surfaces),
    );
    expect(stripGalleryWeapons(r.surfaces, layout, [rack()]).removals).toEqual(
      [],
    );
  });
  it.each([false, true])(
    'uses the real tilted supporting face and facing (rear=%s)',
    (rear) => {
      const original = armor({ tilt: 0.23, rear });
      const result = strip(original, [rack('SRM 4', L.LEFT_TORSO, rear)]);
      expect(result.removals).toHaveLength(1);
      const cut = result.removals[0];
      expect(cut.kind).toBe('wells');
      expect(cut.center[1]).toBeCloseTo(rear ? -3 : 3);
      expect(cut.center[2]).toBeCloseTo(35);
      expect(manifold(result.surfaces)).toBe(true);
      expect(
        strip(original, [rack('SRM 4', L.LEFT_TORSO, !rear)]).removals,
      ).toEqual([]);
    },
  );
  it.each([
    { shield: M.Eye },
    { shield: M.Helmet },
    { shield: M.Glint },
    { open: true },
    { shallow: true },
    { slit: true },
    { narrow: true },
    { columns: 3 },
  ])('preserves an incomplete, protected or mismatched plate %o', (options) => {
    const source = [...body, ...armor(options)];
    const r = stripGalleryWeapons(source, layout, [rack()]);
    expect(r.removals).toEqual([]);
    expect(r.surfaces).toBe(source);
    expect(r.warnings).toContain('strip-launcher:Left Torso:front:0/1');
  });
  it('requires a unique physical plate and a single matching owner', () => {
    const plate = armor();
    expect(strip([...plate, ...armor({ z: 42 })]).removals).toEqual([]);
    for (const stock of [
      [rack('SRM 6')],
      [rack(), rack()],
      [rack(), rack('SRM 6')],
      [rack('SRM 4', L.RIGHT_TORSO)],
      [rack(), rack('Medium Laser')],
    ])
      expect(strip(plate, stock).removals).toEqual([]);
    expect(
      strip(plate.map((s) => ({ ...s, group: G.Lower }))).removals,
    ).toEqual([]);
  });
  it('retains a disjoint unresolved arm warning while repairing a torso rack', () => {
    const r = strip(armor(), [rack(), rack('Medium Laser', L.LEFT_ARM)]);
    expect(r.removals.map((w) => w.kind)).toEqual(['wells']);
    expect(r.warnings).toEqual(['strip-unresolved:Left Arm:front:0/1']);
  });
  it('keeps a high shoulder plate an unresolved arm could also claim', () => {
    const plate = armor({ z: 48 });
    for (let i = 0; i < plate[0].positions.length; i += 3)
      plate[0].positions[i] -= 5;
    expect(strip(plate).removals.map((w) => w.kind)).toEqual(['wells']);
    const r = strip(plate, [rack(), rack('Medium Laser', L.LEFT_ARM)]);
    expect(r.removals).toEqual([]);
    expect(r.warnings).toHaveLength(2);
  });
  it('does not fill through an intersecting detail or a hidden launcher', () => {
    for (const center of [
      [-7, 3, 34],
      [-6, 5, 35],
    ] as Vec3[]) {
      const blocker = surface(
        new BoxGeometry(0.3, 1, 0.3).translate(...center),
      );
      expect(strip([...armor(), blocker]).removals).toEqual([]);
    }
  });
});
