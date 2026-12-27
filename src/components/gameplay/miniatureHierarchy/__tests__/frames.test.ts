/**
 * Tests for right-handed frame transforms.
 */
import {
  IDENTITY_FRAME,
  applyFrame,
  childToBody,
  composeFrames,
  cross,
  determinant,
  frameErrors,
  frameFromMatrix,
  invertFrame,
  moduleToParent,
  rotateDirection,
  rotation,
  type FrameMatrix,
  type FrameVec3,
  type IFrame,
} from '../frames';
import { SectionId } from '../sectionHierarchy';

const closeVec = (a: readonly number[], b: readonly number[], digits = 10) => {
  expect(a).toHaveLength(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
};

describe('frames', () => {
  const yaw90: IFrame = {
    origin: [2, 3, 4],
    forward: [-1, 0, 0],
    up: [0, 0, 1],
    scale: 2,
  };

  it('computes cross, rotation, determinant, applyFrame, rotateDirection, compose, and invert', () => {
    expect(cross([0, 1, 0], [0, 0, 1])).toEqual([1, 0, 0]);
    const R = rotation(yaw90);
    expect(determinant(R)).toBeCloseTo(1, 12);
    closeVec(R[0], [0, 1, 0], 12);
    closeVec(R[1], [-1, 0, 0], 12);
    closeVec(R[2], [0, 0, 1], 12);

    closeVec(applyFrame(yaw90, [1, 2, 3]), [2 - 4, 3 + 2, 4 + 6], 12);
    closeVec(rotateDirection(yaw90, [0, 1, 0]), [-1, 0, 0], 12);

    const roundTrip = composeFrames(yaw90, invertFrame(yaw90));
    closeVec(roundTrip.origin, [0, 0, 0], 10);
    closeVec(roundTrip.forward, [0, 1, 0], 12);
    closeVec(roundTrip.up, [0, 0, 1], 12);
    expect(roundTrip.scale).toBeCloseTo(1, 12);

    const plug: IFrame = {
      origin: [0, -1, 0],
      forward: [0, 1, 0],
      up: [0, 0, 1],
      scale: 0.5,
    };
    const m2p = moduleToParent(yaw90, plug);
    closeVec(applyFrame(m2p, plug.origin), yaw90.origin, 10);
    const childLocal: IFrame = {
      origin: [0, 2, 0],
      forward: [0, 1, 0],
      up: [0, 0, 1],
      scale: 1,
    };
    const c2b = childToBody(IDENTITY_FRAME, m2p, childLocal);
    closeVec(c2b.origin, applyFrame(m2p, childLocal.origin), 10);
  });

  it('validates frames and rejects improper transforms in frameErrors and frameFromMatrix', () => {
    expect(frameErrors(IDENTITY_FRAME)).toEqual([]);
    expect(frameErrors(yaw90)).toEqual([]);
    expect(frameErrors({ ...IDENTITY_FRAME, scale: 0 })).toContain(
      'Scale must be positive',
    );
    expect(frameErrors({ ...IDENTITY_FRAME, forward: [0, 2, 0] })).toContain(
      'Forward is not a unit vector',
    );
    expect(frameErrors({ ...IDENTITY_FRAME, up: [0, 0, 2] })).toContain(
      'Up is not a unit vector',
    );
    expect(frameErrors({ ...IDENTITY_FRAME, up: [0, 1, 0] })).toContain(
      'Forward and up are not perpendicular',
    );
    expect(frameErrors({ ...IDENTITY_FRAME, origin: [NaN, 0, 0] })).toContain(
      'Non-finite frame value',
    );

    const scaledR = rotation(yaw90).map((col) =>
      col.map((v) => v * 3),
    ) as unknown as FrameMatrix;
    const recovered = frameFromMatrix(scaledR, [1, 2, 3]);
    expect(recovered.scale).toBeCloseTo(3, 12);
    closeVec(recovered.origin, [1, 2, 3], 12);

    const reflection: FrameMatrix = [
      [-1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    expect(() => frameFromMatrix(reflection, [0, 0, 0])).toThrow('Reflection');
  });
});
