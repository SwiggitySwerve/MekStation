/**
 * Tests for right-handed frame transforms and section-joint body composition.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import * as contract from '../../../../../scripts/miniatures/mounts/contract';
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
  sectionToBody,
  type FrameMatrix,
  type FrameVec3,
  type IFrame,
  type ISectionJoint,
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

  it('composes sectionToBody from PELVIS down through joint chains and skips missing joints', () => {
    expect(sectionToBody([], SectionId.PELVIS)).toEqual(IDENTITY_FRAME);
    expect(sectionToBody([], SectionId.LEFT_HAND)).toEqual(IDENTITY_FRAME);

    // Non-commutative chain: CT shifts +Z by 10, LT rotates yaw +90 and scales x2,
    // LEFT_SHOULDER is omitted (shares LT frame), LEFT_UPPER_ARM shifts +Y by 3,
    // LEFT_FOREARM rolls +90 and shifts +X by 1, LEFT_HAND shifts +Y by 2.
    const ctJoint: ISectionJoint = {
      section: SectionId.CENTER_TORSO,
      parent: SectionId.PELVIS,
      rest: {
        origin: [0, 0, 10],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 1,
      },
    };
    const ltJoint: ISectionJoint = {
      section: SectionId.LEFT_TORSO,
      parent: SectionId.CENTER_TORSO,
      rest: {
        origin: [-4, 0, 2],
        forward: [-1, 0, 0],
        up: [0, 0, 1],
        scale: 2,
      },
    };
    const upperArmJoint: ISectionJoint = {
      section: SectionId.LEFT_UPPER_ARM,
      parent: SectionId.LEFT_SHOULDER,
      rest: {
        origin: [0, 3, 0],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 0.5,
      },
    };
    const forearmJoint: ISectionJoint = {
      section: SectionId.LEFT_FOREARM,
      parent: SectionId.LEFT_UPPER_ARM,
      rest: {
        origin: [1, 0, 0],
        forward: [0, 1, 0],
        up: [1, 0, 0],
        scale: 1,
      },
    };
    const handJoint: ISectionJoint = {
      section: SectionId.LEFT_HAND,
      parent: SectionId.LEFT_FOREARM,
      rest: {
        origin: [0, 2, 0],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 1,
      },
    };

    // Pass joints intentionally out of tree order to prove traversal follows the tree.
    const joints = [handJoint, ltJoint, forearmJoint, ctJoint, upperArmJoint];

    // Missing shoulder shares LT's frame.
    expect(sectionToBody(joints, SectionId.LEFT_SHOULDER)).toEqual(
      sectionToBody(joints, SectionId.LEFT_TORSO),
    );

    const handFrame = sectionToBody(joints, SectionId.LEFT_HAND);
    const localPt: FrameVec3 = [0.5, 1.25, -0.75];
    const manual = applyFrame(
      ctJoint.rest,
      applyFrame(
        ltJoint.rest,
        applyFrame(
          upperArmJoint.rest,
          applyFrame(forearmJoint.rest, applyFrame(handJoint.rest, localPt)),
        ),
      ),
    );
    closeVec(applyFrame(handFrame, localPt), manual, 12);
  });

  it('is the single owner re-exported by scripts/miniatures/mounts/contract.ts', () => {
    expect(contract.IDENTITY_FRAME).toBe(IDENTITY_FRAME);
    expect(contract.cross).toBe(cross);
    expect(contract.rotation).toBe(rotation);
    expect(contract.determinant).toBe(determinant);
    expect(contract.frameErrors).toBe(frameErrors);
    expect(contract.frameFromMatrix).toBe(frameFromMatrix);
    expect(contract.applyFrame).toBe(applyFrame);
    expect(contract.rotateDirection).toBe(rotateDirection);
    expect(contract.composeFrames).toBe(composeFrames);
    expect(contract.invertFrame).toBe(invertFrame);
    expect(contract.moduleToParent).toBe(moduleToParent);
    expect(contract.childToBody).toBe(childToBody);
  });
});
