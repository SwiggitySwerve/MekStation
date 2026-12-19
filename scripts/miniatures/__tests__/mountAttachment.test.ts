/**
 * Attachment readings, piece by piece: every placed piece meets its own
 * declared parent and the chain reaches the seat's support shell; the
 * bearing face of the body pieces lies on the local armour, neither open
 * nor buried; and the stand-off shows how far the hardware reaches out,
 * including the excess over the same hardware turned a quarter turn about
 * its bore.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IModelTreatment } from '../convert';

import {
  placeAssembly,
  placeSeatPieces,
  type IPreparedLevel,
} from '../mounts/assemble';
import {
  measureSeatAttachment,
  PieceRole,
  type ISeatAttachment,
} from '../mounts/attachment';
import { placeConnected } from '../mounts/build';
import { measureContact } from '../mounts/checks';
import {
  type IAssembly,
  type IMountRecipe,
  type IOccupant,
  type ISeat,
} from '../mounts/contract';
import { MountLevel } from '../mounts/geometry';
import { enumerateShells, type ILoadedSource } from '../mounts/source';

type Box = readonly [V3, V3];

/** A closed box surface, twelve triangles, wound inward like the leg-seat
 * test's boxes (the readings must not depend on winding). */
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

// Body units equal source units (unit 1). A leg under a torso: the outer
// shin face is x = 3, the chest face is y = 2, under a brow that overhangs
// the chest by one unit from z = 8.5.
const LEG: Box = [
  [1, -1, 0],
  [3, 1, 5],
];
const TORSO: Box = [
  [-3, -2, 5],
  [3, 2, 10],
];
const BROW: Box = [
  [-3, 2, 8.5],
  [3, 3, 9],
];
// A thin plate on the chest face, its own shell (2), as some prints have.
const PLATE: Box = [
  [1.5, 2, 5.5],
  [2.5, 2.3, 6.5],
];

function prepared(): IPreparedLevel {
  return {
    level: MountLevel.Board,
    base: [
      box(G.Lower, M.Armor, LEG),
      box(G.Upper, M.Armor, TORSO),
      box(G.Upper, M.Armor, BROW),
      box(G.Upper, M.Armor, PLATE),
    ],
    unit: 1,
    height: 10,
    treatment: {} as IModelTreatment,
    toBody: (p) => [p[0], p[1], p[2]],
  };
}

/** The print: shell 0 is the leg, shell 1 the torso with its brow, joined
 * into one shell by a zero-area triangle at a far corner, and shell 2 the
 * thin chest plate. */
const SOURCE: ILoadedSource = (() => {
  const parts = [LEG, TORSO, BROW, PLATE].map((b) => box(G.Upper, M.Armor, b));
  const positions = Float32Array.from(parts.flatMap((p) => [...p.positions]));
  const indices = Uint32Array.from([
    ...parts.flatMap((p, i) => [...p.indices].map((k) => k + 8 * i)),
    8 + 7,
    16 + 7,
    16 + 7,
  ]);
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
const block = (
  name: string,
  material: M,
  center: V3,
  size: V3,
  edge = 0.02,
) => ({
  kind: 'block',
  name,
  material,
  center,
  size,
  edge,
  round: 0.05,
});
const port = (id: string, offset: V3) => ({
  id,
  offset,
  factor: 1,
  profile: plug,
  allowed: ['pod'],
  empty: { treatment: 'required' },
});
// Seat coordinates: +x is the seat's right, which is outboard on the shin.
const HOUSING = block('housing', M.Frame, [0.3, 0, 0], [1.2, 1.2, 1.2]);
const CARRIERS = [
  // A housing block half sunk into the shin, its pod on the outer face.
  {
    id: 'housing',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [HOUSING],
    seats: [port('pod', [0.9, 0, 0])],
  },
  // The reviewer's fault: the same housing, the pod moved 3 units outward.
  {
    id: 'housing-detached',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [HOUSING],
    seats: [port('pod', [3.9, 0, 0])],
  },
  // Two ports: the outer pod touches the inner pod but not the housing.
  {
    id: 'twin',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [HOUSING],
    seats: [port('inner', [0.9, 0, 0]), port('outer', [1.4, 0, 0])],
  },
  {
    id: 'pod',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [block('pod', M.Weapon, [0, 0, 0], [0.6, 0.6, 0.6])],
  },
  // Plates: bedded (0.3 of 1.2 below the armour) and sunk (1.1 of 1.2).
  {
    id: 'bedded',
    revision: 1,
    kind: 'cover',
    plug,
    primitives: [block('plate', M.Frame, [0.3, 0, 0], [1.2, 1.2, 1.2])],
  },
  {
    id: 'sunk',
    revision: 1,
    kind: 'cover',
    plug,
    primitives: [block('plate', M.Frame, [-0.5, 0, 0], [1.2, 1.2, 1.2])],
  },
  // A weapon set into a port in the shin, the same depth as the sunk plate.
  {
    id: 'port',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [block('gun', M.Weapon, [-0.5, 0, 0], [1.2, 0.6, 0.6])],
  },
  // A gun in a half-sunk housing, its long barrel running forward through
  // the edge of the shin and ten units past its front face.
  {
    id: 'long-gun',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [
      block('body', M.Weapon, [0.3, 0, 0], [1.2, 1.2, 1.2]),
      block('barrel', M.Weapon, [-0.1, 5.5, 0], [0.4, 10, 0.6]),
    ],
  },
  // A gun through the thin plate: a wide receiver behind it, inside the
  // torso, and a thin barrel out of its front.
  {
    id: 'through-gun',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [
      block('receiver', M.Weapon, [0, -0.35, 0], [0.8, 0.6, 0.8]),
      block('barrel', M.Weapon, [0, 1.15, 0], [0.3, 2.4, 0.3]),
    ],
  },
  // One launcher, 1.6 by 0.5 across its bore (+y): wide side outward, or
  // the same launcher turned a quarter turn about its bore.
  {
    id: 'wide-out',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [block('pod', M.Weapon, [0.6, 0, 0], [1.6, 1, 0.5])],
  },
  {
    id: 'wide-turned',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [block('pod', M.Weapon, [0.05, 0, 0], [0.5, 1, 1.6])],
  },
  // A pod standing clear of the armour, a collar bridging it to the shin,
  // and a band that touches the pod but not the shin.
  {
    id: 'floating',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [block('pod', M.Weapon, [1.5, 0, 0], [0.6, 0.6, 0.6])],
  },
  {
    id: 'collar',
    revision: 1,
    kind: 'fixture',
    plug,
    primitives: [block('collar', M.Frame, [0.6, 0, 0], [1.4, 0.8, 0.8])],
  },
  {
    id: 'loose-band',
    revision: 1,
    kind: 'fixture',
    plug,
    primitives: [block('band', M.Frame, [1.5, 0, 0], [0.4, 0.8, 0.8])],
  },
  // A chest plate: seat +y is forward, outward on the chest face.
  {
    id: 'chest-plate',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [block('plate', M.Weapon, [0, 0.3, 0], [1.2, 1.2, 1.2])],
  },
  // A flat shelf on the chest face, 0.2 under the brow: its footprint
  // under the brow is three times its footprint on the chest.
  {
    id: 'shelf',
    revision: 1,
    kind: 'housing',
    plug,
    primitives: [block('shelf', M.Weapon, [0, 0.4, 0.25], [1, 1, 0.3])],
  },
  // A housing whose pod stands 0.01 off its outer face (inside the touch
  // tolerance, so the faces meet without crossing) or 0.05 off it.
  {
    id: 'kissing',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [HOUSING],
    seats: [port('pod', [1.21, 0, 0])],
  },
  {
    id: 'gapped',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [HOUSING],
    seats: [port('pod', [1.25, 0, 0])],
  },
  // A housing sunk 1.1 of its 1.2 depth into the shin, its pod flush on
  // top; and the same housing standing 0.3 clear of the shin on a gap.
  {
    id: 'sunk-housing',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [block('housing', M.Frame, [-0.5, 0, 0], [1.2, 1.2, 1.2])],
    seats: [port('pod', [0.3, 0, 0])],
  },
  {
    id: 'clear-housing',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [block('housing', M.Frame, [0.9, 0, 0], [1.2, 1.2, 1.2])],
    seats: [port('pod', [1.7, 0, 0])],
  },
  // A plate half sunk 1.1 deep and half bedded 0.3 deep.
  {
    id: 'stepped',
    revision: 1,
    kind: 'cover',
    plug,
    primitives: [
      block('deep', M.Frame, [-0.5, -0.3, 0], [1.2, 0.6, 1.2]),
      block('shallow', M.Frame, [0.3, 0.3, 0], [1.2, 0.6, 1.2]),
    ],
  },
  // A housing sunk out of sight, a thin mast out of it, and the pod on the
  // mast's tip 1.4 clear of the armour.
  {
    id: 'mast',
    revision: 1,
    kind: 'bracket',
    plug,
    primitives: [
      block('housing', M.Frame, [-0.5, 0, 0], [1.2, 1.2, 1.2]),
      block('mast', M.Frame, [0.725, 0, 0], [1.45, 0.2, 0.2]),
    ],
    seats: [port('pod', [1.7, 0, 0])],
  },
];

const SHIN: V3 = [3, 0, 2.5];
const CHEST: V3 = [0, 2, 7.5];

function seat(
  id: string,
  parent: G,
  point: V3,
  support: number,
  fixtures: string[] = [],
): ISeat {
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
    fixtures,
    allowed: ['*'],
    empty: { treatment: 'original' },
  } as unknown as ISeat;
}

const weapon = (carrier: string) => ({
  carrier,
  module: 'test',
  mountIds: [carrier + '-1'],
});
const inHousing = (carrier: string, ...ports: string[]) => ({
  carrier,
  children: ports.map((p) => ({ seat: p, ...weapon('pod') })),
});

function recipe(seats: readonly ISeat[]): IMountRecipe {
  return { seats, carriers: CARRIERS } as unknown as IMountRecipe;
}

/** Place one occupant per seat and measure each seat. */
function measure(
  seats: readonly ISeat[],
  occupants: readonly Omit<IOccupant, 'seat'>[],
): ISeatAttachment[] {
  const level = prepared();
  return placeSeatPieces(
    recipe(seats),
    level,
    seats.map((s, i) => ({ seat: s.id, ...occupants[i] })),
  ).map((placed) => measureSeatAttachment(level, SOURCE, placed));
}

const piece = (reading: ISeatAttachment, path: string) =>
  reading.pieces.find((p) => p.path === path)!;

describe('connection is judged piece by piece', () => {
  it('reports a weapon moved clear of its housing, which whole-seat contact passes', () => {
    const level = prepared();
    const shin = seat('shin', G.Lower, SHIN, 0);
    const [whole] = placeAssembly(recipe([shin]), level, [
      { seat: 'shin', ...inHousing('housing-detached', 'pod') },
    ]);
    // Today's build check: the housing touches the shin, so the seat passes.
    expect(measureContact(level, SOURCE, whole)).toEqual({
      raw: true,
      prepared: true,
    });
    const [reading] = measure([shin], [inHousing('housing-detached', 'pod')]);
    expect(reading.connected).toBe(false);
    expect(reading.unconnected).toEqual(['shin/pod']);
    expect(piece(reading, 'shin/pod')).toMatchObject({
      parent: 'shin',
      role: PieceRole.Weapon,
      meets: false,
      connected: false,
    });
    expect(piece(reading, 'shin')).toMatchObject({
      role: PieceRole.Hardware,
      meets: true,
      connected: true,
    });
  });

  it('connects the same pod seated on its housing', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0)],
      [inHousing('housing', 'pod')],
    );
    expect(reading.connected).toBe(true);
    expect(reading.unconnected).toEqual([]);
    expect(piece(reading, 'shin/pod')).toMatchObject({
      meets: true,
      via: 'shin',
    });
  });

  it('never lets a neighbouring piece stand in for the declared parent', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0)],
      [inHousing('twin', 'inner', 'outer')],
    );
    expect(piece(reading, 'shin/inner').connected).toBe(true);
    expect(piece(reading, 'shin/outer')).toMatchObject({
      meets: false,
      connected: false,
    });
    expect(reading.unconnected).toEqual(['shin/outer']);
  });

  it('lets faces meet within the touch tolerance without crossing', () => {
    const shin = seat('shin', G.Lower, SHIN, 0);
    const [kissing] = measure([shin], [inHousing('kissing', 'pod')]);
    expect(piece(kissing, 'shin/pod')).toMatchObject({
      meets: true,
      connected: true,
    });
    const [gapped] = measure([shin], [inHousing('gapped', 'pod')]);
    expect(gapped.unconnected).toEqual(['shin/pod']);
  });

  it('accepts a seat fixture that reaches the armour, but never a loose one', () => {
    const bridged = measure(
      [seat('shin', G.Lower, SHIN, 0, ['collar'])],
      [weapon('floating')],
    )[0];
    expect(piece(bridged, 'shin')).toMatchObject({
      meets: false,
      connected: true,
      via: 'shin#collar',
    });
    expect(piece(bridged, 'shin#collar')).toMatchObject({
      meets: true,
      via: 'support',
    });
    const loose = measure(
      [seat('shin', G.Lower, SHIN, 0, ['loose-band'])],
      [weapon('floating')],
    )[0];
    expect(loose.unconnected).toEqual(['shin', 'shin#loose-band']);
  });

  it('judges a leg seat against the legs and an upper seat against the torso', () => {
    const [shin, chest, low] = measure(
      [
        seat('shin', G.Lower, SHIN, 0),
        seat('chest', G.Upper, CHEST, 1),
        seat('low', G.Upper, SHIN, 0),
      ],
      [
        inHousing('housing', 'pod'),
        weapon('chest-plate'),
        inHousing('housing', 'pod'),
      ],
    );
    expect(shin.connected).toBe(true);
    expect(shin.outward.axis).toBe('+right');
    expect(chest.connected).toBe(true);
    expect(chest.outward.axis).toBe('+forward');
    // An upper seat on the shin touches the print's shin shell, but the
    // simplified body it moves with (the torso) is nowhere near it.
    expect(piece(low, 'low')).toMatchObject({
      support: { raw: true, prepared: false },
      connected: false,
    });
    // Placement order: a bracket's children come before the bracket.
    expect(low.unconnected).toEqual(['low/pod', 'low']);
  });
});

describe('the outward axis is the armour the hardware rests on', () => {
  it('picks the shin side, not the bore, for a gun whose barrel runs past the leg', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0)],
      [weapon('long-gun')],
    );
    expect(reading.outward.axis).toBe('+right');
    // The body beds; the barrel past the leg's front has no armour under
    // it, a miss that stays in the denominator, and nothing floats.
    const { raw } = reading.bedding;
    expect(raw.open).toBe(0);
    expect(raw.buried).toBe(0);
    expect(raw.bare).toBeGreaterThan(raw.bedded + raw.socketed);
    expect(raw.bedded + raw.socketed + raw.bare).toBe(raw.columns);
  });
});

describe('the outward axis is open to the outside', () => {
  it('reads a gun through a thin plate as facing forward, not out of its back', () => {
    const [reading] = measure(
      [seat('plate', G.Upper, [2, 2.15, 6], 2)],
      [weapon('through-gun')],
    );
    // The receiver stands proud of the plate's back face over more area
    // than the barrel does of its front, but the torso lies behind it.
    expect(reading.outward.axis).toBe('+forward');
    expect(reading.connected).toBe(true);
  });

  it('does not read a shelf hanging under an overhang as resting on it', () => {
    const [reading] = measure(
      [seat('shelf', G.Upper, [0, 2, 7.9], 1)],
      [weapon('shelf')],
    );
    // Under the brow the shelf is open to the outside below it, but it
    // stops 0.2 short of the brow, so only the chest face counts.
    expect(reading.outward.axis).toBe('+forward');
    expect(reading.outward.clarity).toBeCloseTo(1, 6);
    expect(reading.connected).toBe(true);
  });
});

describe('bedding counts open and buried faces as misses', () => {
  it('beds a plate sunk 0.3 of its 1.2 depth', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0)],
      [{ carrier: 'bedded' }],
    );
    expect(reading.bedding.raw.share).toBeGreaterThan(0.95);
    expect(reading.bedding.raw.medianDepth).toBeCloseTo(0.3, 2);
    expect(reading.bedding.prepared.share).toBeGreaterThan(0.95);
  });

  it('counts a plate buried 1.1 of its 1.2 depth as missing the armour', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0)],
      [{ carrier: 'sunk' }],
    );
    expect(reading.connected).toBe(true);
    const { raw } = reading.bedding;
    expect(raw.share).toBeLessThan(0.05);
    expect(raw.buried / raw.columns).toBeGreaterThan(0.95);
    expect(raw.medianDepth).toBeCloseTo(1.1, 2);
  });

  it('holds a weapon set as deep into a port as socketed, not buried', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0)],
      [weapon('port')],
    );
    const { raw } = reading.bedding;
    expect(raw.buried).toBe(0);
    expect(raw.socketed / raw.columns).toBeGreaterThan(0.95);
    expect(raw.share).toBeGreaterThan(0.95);
  });

  it('counts a pod held off the armour by its collar as open', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0, ['collar'])],
      [weapon('floating')],
    );
    const pod = piece(reading, 'shin').bedding!.raw;
    expect(pod.share).toBe(0);
    expect(pod.open).toBe(pod.columns);
    expect(piece(reading, 'shin#collar').bedding!.raw.share).toBeGreaterThan(
      0.95,
    );
  });

  it('beds only pieces that sit on the body, not the pods in a housing', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0)],
      [inHousing('housing', 'pod')],
    );
    expect(piece(reading, 'shin').bedding).toBeDefined();
    expect(piece(reading, 'shin/pod').bedding).toBeUndefined();
  });
});

describe('the seated share counts sunk hardware as seated', () => {
  const shin = () => seat('shin', G.Lower, SHIN, 0);

  it('reads a housing sunk most of the way in as seated, and as a miss on the strict share', () => {
    const [reading] = measure([shin()], [inHousing('sunk-housing', 'pod')]);
    expect(reading.connected).toBe(true);
    const { raw, prepared } = reading.bedding;
    expect(raw.share).toBeLessThan(0.05);
    expect(raw.seatedShare).toBeGreaterThan(0.95);
    expect(raw.sunkShare).toBeGreaterThan(0.95);
    expect(raw.sunkMedianDepth).toBeCloseTo(1.1, 2);
    expect(prepared.share).toBeLessThan(0.05);
    expect(prepared.seatedShare).toBeGreaterThan(0.95);
  });

  it('reads a housing standing clear on a gap as a miss on both shares', () => {
    const [reading] = measure([shin()], [inHousing('clear-housing', 'pod')]);
    const { raw } = reading.bedding;
    expect(raw.open).toBe(raw.columns);
    expect(raw.share).toBe(0);
    expect(raw.seatedShare).toBe(0);
    expect(raw.sunkShare).toBe(0);
    expect(raw.sunkMedianDepth).toBeUndefined();
  });

  it('reports the sunk share and its depth over the sunk columns only', () => {
    const [reading] = measure([shin()], [{ carrier: 'stepped' }]);
    const { raw } = reading.bedding;
    expect(raw.seatedShare).toBeGreaterThan(0.95);
    expect(raw.sunkShare).toBeGreaterThan(0.4);
    expect(raw.sunkShare).toBeLessThan(0.6);
    expect(raw.share + raw.sunkShare).toBeCloseTo(raw.seatedShare, 6);
    expect(raw.sunkMedianDepth).toBeCloseTo(1.1, 2);
  });

  it('counts a socketed weapon as sunk and seated', () => {
    const [reading] = measure([shin()], [weapon('port')]);
    const { raw } = reading.bedding;
    expect(raw.sunkShare).toBeGreaterThan(0.95);
    expect(raw.seatedShare).toBeGreaterThan(0.95);
    expect(raw.sunkMedianDepth).toBeCloseTo(1.1, 2);
  });

  it('keeps bare columns in the denominator', () => {
    const [reading] = measure([shin()], [weapon('long-gun')]);
    const { raw } = reading.bedding;
    expect(raw.bare).toBeGreaterThan(0);
    expect(raw.seatedShare).toBeCloseTo(
      (raw.bedded + raw.socketed + raw.buried) / raw.columns,
      9,
    );
    expect(raw.seatedShare).toBeLessThan(0.5);
  });

  // What neither share sees: bracket children bear on their bracket, not on
  // armour, so a pod held clear on a mast out of a sunk housing is
  // connected and seated. Only the weapon stand-off shows the lift.
  it('leaves a pod on a mast out of a sunk housing to the stand-off reading', () => {
    const [reading] = measure([shin()], [inHousing('mast', 'pod')]);
    expect(reading.connected).toBe(true);
    expect(reading.bedding.raw.seatedShare).toBeGreaterThan(0.95);
    expect(piece(reading, 'shin/pod').bedding).toBeUndefined();
    expect(reading.standOff.weapon).toBeCloseTo(2, 2);
    expect(reading.standOff.hardware).toBeCloseTo(1.45, 2);
  });
});

describe('stand-off reports how far the hardware reaches out', () => {
  it('reports weapon and housing stand-off separately, from the armour', () => {
    const [reading] = measure(
      [seat('shin', G.Lower, SHIN, 0)],
      [inHousing('housing', 'pod')],
    );
    // Housing outer face at 0.9, pod from 0.6 to 1.2, armour at 0.
    expect(reading.standOff.datum).toBe('armour');
    expect(reading.standOff.hardware).toBeCloseTo(0.9, 2);
    expect(reading.standOff.weapon).toBeCloseTo(1.2, 2);
    expect(reading.standOff.peak).toBeCloseTo(1.2, 2);
  });

  it('shows the excess of a bedded launcher lying wide side out', () => {
    const [out, turned] = measure(
      [seat('shin', G.Lower, SHIN, 0), seat('shin', G.Lower, SHIN, 0)].map(
        (s, i) => ({ ...s, id: 'shin-' + i }),
      ),
      [weapon('wide-out'), weapon('wide-turned')],
    );
    for (const r of [out, turned])
      expect(r.bedding.raw.share).toBeGreaterThan(0.95);
    expect(out.standOff.weapon).toBeCloseTo(1.4, 2);
    expect(turned.standOff.weapon).toBeCloseTo(0.3, 2);
    // The same launcher turned a quarter turn about its bore stands 1.1
    // lower; the turned one gains nothing by turning back.
    expect(out.standOff.turnExcess).toBeCloseTo(1.1, 2);
    expect(turned.standOff.turnExcess).toBeCloseTo(0, 2);
    expect(out.standOff.ratio).toBeGreaterThan(turned.standOff.ratio);
  });

  it('measures a chest seat along the chest normal and a leg seat along the shin normal', () => {
    // The chest plate's lower edge also stands below the overhanging brow,
    // but the plate does not rest on the brow, so down is not outward.
    const [shin, chest] = measure(
      [seat('shin', G.Lower, SHIN, 0), seat('chest', G.Upper, CHEST, 1)],
      [{ carrier: 'bedded' }, weapon('chest-plate')],
    );
    expect(shin.standOff.hardware).toBeCloseTo(0.9, 2);
    expect(chest.standOff.weapon).toBeCloseTo(0.9, 2);
    // A face mount gains nothing from turning about a bore along its normal.
    expect(chest.standOff.turnExcess).toBeCloseTo(0, 2);
  });
});

describe('the build reports every unconnected piece', () => {
  const build = (seats: readonly ISeat[], occupants: IAssembly['occupants']) =>
    placeConnected(
      recipe(seats),
      prepared(),
      SOURCE,
      { id: 'a', occupants, cleared: [] } as unknown as IAssembly,
      'trial-a board',
    );

  it('fails a weapon moved clear of its housing, which whole-seat contact passes', () => {
    const shin = seat('shin', G.Lower, SHIN, 0);
    const occupants = [
      { seat: 'shin', ...inHousing('housing-detached', 'pod') },
    ];
    const { placed, problems } = build([shin], occupants);
    expect(problems).toEqual([
      'trial-a board seat shin has unconnected pieces: shin/pod does not meet shin',
    ]);
    // The meshes the build encodes are the assembly's own, unchanged.
    expect(placed).toEqual(
      placeAssembly(recipe([shin]), prepared(), occupants),
    );
  });

  it('passes the same pod seated on its housing', () => {
    const shin = seat('shin', G.Lower, SHIN, 0);
    const { placed, problems } = build(
      [shin],
      [{ seat: 'shin', ...inHousing('housing', 'pod') }],
    );
    expect(problems).toEqual([]);
    expect(placed).toHaveLength(1);
  });

  it('names the piece without support and the child it strands', () => {
    const { problems } = build(
      [seat('low', G.Upper, SHIN, 0)],
      [{ seat: 'low', ...inHousing('housing', 'pod') }],
    );
    expect(problems).toEqual([
      'trial-a board seat low has unconnected pieces: low/pod sits on unconnected low; ' +
        'low lacks support contact {"raw":true,"prepared":false}',
    ]);
  });
});
