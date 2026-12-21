/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import {
  bindCatapultSockets,
  catapultSeat,
  prepareCatapultCarrier,
  type ICatapultSocket,
  type ICatapultCarrier,
} from '../gallery/catapultCarrier';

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
