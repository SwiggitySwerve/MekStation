/**
 * A kept result may only stand in for one that would come out bit for bit
 * the same, and it may not outlive a change to its input or to itself.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { seatHardware as drawSeat } from '@/components/gameplay/miniatureAssets/seatHardware';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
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
const cut = (x: number): ISectionCut => ({
  section,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [x, 0, 0], normal: [1, 0, 0] },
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
