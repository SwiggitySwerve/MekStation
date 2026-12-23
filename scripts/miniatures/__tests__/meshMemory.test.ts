/**
 * A kept result may only stand in for one that would come out bit for bit
 * the same, and it may not outlive a change to its input or to itself.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { boardScaleFactor } from '@/components/gameplay/battleMiniatures/boardScale';
import { seatHardware as drawSeat } from '@/components/gameplay/miniatureAssets/seatHardware';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  gunFactors,
  WEAPON_SIZES,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  awkwardSurfaces,
  bits,
} from '@/components/gameplay/miniatureHierarchy/__tests__/awkwardSurfaces';
import { segmentBodySurfaces as segment } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  SectionCutMode,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import {
  facesKey,
  MeshMemory,
  meshKey,
  seatHardware,
  segmentBodySurfaces,
  valueKey,
} from '../meshMemory';

const section = SectionId.LEFT_FOREARM;
const cut = (x: number, own: Partial<ISectionCut> = {}): ISectionCut => ({
  section,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [x, 0, 0], normal: [1, 0, 0] },
  ...own,
});

describe('a kept cut', () => {
  it('is what the app cuts, and is made once', () => {
    const body = awkwardSurfaces();
    const [first, again] = [0, 1].map(() =>
      segmentBodySurfaces(body, [section], [cut(0.5)]),
    );
    expect(bits(first)).toBe(bits(segment(body, [section], [cut(0.5)])));
    expect(again.surfaces).toBe(first.surfaces);
    expect(segmentBodySurfaces(body, [section], [cut(0.25)]).surfaces).not.toBe(
      first.surfaces,
    );
  });

  it('is made again once its body changed', () => {
    const body = awkwardSurfaces();
    const before = segmentBodySurfaces(body, [section], [cut(0.5)]);
    body[1].positions[2] += 0.125;
    const after = segmentBodySurfaces(body, [section], [cut(0.5)]);
    expect(bits(after)).not.toBe(bits(before));
    expect(bits(after)).toBe(bits(segment(body, [section], [cut(0.5)])));
  });

  it('is made again once somebody wrote into it', () => {
    const body = awkwardSurfaces();
    const before = segmentBodySurfaces(body, [section], [cut(0.5)]);
    const mark = bits(before);
    before.surfaces[1].positions[0] += 1;
    expect(bits(segmentBodySurfaces(body, [section], [cut(0.5)]))).toBe(mark);
  });

  it('never stands in for a cut with other bounds, clipped or not', () => {
    const body = awkwardSurfaces();
    const bounds = (hi: number) => ({
      lo: [-9, -9, -9] as const,
      hi: [hi, 9, 9] as const,
    });
    // One plane: the box decides which triangles it takes, and whether it
    // also ends them at its walls.
    const cuts = [
      cut(0),
      cut(0, { bounds: bounds(9) }),
      cut(0, { bounds: bounds(0.75) }),
      cut(0, { bounds: bounds(0.75), clipBounds: true }),
    ];
    const marks = cuts.map((own) => {
      const kept = bits(segmentBodySurfaces(body, [section], [own]));
      expect(kept).toBe(bits(segment(body, [section], [own])));
      return kept;
    });
    expect(new Set(marks.slice(1)).size).toBe(3);
  });

  it('never stands in for the same cut with or without the repair', () => {
    const body = awkwardSurfaces();
    const torso = SectionId.LEFT_TORSO;
    // The repair changes what either of these cuts leaves.
    const cuts = [
      cut(0),
      cut(0, {
        section: torso,
        plane: { point: [0.1, -0.2, 0.3], normal: [0.6, 0, 0.8] },
      }),
    ];
    const lost = [section, torso];
    const options = [
      undefined,
      { repair: true },
      { repair: false },
      { repair: true, unrepaired: [torso] },
      { repair: true, unrepaired: lost },
    ];
    const marks = options.map((option) => {
      const kept = bits(segmentBodySurfaces(body, lost, cuts, option));
      expect(kept).toBe(bits(segment(body, lost, cuts, option)));
      return kept;
    });
    expect(new Set(marks).size).toBe(3);
    expect([marks[2], marks[4]]).toEqual([marks[0], marks[0]]);
  });
});

it('draws every seat as the app does, wherever the gun stood before', () => {
  const seat = (
    x: number,
    more: Partial<ISeatHardpoint> = {},
  ): ISeatHardpoint => ({
    id: 'arm',
    section,
    location: MechLocation.LEFT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'arm',
      rest: { ...IDENTITY_FRAME, origin: [x, 2, 30] as const, scale: 2 },
    },
    ...more,
  });
  const styles = ['laser.s2', 'missile.lrm.s2.r10'] as const;
  for (const level of LEVELS)
    for (const style of styles)
      for (const at of [
        seat(4),
        seat(-4),
        seat(4),
        seat(4, { collarFront: 3 }),
        // A launcher on a slope also tells its own frame.
        seat(4, { launcherGrade: 0.2 }),
      ])
        expect(bits(seatHardware(at, [style], level, { tonnage: 55 }))).toBe(
          bits(drawSeat(at, [style], level, { tonnage: 55 })),
        );
  // A caller may add to the lists it gets.
  const first = seatHardware(seat(4), ['laser.s2'], LEVELS[0], { tonnage: 55 });
  first.weapons[0].push(...first.supports, first.weapons[0][0]);
  expect(
    bits(seatHardware(seat(4), ['laser.s2'], LEVELS[0], { tonnage: 55 })),
  ).toBe(bits(drawSeat(seat(4), ['laser.s2'], LEVELS[0], { tonnage: 55 })));
});

it('draws a seat again for every input that changes its gun', () => {
  const seat: ISeatHardpoint = {
    id: 'arm',
    section,
    location: MechLocation.LEFT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'arm',
      rest: { ...IDENTITY_FRAME, origin: [7, 2, 30] as const, scale: 2 },
    },
  };
  const fit = { width: 1, height: 1, front: 2 };
  const drawn: Parameters<typeof drawSeat>[] = [
    [seat, ['laser.s2'], LEVELS[0], { tonnage: 55 }],
    // Each weight class has its own size.
    ...[35, 75, 100].map(
      (tonnage): Parameters<typeof drawSeat> => [
        seat,
        ['laser.s2'],
        LEVELS[0],
        { tonnage },
      ],
    ),
    [{ ...seat, heelDepth: 1 }, ['laser.s2'], LEVELS[0], { tonnage: 55 }],
    [{ ...seat, heelDepth: 2 }, ['laser.s2'], LEVELS[0], { tonnage: 55 }],
    [{ ...seat, muzzle: 9 }, ['laser.s2'], LEVELS[0], { tonnage: 55 }],
    [{ ...seat, barrelFit: fit }, ['laser.s2'], LEVELS[0], { tonnage: 55 }],
  ];
  const marks = drawn.map((args) => {
    const kept = bits(seatHardware(...args));
    expect(kept).toBe(bits(drawSeat(...args)));
    return kept;
  });
  expect(new Set(marks).size).toBe(drawn.length);
});

// Every pair differs in one thing alone, which changes the gun's length.
const lengthFit = { width: 1, height: 1, front: 3 };
const estimatedFit = { ...lengthFit, estimated: true as const };
type LengthInput = readonly [Partial<ISeatHardpoint>, twinReach?: number];
it.each<[string, LengthInput, LengthInput]>([
  ['its twin', [{}], [{}, 5]],
  ['the length of its twin', [{}, 5], [{}, 7]],
  ['its muzzle', [{ muzzle: 5 }], [{ muzzle: 7 }]],
  [
    'its printed barrel',
    [{ barrelFit: lengthFit }],
    [{ barrelFit: { ...lengthFit, front: 4 } }],
  ],
  [
    'its estimated barrel',
    [{ barrelFit: estimatedFit }],
    [{ barrelFit: { ...estimatedFit, front: 4 } }],
  ],
  [
    'whether its barrel is an estimate',
    [{ barrelFit: lengthFit, coveredLengths: ['arm'] }],
    [{ barrelFit: estimatedFit, coveredLengths: ['arm'] }],
  ],
  [
    'whether a length is covered',
    [{ barrelFit: estimatedFit }],
    [{ barrelFit: estimatedFit, coveredLengths: ['arm'] }],
  ],
  [
    'whose length is covered',
    [{ barrelFit: estimatedFit, coveredLengths: ['leg'] }],
    [{ barrelFit: estimatedFit, coveredLengths: ['arm'] }],
  ],
])('never gives a gun the drawing of one that differs in %s', (_, a, b) => {
  const seat: ISeatHardpoint = {
    id: 'arm',
    section,
    location: MechLocation.LEFT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'arm',
      rest: { ...IDENTITY_FRAME, origin: [5, 2, 30] as const, scale: 2 },
    },
  };
  const [first, second] = [a, b].map(([more, twinReach]) => {
    const args: Parameters<typeof drawSeat> = [
      { ...seat, ...more },
      ['laser.s2'],
      LEVELS[0],
      twinReach === undefined ? { tonnage: 55 } : { tonnage: 55, twinReach },
    ];
    const kept = bits(seatHardware(...args));
    expect(kept).toBe(bits(drawSeat(...args)));
    return kept;
  });
  expect(second).not.toBe(first);
});

it('keeps a gun length that belongs to one mech with that mech', () => {
  const [style, chassisId, wideId] = [
    'laser.s2',
    'long-gun-mech',
    'wide-gun-mech',
  ] as const;
  const lengths = WEAPON_SIZES.mechLength as Record<
    string,
    Record<string, number>
  >;
  // Two mechs whose guns differ in length alone, and two in width alone.
  lengths[chassisId] = { [style]: 3 };
  lengths[wideId] = {
    [style]: (3 * boardScaleFactor(100)) / boardScaleFactor(55),
  };
  try {
    const seat: ISeatHardpoint = {
      id: 'own-length',
      section,
      location: MechLocation.LEFT_ARM,
      facing: HardpointFacing.FRONT,
      group: G.Upper,
      anchor: {
        kind: HardpointAnchorKind.SEAT,
        seatId: 'own-length',
        rest: IDENTITY_FRAME,
      },
    };
    const [own, wide] = [
      { tonnage: 55, chassisId },
      { tonnage: 100, chassisId: wideId },
    ];
    expect(gunFactors(style, wide).along).toBe(gunFactors(style, own).along);
    const marks = [{ tonnage: 55 }, own, wide].map((sizing) => {
      const kept = bits(seatHardware(seat, [style], LEVELS[0], sizing));
      expect(kept).toBe(bits(drawSeat(seat, [style], LEVELS[0], sizing)));
      return kept;
    });
    expect(new Set(marks).size).toBe(3);
  } finally {
    delete lengths[chassisId];
    delete lengths[wideId];
  }
});

it('names a mesh by every one of its words', () => {
  const [surface] = awkwardSurfaces();
  for (const length of [3, 6, 9, 12, 15]) {
    const own = {
      ...surface,
      positions: new Float32Array(length),
      indices: Uint32Array.from({ length }, (_, i) => i),
    };
    const seen = new Set([meshKey([own])]);
    const faces = new Set([facesKey([own])]);
    for (let i = 0; i < length; i++) {
      own.positions[i] = -0;
      seen.add(meshKey([own]));
      faces.add(facesKey([own]));
      own.positions[i] = 0;
    }
    expect([seen.size, faces.size]).toEqual([length + 1, length + 1]);
    expect(seen.has(meshKey([own]))).toBe(true);
  }
  // The other two lists count just as much. Only `meshKey` reads normals.
  const own = {
    ...surface,
    normals: surface.normals.slice(),
    indices: surface.indices.slice(),
  };
  const [mesh, painted] = [meshKey([own]), facesKey([own])];
  for (let i = 0; i < own.normals.length; i++) {
    const was = own.normals[i];
    own.normals[i] = was === 0 ? (Object.is(was, 0) ? -0 : 0) : 0;
    expect(meshKey([own])).not.toBe(mesh);
    expect(facesKey([own])).toBe(painted);
    own.normals[i] = was;
  }
  for (let i = 0; i < own.indices.length; i++) {
    own.indices[i] ^= 1;
    expect(meshKey([own])).not.toBe(mesh);
    expect(facesKey([own])).not.toBe(painted);
    own.indices[i] ^= 1;
  }
  expect([meshKey([own]), facesKey([own])]).toEqual([mesh, painted]);
  expect(facesKey([{ ...own, material: M.Eye }])).not.toBe(painted);
  const twin = { ...surface, positions: surface.positions.slice() };
  expect(meshKey([twin])).not.toBe(meshKey([surface]));
});

it('tells apart every two values that could give two results', () => {
  const values = [
    0,
    -0,
    NaN,
    Infinity,
    -Infinity,
    null,
    '0',
    'NaN',
    {},
    { a: undefined },
    { a: null },
    { a: 0 },
    [undefined],
    [null],
    [],
  ];
  expect(new Set(values.map((v) => valueKey([v]))).size).toBe(values.length);
  for (const value of [new Map(), new Set(), new Float32Array(1), () => 1])
    expect(() => valueKey({ value })).toThrow('Only plain values');
});

it('forgets what was unused for longest once it is full', () => {
  const memory = new MeshMemory(100);
  let made = 0;
  const recall = (key: string) =>
    memory.recall(key, () => ({ n: ++made, data: new Float32Array(10) })).n;
  expect(['a', 'b', 'a', 'c', 'a', 'b'].map(recall)).toEqual([
    1, 2, 1, 3, 1, 4,
  ]);
});
