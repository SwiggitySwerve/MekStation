/** @spec docs/miniature-weapon-mounts.md */
import { attachmentFrame } from '../attachmentFrame';
import {
  applyFrame,
  determinant,
  frameErrors,
  IDENTITY_FRAME,
  rotateDirection,
  rotation,
  type FrameVec3,
  type IFrame,
} from '../frames';

const seat: IFrame = {
  origin: [7, -11, 13],
  forward: [-1, 0, 0],
  up: [0, 0.6, 0.8],
  scale: 2.5,
};
const point: FrameVec3 = [2, -3, 4];
const normals = {
  back: [0, -1, 0],
  bottom: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
} as const;
const inward = {
  front: [0, -1, 0],
  top: [0, 0, -1],
  bottom: [0, 0, 1],
  left: [1, 0, 0],
  right: [-1, 0, 0],
} as const;

function close(actual: FrameVec3, expected: FrameVec3) {
  actual.forEach((value, axis) =>
    expect(value).toBeCloseTo(expected[axis], 12),
  );
}

it.each([
  ['front', 'back'],
  ['top', 'bottom'],
  ['bottom', 'bottom'],
  ['top', 'left'],
  ['top', 'right'],
  ['left', 'bottom'],
  ['right', 'bottom'],
  ['left', 'right'],
  ['right', 'left'],
] as const)(
  'meets the %s seat with the %s contact at its pivot',
  (face, side) => {
    const frame = attachmentFrame(seat, face, { face: side, point });
    expect(frame).toBeDefined();
    expect(frameErrors(frame!)).toEqual([]);
    expect(determinant(rotation(frame!))).toBeCloseTo(1, 12);
    expect(frame!.scale).toBe(seat.scale);
    close(frame!.forward, seat.forward);
    close(applyFrame(frame!, point), seat.origin);
    close(
      rotateDirection(frame!, normals[side]),
      rotateDirection(seat, inward[face]),
    );
  },
);

it.each([
  ['front', 'bottom'],
  ['front', 'left'],
  ['front', 'right'],
  ['top', 'back'],
  ['bottom', 'back'],
  ['bottom', 'left'],
  ['bottom', 'right'],
  ['left', 'back'],
  ['right', 'back'],
  ['left', 'left'],
  ['right', 'right'],
] as const)(
  'rejects %s to %s when it would reverse or invert the model',
  (face, side) => {
    expect(attachmentFrame(seat, face, { face: side, point })).toBeUndefined();
  },
);

it('keeps a centered rear plug upright on a front seat', () => {
  expect(
    attachmentFrame(seat, 'front', { face: 'back', point: [0, 0, 0] }),
  ).toEqual(seat);
});

it('rejects invalid axes, negative scale and nonfinite contacts', () => {
  const bottom = { face: 'bottom', point } as const;
  expect(
    attachmentFrame({ ...IDENTITY_FRAME, up: [0, 1, 1] }, 'left', bottom),
  ).toBeUndefined();
  expect(
    attachmentFrame({ ...seat, scale: -1 }, 'top', bottom),
  ).toBeUndefined();
  expect(
    attachmentFrame(seat, 'right', { ...bottom, point: [0, NaN, 0] }),
  ).toBeUndefined();
});
