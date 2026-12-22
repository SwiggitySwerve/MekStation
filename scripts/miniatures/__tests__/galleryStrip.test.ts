/**
 * Baked weapon removal from converted artist surfaces.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Path,
  Shape,
  SphereGeometry,
  Vector3,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { SECTION_TREE } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
  type Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry } from '../gallery/types';

import { stripGalleryWeapons } from '../gallery/strip';

const geometry: IGalleryGeometry = {
  configuration: MechConfiguration.BIPED,
  sections: SECTION_TREE.map((n) => n.id),
  rigid: false,
  waist: 50,
  cockpit: [0, 6, 92, 8, 4],
};
const gun = (
  location: L,
  rear = false,
  name = 'Medium Laser',
): IMiniatureMount => ({
  instanceId: name + location,
  equipmentId: name,
  name,
  location,
  isRearMounted: rear,
});
function mesh(b: BufferGeometry, group: G, material: M): IMiniatureSurface {
  return {
    group,
    material,
    positions: Float32Array.from(b.getAttribute('position').array),
    normals: Float32Array.from(b.getAttribute('normal').array),
    indices: b.index
      ? Uint32Array.from(b.index.array)
      : Uint32Array.from(
          { length: b.getAttribute('position').count },
          (_, i) => i,
        ),
  };
}
function box(center: Vec3, size: Vec3, material = M.Armor, group = G.Upper) {
  return mesh(new BoxGeometry(...size).translate(...center), group, material);
}
const hull = [
  box([0, 0, 12.5], [9, 5, 25], M.Armor, G.Lower),
  box([0, 0, 37.5], [9, 5, 25]),
];
const arm = box([-12, 0, 33], [6, 6, 9]);
const barrel = box([-12, 6, 33], [2, 8, 2]);
const left = gun(L.LEFT_ARM);
/** A cylindrical opening along the axis hides the support behind the lens. */
function sleeve(openSide = false) {
  const shape = new Shape();
  shape.moveTo(-1.5, -1.5);
  shape.lineTo(1.5, -1.5);
  shape.lineTo(1.5, 1.5);
  if (openSide) {
    shape.lineTo(1.3, 1.5);
    shape.lineTo(1.3, -1.3);
    shape.lineTo(-1.3, -1.3);
    shape.lineTo(-1.3, 1.5);
  } else {
    const opening = new Path();
    opening.absarc(0, 0, 1.15, 0, Math.PI * 2, true);
    shape.holes.push(opening);
  }
  shape.lineTo(-1.5, 1.5);
  shape.closePath();
  return mesh(
    new ExtrudeGeometry(shape, { depth: 8, bevelEnabled: false })
      .rotateX(-Math.PI / 2)
      .translate(-12, 2, 33),
    G.Upper,
    M.Armor,
  );
}
const count = (surfaces: readonly IMiniatureSurface[]) =>
  surfaces.reduce((n, s) => n + s.indices.length / 3, 0);

// A tapered insert meets the inside of the sleeve near the arm but stops
// well short of the muzzle. The center ray hits it before the actual armor.
function taperedCore(z = 32.5, end = 0.25, base = 0.83) {
  return mesh(
    new CylinderGeometry(end, base, 5, 12).translate(-12, 5.15, z),
    G.Upper,
    M.Armor,
  );
}

/** The armored elbow and the long thin barrel share vertices at y=3. */
function fused(open = false, tilt = 0) {
  const p: number[] = [],
    i: number[] = [];
  for (const [y, r] of [
    [-3, 3],
    [3, 3],
    [3, 1],
    [11, 1],
  ]) {
    for (const [x, z] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      p.push(-12 + x * r + (y === 11 ? tilt : 0), y, 33 + z * r);
  }
  i.push(0, 1, 2, 0, 2, 3, 12, 14, 13, 12, 15, 14);
  for (let v = 0; v < 12; v++) {
    if (open && v === 10) continue;
    const j = v % 4 === 3 ? v - 3 : v + 1;
    i.push(v, v + 4, j + 4, v, j + 4, j);
  }
  const b = new BufferGeometry();
  b.setAttribute('position', new Float32BufferAttribute(p, 3));
  b.setIndex(i);
  b.computeVertexNormals();
  return mesh(b, G.Upper, M.Armor);
}

function panel(tilt = 0, firstRadius = 0.55, columns = 3) {
  const shape = new Shape();
  const edge = (columns - 1) * 0.75;
  shape.moveTo(-edge - 1, -1.75);
  shape.lineTo(edge + 1, -1.75);
  shape.lineTo(edge + 1, 1.75);
  shape.lineTo(-edge - 1, 1.75);
  shape.closePath();
  const back = shape.clone();
  for (let x = -edge; x <= edge; x += 1.5)
    for (const z of [-0.75, 0.75]) {
      const hole = new Path();
      hole.absellipse(
        x,
        z,
        0.55,
        shape.holes.length ? 0.55 : firstRadius,
        0,
        Math.PI * 2,
        true,
        0,
      );
      shape.holes.push(hole);
    }
  const part = (s: Shape, depth: number, offset: number) =>
    mesh(
      new ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 6 })
        .translate(0, 0, offset)
        .rotateX(-Math.PI / 2 + tilt)
        .translate(-12, 2.5, 33),
      G.Upper,
      M.Armor,
    );
  return merge([part(shape, 2, 0), part(back, 1, -1)])[0];
}

/** Six raised tube ends and a thin perimeter join a plate at y=3.5.
 * The plate itself is welded into the much larger housing at y=3. */
function fusedRack() {
  const backing = mesh(
    new BoxGeometry(6, 0.5, 4, 12, 1, 8).translate(-12, 3.25, 33),
    G.Upper,
    M.Armor,
  );
  const parts = [
    ...hull,
    box([-11, 0, 31], [8, 6, 8]),
    backing,
    box([-12, 4, 31.125], [6, 1, 0.25]),
    box([-12, 4, 34.875], [6, 1, 0.25]),
    box([-14.875, 4, 33], [0.25, 1, 4]),
    box([-9.125, 4, 33], [0.25, 1, 4]),
  ];
  for (const x of [-14, -12, -10])
    for (const z of [32, 34]) parts.push(box([x, 4, z], [1, 1, 1]));
  return parts;
}

describe('stripGalleryWeapons', () => {
  it('takes a flush lens or a full-length liner together with a supported barrel, exposing the actual arm socket', () => {
    const outer = sleeve();
    const lens = mesh(
      new SphereGeometry(1.2).translate(-12, 8.8, 33),
      G.Upper,
      M.Armor,
    );
    const liner = mesh(
      new CylinderGeometry(1.18, 1.18, 7.5, 16).translate(-12, 6, 33),
      G.Upper,
      M.Armor,
    );
    for (const inner of [lens, liner]) {
      for (const pair of [
        [outer, inner],
        [inner, outer],
      ]) {
        const source = [...hull, arm, ...pair];
        const digest = surfaceDigest(source);
        const result = stripGalleryWeapons(source, geometry, [left]);
        expect(result.warnings).toEqual([]);
        expect(result.removals).toEqual([
          expect.objectContaining({
            width: 3,
            height: 3,
            center: [-12, 3, 33],
            removedTriangles: count(pair),
          }),
        ]);
        expect(result.surfaces).toEqual([...hull, arm]);
        expect(surfaceDigest(source)).toBe(digest);
      }
    }
  });

  it('takes a recessed tapered core with the sleeve and measures the actual arm, in both directions', () => {
    // A closed outer print hides the insert until the sleeve comes off.
    const closed = mesh(
      new CylinderGeometry(1.5, 1.5, 8, 4).translate(-12, 6, 33),
      G.Upper,
      M.Armor,
    );
    for (const rear of [false, true]) {
      const pair = [closed, taperedCore()].map((s) => ({
        ...s,
        positions: s.positions.map((n, i) => (rear && i % 3 === 1 ? -n : n)),
      }));
      const source = [...hull, arm, ...pair];
      const original = surfaceDigest(source);
      const result = stripGalleryWeapons(source, geometry, [
        gun(L.LEFT_ARM, rear),
      ]);
      expect(result.warnings).toEqual([]);
      expect(result.removals).toEqual([
        expect.objectContaining({
          center: [-12, rear ? -3 : 3, 33],
          removedTriangles: count(pair),
        }),
      ]);
      expect(result.surfaces).toEqual([...hull, arm]);
      expect(surfaceDigest(source)).toBe(original);
    }
  });

  it('removes an offset tapered liner visible behind the sleeve along its own axis', () => {
    const outer = box([-12, 6, 33], [3, 8, 3]);
    // The open edge projects 0.2 below the sleeve and misses its center ray.
    const core = taperedCore(32, 0.2, 0.7);
    for (const rear of [false, true]) {
      const pair = [outer, core].map((s) => ({
        ...s,
        positions: s.positions.map((n, i) => (rear && i % 3 === 1 ? -n : n)),
      }));
      const source = [...hull, arm, ...pair];
      const result = stripGalleryWeapons(source, geometry, [
        gun(L.LEFT_ARM, rear),
      ]);
      expect(result.removals).toEqual([
        expect.objectContaining({
          center: [-12, rear ? -3 : 3, 33],
          removedTriangles: count(pair),
        }),
      ]);
      expect(result.surfaces).toEqual([...hull, arm]);
    }
  });

  it('refuses an offset liner with a third attachment or a protected face', () => {
    const outer = box([-12, 6, 33], [3, 8, 3]);
    const core = taperedCore(32, 0.2, 0.7);
    const third = box([-12, 3.8, 31.4], [0.2, 0.3, 0.4]);
    for (const parts of [[core, third], [{ ...core, material: M.Helmet }]]) {
      const source = [...hull, arm, outer, ...parts];
      const result = stripGalleryWeapons(source, geometry, [left]);
      expect(result.removals).toEqual([]);
      expect(result.surfaces).toBe(source);
    }
  });

  it('keeps a non-contacting, straight, protected or unsupported core out of a paired removal', () => {
    const outer = sleeve();
    const inner = taperedCore();
    for (const parts of [
      [arm, outer, taperedCore(32.58, 0.25, 0.68)],
      [arm, outer, taperedCore(32.5, 0.83)],
      [arm, outer, { ...inner, material: M.Glint }],
      [outer, inner],
      // The first backing stops short of the core. The second is narrower
      // than the sleeve and could itself be another tube.
      [box([-12, -0.6, 33], [6, 6, 9]), outer, inner],
      [box([-12, 0, 33], [2.4, 6, 4]), outer, inner],
    ]) {
      const source = [...hull, ...parts];
      const result = stripGalleryWeapons(source, geometry, [left]);
      expect(result.removals).toEqual([]);
      expect(result.surfaces).toBe(source);
    }
  });

  it('leaves an insert alone without a retaining rim, centered lens or independent support, and protects eyes', () => {
    const lensAt = (x: number) =>
      mesh(new SphereGeometry(1.2).translate(x, 8.8, 33), G.Upper, M.Armor);
    const outer = sleeve(),
      lens = lensAt(-12);
    for (const parts of [
      [arm, sleeve(true), lens],
      [arm, outer, lensAt(-12.28)],
      [arm, outer, { ...lens, material: M.Eye }],
      [outer, lens],
    ]) {
      const source = [...hull, ...parts];
      const result = stripGalleryWeapons(source, geometry, [left]);
      expect(result.removals).toEqual([]);
      expect(result.surfaces).toBe(source);
    }
  });

  it('keeps a recessed pair distinct from a neighboring gun and follows the requested facing', () => {
    const front = [
      sleeve(),
      mesh(new SphereGeometry(1.2).translate(-12, 8.8, 33), G.Upper, M.Armor),
    ];
    const extra = box([-12, 6, 36.5], [1.2, 8, 1.2]);
    const competing = stripGalleryWeapons(
      [...hull, arm, ...front, extra],
      geometry,
      [left],
    );
    expect(competing.removals).toEqual([]);
    expect(competing.warnings).toEqual(['strip-ambiguous:Left Arm:front:2/1']);
    const rear = front.map((s) => ({
      ...s,
      positions: s.positions.map((n, i) => (i % 3 === 1 ? -n : n)),
    }));
    const result = stripGalleryWeapons(
      [...hull, arm, ...front, ...rear],
      geometry,
      [gun(L.LEFT_ARM, true)],
    );
    expect(result.removals).toEqual([
      expect.objectContaining({ center: [-12, -3, 33], rear: true }),
    ]);
    expect(result.surfaces).toEqual([...hull, arm, ...front]);
  });

  it('does not prefer a separate barrel over a competing fused barrel on another shell', () => {
    const separate = [
      box([-12, 0, 40], [6, 6, 6]),
      box([-12, 6, 40], [2, 8, 2]),
    ];
    const from = (parts: IMiniatureSurface[]) =>
      stripGalleryWeapons([...hull, ...parts], geometry, [left]);
    expect(from(separate).removals.map((r) => r.kind)).toEqual(['shell']);
    expect(from([fused()]).removals.map((r) => r.kind)).toEqual(['trim']);
    const both = [...hull, fused(), ...separate];
    const result = stripGalleryWeapons(both, geometry, [left]);
    expect(result.removals).toEqual([]);
    expect(result.warnings).toContain('strip-ambiguous:Left Arm:front:2/1');
    expect(result.surfaces).toBe(both);
    const protectedBarrel = { ...fused(), material: M.Helmet };
    const safe = from([protectedBarrel, ...separate]);
    expect(safe.removals.map((r) => r.kind)).toEqual(['shell']);
    expect(safe.surfaces).toContain(protectedBarrel);
  });

  it('locates forward-facing inserts on swept-back pods behind the waist bearing', () => {
    const insert = panel();
    for (let i = 1; i < insert.positions.length; i += 3)
      insert.positions[i] -= 6;
    const housing = box([-12, -6, 33], [6, 6, 9]);
    const source = [...hull, housing, insert];
    const match = stripGalleryWeapons(source, geometry, [
      gun(L.LEFT_ARM, false, 'SRM 6'),
    ]);
    expect(match.removals).toEqual([
      expect.objectContaining({
        openings: 6,
        reach: 1.5,
        center: [-12, -3, 33],
      }),
    ]);
    expect(match.surfaces).toEqual([...hull, housing]);
    expect(
      stripGalleryWeapons(source, geometry, [gun(L.LEFT_ARM, true, 'SRM 6')])
        .removals,
    ).toEqual([]);
    expect(
      stripGalleryWeapons([...hull, insert], geometry, [
        gun(L.LEFT_ARM, false, 'SRM 6'),
      ]).removals,
    ).toEqual([]);
  });

  it('admits a slightly inset side-torso collar only if a center mount cannot claim it', () => {
    const tucked = box([4.1, 6, 33], [2, 8, 2]);
    const source = [...hull, tucked, arm, box([12, 0, 33], [6, 6, 9])];
    const side = gun(L.RIGHT_TORSO);
    const only = stripGalleryWeapons(source, geometry, [side]);
    expect(only.removals.map((r) => r.location)).toEqual([L.RIGHT_TORSO]);
    const contested = stripGalleryWeapons(source, geometry, [
      side,
      gun(L.CENTER_TORSO),
    ]);
    expect(contested.removals.map((r) => r.location)).toEqual([L.CENTER_TORSO]);
    expect(contested.warnings.join(' ')).toContain('Right Torso');
    const center = box([1, 6, 33], [2, 8, 2]);
    expect(
      stripGalleryWeapons([...hull, center, arm], geometry, [side]).removals,
    ).toEqual([]);
  });

  it('resolves narrow high-count inserts while keeping oversized or mismatched racks', () => {
    // The wide rack overlaps both the arm and torso. It cannot be the
    // only thing holding them together after the operation.
    const shoulder = box([-6.5, 0, 33], [6, 2, 2]);
    expect(
      stripGalleryWeapons([...hull, arm, panel(0, 0.27, 10)], geometry, [
        gun(L.LEFT_ARM, false, 'LRM 20'),
      ]).removals,
    ).toEqual([]);
    const probe = (columns: number, name: string) =>
      stripGalleryWeapons(
        [...hull, arm, shoulder, panel(0, 0.27, columns)],
        geometry,
        [gun(L.LEFT_ARM, false, name)],
      );
    const matched = probe(10, 'LRM 20');
    expect(matched.removals).toHaveLength(1);
    expect(matched.surfaces).toEqual([...hull, arm, shoulder]);
    expect(probe(10, 'LRM 15').removals).toEqual([]);
    expect(probe(15, 'MRM 30').removals).toEqual([]);
  });

  it('takes two equal mortar tubes back to a single shared collar on their welded shell', () => {
    const receiver = box([-10.5, 0, 30.5], [8, 6, 8]);
    const base = mesh(
      new BoxGeometry(5, 0.6, 3, 20, 1, 12).translate(-12, 3.3, 33),
      G.Upper,
      M.Armor,
    );
    const source = [
      ...hull,
      receiver,
      base,
      box([-13, 6.6, 33], [1.5, 6, 1.5]),
      box([-11, 6.6, 33], [1.5, 6, 1.5]),
    ];
    const result = stripGalleryWeapons(source, geometry, [
      gun(L.LEFT_ARM, false, 'Mech Mortar 4'),
    ]);
    expect(result.removals).toHaveLength(1);
    expect(result.removals[0].width).toBeCloseTo(5);
    expect(result.removals[0].capTriangles).toBeGreaterThan(0);
    expect(result.surfaces).toContain(receiver);
    expect(
      result.surfaces.every((s) =>
        s.indices.every((v) => s.positions[3 * v + 1] < 3.6),
      ),
    ).toBe(true);
    expect(stripGalleryWeapons(source, geometry, [left]).removals).toEqual([]);
  });

  it('inspects the launcher face directly when the whole insert is pitched and yawed', () => {
    const rack = panel(Math.PI / 7);
    const pos = rack.positions;
    const v = new Vector3(),
      center = new Vector3(-12, 2.5, 33),
      axis = new Vector3(0, 0, 1);
    for (let i = 0; i < pos.length; i += 3) {
      v.fromArray(pos, i)
        .sub(center)
        .applyAxisAngle(axis, 0.29)
        .add(center)
        .toArray(pos, i);
    }
    const probe = (name: string) =>
      stripGalleryWeapons([...hull, arm, rack], geometry, [
        gun(L.LEFT_ARM, false, name),
      ]);
    expect(probe('SRM 6').removals).toHaveLength(1);
    expect(probe('SRM 2').removals).toHaveLength(0);
  });

  it('accepts a high shoulder rack at the lateral edge of its side torso', () => {
    const rack = panel();
    for (let i = 2; i < rack.positions.length; i += 3) rack.positions[i] += 11;
    const source = [
      ...hull,
      box([-12, 0, 44], [6, 6, 8]),
      box([0, 0, 36], [40, 2, 5]),
      rack,
    ];
    const result = stripGalleryWeapons(
      source,
      { ...geometry, cockpit: [0, 5, 72, 6, -5] },
      [gun(L.LEFT_TORSO, false, 'SRM 6')],
    );
    expect(result.removals).toEqual([
      expect.objectContaining({ location: L.LEFT_TORSO }),
    ]);
  });

  it('keeps competing candidates even when one projects farther than its neighbor', () => {
    const source = [
      ...hull,
      arm,
      box([-13.5, 6, 33], [1.5, 8, 1.5]),
      box([-10.5, 4.5, 33], [1.5, 5, 1.5]),
    ];
    const result = stripGalleryWeapons(source, geometry, [left]);
    expect(result.warnings.join(' ')).toContain('ambiguous');
    expect(result.removals).toEqual([]);
  });

  it('follows the lower cockpit on a turreted print while protecting the visor and upper group', () => {
    const eye = box([0, 1, 33], [6, 2, 1], M.Eye, G.Lower);
    const chin = box([0, 0, 30], [8, 6, 5], M.Armor, G.Lower);
    const chinGun = box([-2, 6, 31], [1.5, 8, 1.5], M.Armor, G.Lower);
    const turret = { ...chinGun, group: G.Upper };
    const source = [...hull, eye, chin, chinGun, turret];
    const result = stripGalleryWeapons(
      source,
      { ...geometry, waist: 75, cockpit: [0, 0, 66, 8, -5] },
      [gun(L.HEAD)],
    );
    expect(result.removals).toEqual([
      expect.objectContaining({ location: L.HEAD, center: [-2, 3, 31] }),
    ]);
    expect(result.surfaces).toEqual([...hull, eye, chin, turret]);
  });

  it('removes small fittings on the sleeve but keeps those attached at the collar', () => {
    const studs = [4.5, 6.5, 8.5].map((y) =>
      box([-12.7, y, 33], [0.64, 0.66, 0.64]),
    );
    const collar = box([-11.3, 3, 33], [0.64, 0.66, 0.64]);
    const result = stripGalleryWeapons(
      [...hull, arm, barrel, ...studs, collar],
      geometry,
      [left],
    );
    expect(result.removals).toEqual([
      expect.objectContaining({ removedTriangles: 48 }),
    ]);
    expect(result.surfaces).toEqual([...hull, arm, collar]);
  });

  it('takes slightly proud barrel studs only with exclusive triangle contact, including protected studs in the removal veto', () => {
    const proud = box([-11.2, 5, 33], [0.64, 0.64, 0.64]);
    const loose = box([-10.9, 6, 33], [0.1, 0.1, 0.1]);
    const shared = box([-11.2, 8, 33], [0.64, 0.64, 0.64]);
    const armor = box([-10.8, 8, 33], [0.3, 1.8, 1.2]);
    // The shared stud cannot hold a disconnected patch of armor in air.
    const brace = box([-10.62, 5.5, 33], [0.3, 6, 1.2]);
    const unsupported = [...hull, arm, barrel, proud, loose, shared, armor];
    expect(stripGalleryWeapons(unsupported, geometry, [left]).removals).toEqual(
      [],
    );
    const result = stripGalleryWeapons([...unsupported, brace], geometry, [
      left,
    ]);
    expect(result.removals).toEqual([
      expect.objectContaining({ removedTriangles: 24 }),
    ]);
    expect(result.surfaces).toEqual([
      ...hull,
      arm,
      loose,
      shared,
      armor,
      brace,
    ]);
    const source = [...hull, arm, barrel, { ...proud, material: M.Glint }];
    const protectedResult = stripGalleryWeapons(source, geometry, [left]);
    expect(protectedResult.removals).toEqual([]);
    expect(protectedResult.surfaces).toBe(source);
  });

  it('takes the narrow tubes nested in a muzzle with its sleeve without moving nearby detail', () => {
    const sleeve = box([-12, 5.5, 33], [1.8, 7, 1.8]);
    const rods = [
      [-0.3, 0],
      [0.3, 0],
      [0, 0.3],
      [0, -0.3],
    ].map(([x, z]) => box([-12 + x, 7.5, 33 + z], [0.35, 3.4, 0.35]));
    const antenna = box([-10.5, 7.5, 33], [0.35, 3.4, 0.35]);
    const source = [...hull, arm, sleeve, ...rods, antenna];
    const result = stripGalleryWeapons(source, geometry, [left]);
    expect(result.removals).toEqual([
      expect.objectContaining({ removedTriangles: 60 }),
    ]);
    expect(result.surfaces).toEqual([...hull, arm, antenna]);
    const protectedTip = { ...rods[0], material: M.Eye };
    const unsafe = stripGalleryWeapons(
      [...hull, arm, sleeve, protectedTip],
      geometry,
      [left],
    );
    expect(unsafe.removals).toEqual([]);
  });

  it('trims a fused rack behind its raised tubes only when the entire cluster matches the roster', () => {
    const source = fusedRack();
    const result = stripGalleryWeapons(source, geometry, [
      gun(L.LEFT_ARM, false, 'SRM 6'),
    ]);
    expect(result.removals).toHaveLength(1);
    const cut = result.removals[0];
    expect(cut.kind).toBe('trim');
    expect(cut.openings).toBe(6);
    expect(cut.capTriangles).toBeGreaterThan(0);
    expect(cut.center[1]).toBeGreaterThan(3);
    expect(cut.center[1]).toBeLessThan(3.5);
    expect(cut.width).toBeCloseTo(6);
    expect(cut.height).toBeCloseTo(4);
    expect(result.surfaces).toContain(source[2]);
    expect(
      result.surfaces.every((s) =>
        s.indices.every((v) => s.positions[v * 3 + 1] < 3.5),
      ),
    ).toBe(true);

    const wrongCount = stripGalleryWeapons(source, geometry, [
      gun(L.LEFT_ARM, false, 'SRM 4'),
    ]);
    expect(wrongCount.removals).toEqual([]);
    expect(wrongCount.surfaces).toBe(source);
  });

  it('keeps a hand whose narrow wrist supports a short palm-shaped projection', () => {
    const hand = fused();
    const p = hand.positions;
    for (let i = 0; i < p.length; i += 3) {
      const scale = i < 24 ? 0.85 : 1.6;
      p[i] = -12 + (p[i] + 12) * scale;
      p[i + 1] = p[i + 1] === 11 ? 7.4 : p[i + 1] === -3 ? 1.9 : 3;
      p[i + 2] = 33 + (p[i + 2] - 33) * scale;
    }
    const source = [...hull, hand];
    const result = stripGalleryWeapons(source, geometry, [left]);
    expect(result.removals).toEqual([]);
    expect(result.surfaces).toBe(source);
  });

  it('clears nearby raised armor before trimming a barrel on the same shell', () => {
    const ridge = box([-13.375, 3.25, 34.875], [3.25, 0.5, 2.25]);
    const result = stripGalleryWeapons([...hull, fused(), ridge], geometry, [
      left,
    ]);
    expect(result.removals).toHaveLength(1);
    expect(result.removals[0].center[1]).toBeGreaterThan(3.5);
    expect(result.removals[0].center[1]).toBeLessThan(4);
    expect(
      result.surfaces.some((s) =>
        s.positions.some((n, i) => i % 3 === 1 && n === 3.5),
      ),
    ).toBe(true);
  });

  it('finds all recessed tubes on a pitched launcher face', () => {
    const source = [...hull, arm, panel(Math.PI / 10)];
    const result = stripGalleryWeapons(source, geometry, [
      gun(L.LEFT_ARM, false, 'SRM 6'),
    ]);
    expect(result.removals).toHaveLength(1);
    expect(count(result.surfaces)).toBe(count([...hull, arm]));
  });

  it('allows a partially flattened opening on a low-detail plate but rejects a hairline vent', () => {
    const probe = (r: number) =>
      stripGalleryWeapons([...hull, arm, panel(0, r)], geometry, [
        gun(L.LEFT_ARM, false, 'SRM 6'),
      ]);
    expect(probe(0.218).removals).toHaveLength(1);
    expect(probe(0.1).removals).toHaveLength(0);
  });

  it('measures an angled fused barrel at its base instead of clipping it halfway down the tube', () => {
    const result = stripGalleryWeapons([...hull, fused(false, 3.5)], geometry, [
      left,
    ]);
    expect(result.removals).toHaveLength(1);
    const cut = result.removals[0];
    expect(cut.kind).toBe('trim');
    expect(cut.center[1]).toBeLessThan(4);
    expect(cut.width).toBeCloseTo(2);
    expect(Math.abs(cut.center[0] + 12)).toBeLessThan(0.5);
  });

  it('allows a long wide cannon but keeps a similarly wide armored hand', () => {
    const hand = box([-12, 7, 33], [5.3, 10, 5.3]);
    const gun = box([-12, 10, 33], [5.3, 18, 5.3]);
    expect(
      stripGalleryWeapons([...hull, arm, hand], geometry, [left]).removals,
    ).toHaveLength(0);
    expect(
      stripGalleryWeapons([...hull, arm, gun], geometry, [left]).removals,
    ).toHaveLength(1);
  });

  it('measures a narrow round socket at the actual barrel edge on either facing', () => {
    // Four probes just outside the tip miss the thin circular lip entirely.
    for (const rear of [false, true]) {
      const sign = rear ? -1 : 1;
      const socket = mesh(
        new CylinderGeometry(1.04, 1.04, 8, 24).translate(-12, sign * 5.5, 33),
        G.Upper,
        M.Frame,
      );
      const lens = mesh(
        new CylinderGeometry(1, 1, 6, 16).translate(-12, sign * 7, 33),
        G.Upper,
        M.Armor,
      );
      const source = [...hull, arm, socket, lens];
      const original = surfaceDigest(source);
      const result = stripGalleryWeapons(source, geometry, [
        gun(L.LEFT_ARM, rear),
      ]);
      expect(result.warnings).toEqual([]);
      expect(result.removals).toEqual([
        expect.objectContaining({
          center: [-12, sign * 9.5, 33],
          removedTriangles: count([lens]),
        }),
      ]);
      expect(result.surfaces).toEqual([...hull, arm, socket]);
      expect(surfaceDigest(source)).toBe(original);
    }
  });

  it('leaves a round insert in place if its lip is split across rails, protected or contested', () => {
    const lens = mesh(
      new CylinderGeometry(1, 1, 6, 16).translate(-12, 7, 33),
      G.Upper,
      M.Armor,
    );
    const socket = box([-12, 5.5, 33], [2.08, 8, 2.08]);
    const split = [-0.74, 0, 0.74].map((dx) =>
      box([-12 + dx, 5.5, 33], [0.6, 8, 2.08]),
    );
    const diamond = mesh(
      new CylinderGeometry(1.04, 1.04, 8, 4).translate(-12, 5.5, 33),
      G.Upper,
      M.Frame,
    );
    for (const parts of [
      [diamond, lens],
      [...split, lens],
      [socket, { ...lens, material: M.Glint }],
      [socket, box([-12, 8.5, 33], [2, 3, 2])],
      [socket, box([-12, 6.8, 33], [2, 6.4, 0.8])],
    ]) {
      const source = [...hull, arm, ...parts];
      expect(stripGalleryWeapons(source, geometry, [left]).surfaces).toBe(
        source,
      );
    }
    const competitor = box([-12, 7, 36], [1, 9, 1]);
    const source = [...hull, arm, socket, lens, competitor];
    const result = stripGalleryWeapons(source, geometry, [left]);
    expect(result.warnings).toEqual(['strip-ambiguous:Left Arm:front:2/1']);
    expect(result.surfaces).toBe(source);
  });

  it('keeps the sleeve of a deeply recessed laser, removing only the exposed lens', () => {
    const sleeve = box([-12, 5.5, 33], [3, 8, 3]);
    const inset = box([-12, 7.25, 33], [2, 5, 2]);
    const result = stripGalleryWeapons(
      [...hull, arm, sleeve, inset],
      geometry,
      [left],
    );
    expect(result.removals).toEqual([
      expect.objectContaining({ width: 2, center: [-12, 9.5, 33] }),
    ]);
    expect(count(result.surfaces)).toBe(count([...hull, arm, sleeve]));
    expect(result.surfaces[3]).toBe(sleeve);
  });

  it('recognizes a removable launcher insert with six separate wells and keeps the surrounding pod', () => {
    const insert = panel();
    const result = stripGalleryWeapons([...hull, arm, insert], geometry, [
      gun(L.LEFT_ARM, false, 'SRM 6'),
    ]);
    expect(result.removals).toEqual([
      expect.objectContaining({
        kind: 'shell',
        width: 5,
        center: [-12, 3, 33],
      }),
    ]);
    expect(count(result.surfaces)).toBe(count([...hull, arm]));
    expect(result.warnings).toEqual([]);
    const mismatch = stripGalleryWeapons([...hull, arm, insert], geometry, [
      gun(L.LEFT_ARM, false, 'LRM 15'),
    ]);
    expect(mismatch.removals).toHaveLength(0);
    expect(mismatch.warnings.join(' ')).toContain(L.LEFT_ARM);
  });

  it('welds paint islands by position and removes just the supported barrel, preserving the artist mesh', () => {
    const a = {
      ...barrel,
      indices: barrel.indices.slice(0, 18),
      material: M.Trim,
    };
    const b = { ...barrel, indices: barrel.indices.slice(18) };
    const opposite = box([12, 6, 33], [2, 8, 2]);
    const source = merge([...hull, arm, a, b, opposite]);
    const before = surfaceDigest(source);
    const result = stripGalleryWeapons(source, geometry, [left]);
    expect(surfaceDigest(source)).toBe(before);
    expect(result.removals).toEqual([
      expect.objectContaining({
        kind: 'shell',
        location: L.LEFT_ARM,
        rear: false,
        center: [-12, 3, 33],
        width: 2,
        height: 2,
        removedTriangles: 12,
        capTriangles: 0,
      }),
    ]);
    expect(count(result.surfaces)).toBe(count(source) - 12);
    expect(result.warnings).toEqual([]);
    expect(result.surfaces[0]).toBe(source[0]);
    expect(
      surfaceDigest(stripGalleryWeapons(source, geometry, [left]).surfaces),
    ).toBe(surfaceDigest(result.surfaces));
  });

  it('cuts a fused weapon at its collar, preserving the elbow and closing the hole with frame triangles', () => {
    const result = stripGalleryWeapons([...hull, fused()], geometry, [left]);
    expect(result.removals).toHaveLength(1);
    const cut = result.removals[0];
    expect(cut.kind).toBe('trim');
    expect(cut.center[1]).toBeGreaterThanOrEqual(3);
    expect(cut.center[1]).toBeLessThan(4);
    expect(cut.capTriangles).toBeGreaterThan(0);
    expect(result.surfaces.some((s) => s.material === M.Frame)).toBe(true);
    for (const s of result.surfaces) {
      expect(s.normals.length).toBe(s.positions.length);
      expect(s.normals.every(Number.isFinite)).toBe(true);
      for (const v of s.indices)
        if (s.positions[v * 3] < -9)
          expect(s.positions[v * 3 + 1]).toBeLessThan(4);
    }
  });

  it('rejects a fused barrel with an open seam instead of leaving an uncapped cut', () => {
    const source = [...hull, fused(true)];
    const result = stripGalleryWeapons(source, geometry, [left]);
    expect(result.removals).toHaveLength(0);
    expect(result.surfaces).toBe(source);
    expect(result.warnings.join(' ')).toContain(L.LEFT_ARM);
  });

  it('only removes the designated rear weapon on a rigid model', () => {
    const rear = box([0, -6, 33], [2, 8, 2]);
    const front = box([0, 6, 33], [2, 8, 2]);
    const source = [...hull, rear, front].map((s) => ({
      ...s,
      group: G.Lower,
    }));
    const result = stripGalleryWeapons(source, { ...geometry, rigid: true }, [
      gun(L.CENTER_TORSO, true),
    ]);
    expect(result.removals).toEqual([
      expect.objectContaining({ rear: true, center: [0, -2.5, 33] }),
    ]);
    expect(count(result.surfaces)).toBe(count(source) - 12);
    expect(
      result.surfaces.some((s) =>
        s.positions.some((n, i) => i % 3 === 1 && n === 10),
      ),
    ).toBe(true);
  });

  it('keeps feet, a visor, bulky forearms and unsupported fragments, even if painted as weapons', () => {
    const foot = box([-3, 6, 4], [2, 8, 2], M.Weapon, G.Lower);
    const visor = box([0, 6, 46], [2, 8, 2], M.Eye);
    const hand = box([-12, 7, 33], [6, 10, 6], M.Weapon);
    const loose = box([12, 7, 33], [2, 8, 2], M.Weapon);
    const source = [...hull, foot, visor, arm, hand, loose];
    const result = stripGalleryWeapons(source, geometry, [
      left,
      gun(L.HEAD),
      gun(L.RIGHT_ARM),
      gun(L.LEFT_LEG),
    ]);
    expect(result.surfaces).toBe(source);
    expect(result.warnings.join(' ')).toContain(L.RIGHT_ARM);
    expect(result.removals).toEqual([]);
  });

  it('does not guess between two equally plausible barrels and retains an unarmed hull by reference', () => {
    const source = [
      ...hull,
      arm,
      box([-13.5, 6, 33], [1.5, 8, 1.5]),
      box([-10.5, 6, 33], [1.5, 8, 1.5]),
    ];
    const result = stripGalleryWeapons(source, geometry, [left]);
    expect(result.removals).toEqual([]);
    expect(result.warnings.join(' ')).toMatch(/ambiguous/);
    expect(
      stripGalleryWeapons(source, geometry, [
        left,
        { ...left, instanceId: 'other' },
      ]).removals,
    ).toHaveLength(2);
    const ignored = stripGalleryWeapons(source, geometry, [
      gun(L.LEFT_ARM, false, 'Heat Sink'),
    ]);
    expect(ignored.surfaces).toBe(source);
    expect(ignored.removals).toEqual([]);
  });

  it('does not mistake a flat piece of armor for a missile plate or silently accept a missing gun', () => {
    const source = [...hull, arm, box([-12, 3.25, 33], [4, 1, 5], M.Weapon)];
    const result = stripGalleryWeapons(source, geometry, [
      gun(L.LEFT_ARM, false, 'LRM 15'),
      gun(L.RIGHT_TORSO),
    ]);
    expect(result.removals).toEqual([]);
    expect(result.warnings.join(' ')).toContain(L.RIGHT_TORSO);
    expect(result.warnings.join(' ')).toContain(L.LEFT_ARM);
  });
});
