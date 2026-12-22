/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import {
  bindCatapultSockets,
  catapultSeat,
  keepHipDrums,
  prepareCatapultCarrier,
  type ICatapultSocket,
  type ICatapultCarrier,
} from '../gallery/catapultCarrier';
import { box, surface } from './catapult.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const sockets: readonly ICatapultSocket[] = [
  {
    id: 'left',
    location: L.CENTER_TORSO,
    style: 'pulse.s2',
    support: 2,
    shells: [5, 6],
  },
  {
    id: 'right',
    location: L.CENTER_TORSO,
    style: 'pulse.s2',
    support: 1,
    shells: [7],
  },
];
const weapons = ['pulse-b', 'pulse-a'].map((instanceId) => ({
  instanceId,
  location: L.CENTER_TORSO,
  style: 'pulse.s2' as const,
  isRearMounted: false,
}));

it('places the heel inside the measured contact and the tip at its original depth on a tilted axis', () => {
  const frame = {
    origin: [2, 11, 3],
    forward: [0, 0.8, -0.6],
    up: [0, 0.6, 0.8],
    scale: 1,
  } as const;
  const axis = { frame, reach: 4, width: 3, height: 2 };
  const seat = catapultSeat(sockets[0], axis);
  expect(seat.barrelFit).toEqual({
    width: 3,
    height: 2,
    front: 4 + HEEL_INSET,
  });
  const rest = seat.anchor.rest;
  const tip = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
  const contact = applyFrame(rest, [0, HEEL_INSET, 0]);
  for (const i of [0, 1, 2]) {
    expect(tip[i]).toBeCloseTo(frame.origin[i], 12);
    expect(contact[i]).toBeCloseTo(frame.origin[i] - 4 * frame.forward[i], 12);
  }
  for (const invalid of [
    { frame: { ...frame, scale: 2 } },
    { reach: 0 },
    { height: NaN },
    { width: -1 },
  ])
    expect(() => catapultSeat(sockets[0], { ...axis, ...invalid })).toThrow(
      /measurement/,
    );
});

it('pairs identical weapons in canonical roster order and consumes each instance once', () => {
  expect(bindCatapultSockets(sockets, weapons)).toEqual(['pulse-b', 'pulse-a']);
  expect(() => bindCatapultSockets(sockets, [weapons[0], weapons[0]])).toThrow(
    /instance/,
  );
  expect(() => bindCatapultSockets(sockets, weapons.slice(1))).toThrow(
    /roster/,
  );
  expect(() =>
    bindCatapultSockets(sockets, [
      ...weapons,
      { ...weapons[1], instanceId: 'extra' },
    ]),
  ).toThrow(/roster/);
  for (const change of [
    { isRearMounted: true },
    { style: 'laser.s2' as const },
    { location: L.LEFT_TORSO },
  ])
    expect(() =>
      bindCatapultSockets(sockets, [weapons[0], { ...weapons[1], ...change }]),
    ).toThrow(/roster/);
});

it('rejects duplicate physical sockets, shared shells and supports selected for removal', () => {
  for (const change of [
    { id: 'left' },
    { id: '' },
    { shells: [] },
    { shells: [7, 7] },
    { shells: [6, 7] },
    { support: 5 },
    { shells: [2] },
    { shells: [-1] },
    { shells: [1.5] },
    { flange: 5 },
  ]) {
    expect(() =>
      bindCatapultSockets([sockets[0], { ...sockets[1], ...change }], weapons),
    ).toThrow(/socket|shell|support|flange/);
  }
  // Two independently seated launchers may share one retained housing.
  expect(
    bindCatapultSockets([sockets[0], { ...sockets[1], support: 2 }], weapons),
  ).toEqual(['pulse-b', 'pulse-a']);
});

it('rejects an unrelated print even when handed its matching catalog digests', async () => {
  const id = 'catapult-cplt-c1';
  const asset = stockModel(id)!;
  const spec = {
    id: id as ICatapultCarrier['id'],
    reviewed: { board: asset.board.sha256, studio: asset.studio.sha256 },
    sockets: () => sockets,
  };
  await expect(
    prepareCatapultCarrier(spec, asset, id, 'not-read'),
  ).rejects.toThrow(/identity/i);
});

describe('keeping only the hip drum of a lost leg', () => {
  // A pelvis, then a drum on each side with a casting and a foot under it.
  const legs = surface(
    G.Lower,
    box([-1, 1], [-1, 1], [6, 10]),
    ...[-1, 1].flatMap((sign) => {
      const x = (a: number, b: number): [number, number] =>
        sign < 0 ? [-b, -a] : [a, b];
      return [
        box(x(3, 5), [-1, 1], [6, 10]),
        box(x(6, 7), [-1, 1], [2, 10]),
        box(x(3, 5), [-1, 1], [0, 4]),
      ];
    }),
  );
  const thigh = (section: S, x: [number, number]): ISectionCut => ({
    section,
    group: G.Lower,
    mode: SectionCutMode.REMOVE_SHELLS,
    plane: { point: [0, 0, 1], normal: [0, 0, -1] },
    bounds: { lo: [x[0], -5, 0], hi: [x[1], 5, 12] },
  });
  const cuts = (reach: number) => [
    thigh(S.LEFT_THIGH, [-reach, 0]),
    thigh(S.RIGHT_THIGH, [0, reach]),
  ];

  it('places a cut that takes every casting but the drum', () => {
    const placed = keepHipDrums([legs], [legs], cuts(20));
    for (const cut of placed) {
      expect(cut.mode).toBe(SectionCutMode.REMOVE_SHELLS);
      // Above the taller casting's middle (6), below the drum's (8).
      expect(cut.plane.point[2]).toBeGreaterThan(6);
      expect(cut.plane.point[2]).toBeLessThan(8);
    }
  });

  it('keeps a low pelvis whose middle lies just inside a thigh cut', () => {
    // As on the K prints: it hangs below the plane, a little right of centre.
    const body = [legs, surface(G.Lower, box([-1, 1.6], [2, 3], [3, 10]))];
    expect(() => keepHipDrums(body, body, cuts(20))).not.toThrow();
  });

  it('refuses a casting that a moved top welds to the drum', () => {
    // It joins the right drum to its casting, so the pair would stay or go.
    const welded = surface(G.Lower, box([5, 6], [-1, 1], [6, 10]));
    expect(() => keepHipDrums([legs], [legs, welded], cuts(20))).toThrow(
      /hip drum right-thigh/,
    );
  });

  it('refuses a casting that the cut bounds would leave behind', () => {
    expect(() => keepHipDrums([legs], [legs], cuts(5.5))).toThrow(/hip drum/);
  });
});
