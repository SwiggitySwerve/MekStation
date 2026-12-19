/**
 * Leg seats: a seat's geometry belongs to its `parent` pose group, its
 * prepared contact is judged against that group alone, and a seat fixed to
 * the legs must stay clear of everything that turns above it at every torso
 * twist the game's pose code draws. Upper seats keep their exact bytes.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IModelTreatment } from '../convert';

import {
  encodeLevel,
  placeAssembly,
  type IPlacedSeat,
  type IPreparedLevel,
} from '../mounts/assemble';
import { BODY_DIRECTORY, PROFILES, readBodyRecipe } from '../mounts/bodies';
import { measureContact, sweptSeats, TWIST_STEPS } from '../mounts/checks';
import {
  recipeErrors,
  type IMountRecipe,
  type IOccupant,
  type ISeat,
} from '../mounts/contract';
import { MountLevel, surfaceDigest } from '../mounts/geometry';
import { enumerateShells, type ILoadedSource } from '../mounts/source';

type Box = readonly [V3, V3];

/** A closed box surface, twelve triangles, unit normals from its centre. */
function box(group: G, material: M, [lo, hi]: Box): IMiniatureSurface {
  const positions: number[] = [],
    normals: number[] = [];
  for (let k = 0; k < 8; k++) {
    const p = [0, 1, 2].map((a) => ((k >> a) & 1 ? hi[a] : lo[a]));
    const d = p.map((v, a) => v - (lo[a] + hi[a]) / 2);
    const n = Math.hypot(...d);
    positions.push(...p);
    normals.push(...d.map((v) => v / n));
  }
  // Two triangles per face, corners indexed by their x, y, z bits.
  const faces = [
    [0, 2, 6, 4],
    [1, 5, 7, 3],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 1, 3, 2],
    [4, 6, 7, 5],
  ];
  const indices = faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
  return {
    group,
    material,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from(indices),
  };
}

// A twenty-unit figure in body units: a leg under a torso, and an arm
// hanging beside the torso at 60 degrees around the twist axis, low enough
// to pass the shin when the torso turns.
const LEG: Box = [
  [1, -1, 0],
  [3, 1, 5],
];
const TORSO: Box = [
  [-3, -2, 5],
  [3, 2, 10],
];
const ARM_AT = (r: number, z0: number, z1: number): Box => {
  const x = r * Math.cos(Math.PI / 3),
    y = r * Math.sin(Math.PI / 3);
  return [
    [x - 0.5, y - 0.5, z0],
    [x + 0.5, y + 0.5, z1],
  ];
};

function prepared(withArm = true): IPreparedLevel {
  return {
    level: MountLevel.Board,
    base: [
      box(G.Lower, M.Armor, LEG),
      box(G.Upper, M.Armor, TORSO),
      ...(withArm ? [box(G.Upper, M.Frame, ARM_AT(3.4, 3, 9))] : []),
    ],
    unit: 1,
    height: 10,
    treatment: {} as IModelTreatment,
    toBody: (p) => [p[0], p[1], p[2]],
  };
}

/** The print: shell 0 is the leg, shell 1 the torso. */
const SOURCE: ILoadedSource = (() => {
  const parts = [box(G.Lower, M.Armor, LEG), box(G.Upper, M.Armor, TORSO)];
  const positions = Float32Array.from(parts.flatMap((p) => [...p.positions]));
  const indices = Uint32Array.from(
    parts.flatMap((p, i) => [...p.indices].map((k) => k + 8 * i)),
  );
  return {
    modelId: 'synthetic',
    sha256: 'a'.repeat(64),
    positions,
    indices,
    shells: enumerateShells(positions, indices),
    recipe: undefined as never,
    model: undefined as never,
    tonnage: 20,
    treatment: {} as IModelTreatment,
  };
})();

const plug = { id: 'weapon-plug', revision: 1 };
const block = (name: string, material: M, size = 1) => ({
  kind: 'block',
  name,
  material,
  center: [0, 0, 0],
  size: [size, size, size],
  edge: 0.25,
  round: 0.3,
});
/** A one-unit pod on a fixture, plus a bracket with one covered port, so
 * the module, fixture and child-seat paths of placement all run. */
const CARRIERS = [
  {
    id: 'test-pod',
    revision: 1,
    kind: 'cover',
    plug,
    primitives: [block('pod', M.Weapon)],
  },
  {
    id: 'test-fixture',
    revision: 1,
    kind: 'fixture',
    plug,
    primitives: [block('band', M.Frame, 0.8)],
  },
  {
    id: 'test-bracket',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [block('spine', M.Frame, 0.6)],
    seats: [
      {
        id: 'port',
        offset: [0, 0, 0.2],
        factor: 0.5,
        profile: plug,
        allowed: ['test-pod'],
        empty: { treatment: 'cover', carrier: 'test-pod' },
      },
    ],
  },
];

function seat(id: string, parent: G, point: V3, support: number): ISeat {
  return {
    id,
    parent,
    location: parent === G.Lower ? 'Left Leg' : 'Left Torso',
    side: 'left',
    facing: 'front',
    source: { point, pitch: 0, roll: 0, scale: 1 },
    rest: { origin: point, forward: [0, 1, 0], up: [0, 0, 1], scale: 1 },
    profile: plug,
    support,
    fixtures: [],
    allowed: ['test-pod', 'test-bracket'],
    empty: { treatment: 'original' },
  } as unknown as ISeat;
}

function place(
  seats: readonly ISeat[],
  level = prepared(),
  occupant: Omit<IOccupant, 'seat'> = { carrier: 'test-pod' },
): IPlacedSeat[] {
  const recipe = { seats, carriers: CARRIERS } as unknown as IMountRecipe;
  return placeAssembly(
    recipe,
    level,
    seats.map((s) => ({ seat: s.id, ...occupant })),
  );
}

const groups = (placed: readonly IPlacedSeat[]) =>
  new Set(placed.flatMap((p) => p.mesh.map((s) => s.group)));

// The pod is a unit cube about the seat point.
const SHIN: V3 = [3.4, 0, 2]; // into the outer shin, under the arm
const SHIN_HIGH: V3 = [3.4, 0, 4]; // into the shin, where the arm passes
const CHEST: V3 = [0, 2.4, 7]; // into the torso front only
const GUT: V3 = [0, 2.4, 5.6]; // into the torso front only, below the arm

describe('placement follows the seat parent', () => {
  it('puts every surface of a lower seat in the lower group', () => {
    for (const occupant of [
      { carrier: 'test-pod' },
      { carrier: 'test-bracket' },
    ]) {
      const placed = place(
        [{ ...seat('shin', G.Lower, SHIN, 0), fixtures: ['test-fixture'] }],
        prepared(),
        occupant,
      );
      expect(placed[0].mesh.length).toBeGreaterThan(0);
      expect(groups(placed)).toEqual(new Set([G.Lower]));
    }
  });

  it('keeps every surface of an upper seat in the upper group', () => {
    expect(groups(place([seat('chest', G.Upper, CHEST, 1)]))).toEqual(
      new Set([G.Upper]),
    );
  });

  it('encodes lower hardware in the lower node, which stays with the legs', () => {
    const level = prepared();
    const placed = place([seat('shin', G.Lower, SHIN, 0)], level);
    const podTriangles = placed[0].mesh.reduce(
      (n, s) => n + s.indices.length / 3,
      0,
    );
    const parts = encodeLevel('leg-test', 'credit', level, placed).parts;
    const triangles = (g: G) =>
      parts
        .filter((p) => p.group === g)
        .reduce((n, p) => n + p.skin.indices.length / 3, 0);
    expect(triangles(G.Lower)).toBe(12 + podTriangles);
    expect(triangles(G.Upper)).toBe(24);
  });

  it('keeps the exact bytes of an upper seat (pinned before the change)', () => {
    const level = prepared();
    const placed = place(
      [{ ...seat('chest', G.Upper, CHEST, 1), fixtures: ['test-fixture'] }],
      level,
      { carrier: 'test-bracket' },
    );
    const encoded = encodeLevel('upper-test', 'credit', level, placed);
    expect(surfaceDigest(placed.flatMap((p) => p.mesh))).toBe(
      UPPER_MESH_DIGEST,
    );
    expect(createHash('sha256').update(encoded.bytes).digest('hex')).toBe(
      UPPER_GLB_SHA256,
    );
  });
});

describe('prepared contact is judged against the parent group', () => {
  it('accepts a leg seat touching the leg', () => {
    const level = prepared();
    const [shin] = place([seat('shin', G.Lower, SHIN, 0)], level);
    expect(measureContact(level, SOURCE, shin)).toEqual({
      raw: true,
      prepared: true,
    });
  });

  it('rejects a leg seat that touches only the torso', () => {
    const level = prepared();
    const [gut] = place([seat('gut', G.Lower, GUT, 1)], level);
    expect(measureContact(level, SOURCE, gut)).toEqual({
      raw: true,
      prepared: false,
    });
  });

  it('accepts an upper seat on the torso and rejects one touching only the leg', () => {
    const level = prepared();
    const [chest, low] = place(
      [seat('chest', G.Upper, CHEST, 1), seat('low', G.Upper, SHIN, 0)],
      level,
    );
    expect(measureContact(level, SOURCE, chest).prepared).toBe(true);
    expect(measureContact(level, SOURCE, low).prepared).toBe(false);
  });

  it('keeps each group apart on one prepared level, in either order', () => {
    for (const lowerFirst of [true, false]) {
      const level = prepared();
      const [shin, chest] = place(
        [seat('shin', G.Lower, SHIN, 0), seat('chest', G.Upper, CHEST, 1)],
        level,
      );
      const order = lowerFirst ? [shin, chest] : [chest, shin];
      const results = order.map((p) => measureContact(level, SOURCE, p));
      expect(results.map((r) => r.prepared)).toEqual([true, true]);
      const [gut] = place([seat('gut', G.Lower, GUT, 1)], level);
      expect(measureContact(level, SOURCE, gut).prepared).toBe(false);
    }
  });
});

describe('a leg seat stays clear of the turning upper body', () => {
  it('draws the twist steps of the game pose code, symmetric about zero', () => {
    expect([...TWIST_STEPS].sort((a, b) => a - b)).toEqual([
      -2, -1, 0, 1, 2, 3,
    ]);
    // Closed under negation (mod six steps), so the sense in which the
    // builder turns the torso cannot change which steps it checks.
    for (const t of TWIST_STEPS) {
      const turn = (((-t % 6) + 6) % 6) as number;
      expect(TWIST_STEPS).toContain(turn > 3 ? turn - 6 : turn);
    }
  });

  it('passes a shin pod below every swept arm', () => {
    const level = prepared();
    expect(
      sweptSeats(level, place([seat('shin', G.Lower, SHIN, 0)], level)),
    ).toEqual([]);
  });

  it('fails a shin pod the hanging arm sweeps through at one twist step', () => {
    const level = prepared();
    const swept = sweptSeats(
      level,
      place([seat('shin', G.Lower, SHIN_HIGH, 0)], level),
    );
    expect(swept.length).toBeGreaterThan(0);
    expect(new Set(swept.map((s) => s.seat))).toEqual(new Set(['shin']));
    expect(new Set(swept.map((s) => Math.abs(s.twistSteps)))).toEqual(
      new Set([1]),
    );
  });

  it('fails a leg seat that touches the torso at rest', () => {
    const level = prepared(false);
    const swept = sweptSeats(
      level,
      place([seat('gut', G.Lower, GUT, 1)], level),
    );
    expect(swept.map((s) => s.twistSteps)).toContain(0);
  });

  it('sweeps placed upper hardware as well as the upper body', () => {
    const level = prepared(false);
    const gun = ARM_AT(3.4, 3.5, 4.5);
    const centre = [0, 1, 2].map((a) => (gun[0][a] + gun[1][a]) / 2) as V3;
    const placed = place(
      [seat('shin', G.Lower, SHIN_HIGH, 0), seat('gun', G.Upper, centre, 1)],
      level,
    );
    const swept = sweptSeats(level, placed);
    expect(new Set(swept.map((s) => Math.abs(s.twistSteps)))).toEqual(
      new Set([1]),
    );
    expect(sweptSeats(level, placed.slice(0, 1))).toEqual([]);
  });

  it('checks nothing for an assembly with only upper seats', () => {
    const level = prepared();
    expect(
      sweptSeats(level, place([seat('high', G.Upper, SHIN_HIGH, 0)], level)),
    ).toEqual([]);
  });
});

describe('a recipe seat names the group its location moves with', () => {
  const wasp = () =>
    JSON.parse(
      JSON.stringify(readBodyRecipe(BODY_DIRECTORY + '/wasp-wsp-1l.json')),
    ) as IMountRecipe;
  const withSeat = (location: string, parent: G) => {
    const r = wasp();
    r.seats.push({
      ...r.seats[0],
      id: 'probe-seat',
      location,
      parent,
      fixtures: [],
      empty: { treatment: 'original' },
    } as never);
    return recipeErrors(r, PROFILES).filter((e) => e.includes('probe-seat'));
  };

  it('accepts the existing recipes as they are', () => {
    expect(
      recipeErrors(wasp(), PROFILES).filter((e) => e.includes('group')),
    ).toEqual([]);
  });

  it('requires lower for a leg location and upper elsewhere', () => {
    expect(withSeat('Left Leg', G.Lower)).toEqual([]);
    expect(withSeat('Right Arm', G.Upper)).toEqual([]);
    expect(withSeat('Left Leg', G.Upper)).toEqual([
      'Seat probe-seat: Left Leg moves with the lower group, not upper',
    ]);
    expect(withSeat('Center Torso', G.Lower)).toEqual([
      'Seat probe-seat: Center Torso moves with the upper group, not lower',
    ]);
  });
});

// Pinned from the builder before leg seats existed (red run, see
// .review/mount-rollout-20261218/legseat/).
const UPPER_MESH_DIGEST =
  '3c3cbab6bfa9c563c958df7f63038eaff632fd5de78c4bac20a013d804294cab';
const UPPER_GLB_SHA256 =
  '5b28bc487ed625c822caaeb5ac6acea19a4e0941a5a608a841e8ac65cee4bbeb';
