/**
 * Tests for hardpoint table validation and omission predicates.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { IDENTITY_FRAME, type IFrame } from '../frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
  SectionCutMode,
  hardpointOmitted,
  hardpointTableErrors,
  isChassisHardpointTable,
  type IChassisHardpointTable,
  type IHardpoint,
} from '../hardpoints';
import {
  SECTION_TREE,
  SectionId,
  omittedSectionsForLocations,
} from '../sectionHierarchy';

function validPreparedTable(): IChassisHardpointTable {
  const seatFrame: IFrame = {
    origin: [13.2, 2.4, 29.2],
    forward: [0, 1, 0],
    up: [0, 0, 1],
    scale: 1.5,
  };
  return {
    version: 1,
    chassisId: 'wasp-wsp-1l',
    source: ChassisSource.PREPARED_BODY,
    configuration: MechConfiguration.BIPED,
    sections: SECTION_TREE.map((n) => n.id),
    joints: [
      {
        section: SectionId.LEFT_SHOULDER,
        parent: SectionId.LEFT_TORSO,
        rest: IDENTITY_FRAME,
      },
    ],
    hardpoints: [
      {
        id: 'right-elbow',
        section: SectionId.RIGHT_FOREARM,
        location: MechLocation.RIGHT_ARM,
        facing: HardpointFacing.FRONT,
        group: MechPartGroup.Upper,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'right-elbow',
          rest: seatFrame,
        },
        allowed: ['laser.s2'],
      },
      {
        id: 'left-shin',
        section: SectionId.LEFT_SHIN,
        location: MechLocation.LEFT_LEG,
        facing: HardpointFacing.FRONT,
        group: MechPartGroup.Lower,
        anchor: {
          kind: HardpointAnchorKind.SEAT,
          seatId: 'left-shin',
          rest: IDENTITY_FRAME,
        },
      },
    ],
  };
}

describe('hardpoints', () => {
  it('rejects non-finite mounting depths', () => {
    const table = validPreparedTable();
    const hardpoints = [{ ...table.hardpoints[0], collarFront: Infinity }];
    expect(hardpointTableErrors({ ...table, hardpoints }).join(' ')).toMatch(
      /right-elbow.*collarFront/,
    );
  });

  it('rejects malformed saddle dimensions', () => {
    const table = validPreparedTable();
    for (const saddle of [
      { center: [0, 1, 0], size: [1, 1, 1] },
      { center: [1, 2, 3], size: [1, 0, 1] },
      { center: [0, Infinity, 0], size: [1, 1, 1] },
      { center: [0, 0, 0], size: [1, 1] },
    ]) {
      const hardpoints = [{ ...table.hardpoints[0], saddle }];
      expect(hardpointTableErrors({ ...table, hardpoints }).join(' ')).toMatch(
        /right-elbow.*saddle/,
      );
    }
  });

  it.each([
    null,
    { width: 0, height: 2, front: 0 },
    { width: 3, height: -1, front: 0 },
    { width: 3, height: 2, front: NaN },
    { width: Infinity, height: 2, front: 0 },
  ])('rejects an invalid pod face %p at the registry boundary', (podFace) => {
    const table = validPreparedTable();
    const hardpoints = [{ ...table.hardpoints[0], podFace }];
    expect(hardpointTableErrors({ ...table, hardpoints }).join(' ')).toMatch(
      /right-elbow.*podFace/,
    );
  });

  it('requires a backing plate deep enough to reach behind the pod face', () => {
    const table = validPreparedTable();
    const seat = {
      ...table.hardpoints[0],
      podFace: { width: 2, height: 2, front: 0.4 },
    };
    for (const emptyCover of [undefined, { width: 2, height: 2, depth: 0.1 }]) {
      const hardpoints = [{ ...seat, emptyCover }];
      expect(hardpointTableErrors({ ...table, hardpoints }).join(' ')).toMatch(
        /right-elbow.*backing/,
      );
    }
  });

  it('accepts a valid prepared-body hardpoint table', () => {
    const table = validPreparedTable();
    expect(hardpointTableErrors(table)).toEqual([]);
    expect(isChassisHardpointTable(table)).toBe(true);
  });

  it('rejects non-objects, wrong version, and non-biped configuration', () => {
    expect(hardpointTableErrors(null).length).toBeGreaterThan(0);
    expect(hardpointTableErrors([]).length).toBeGreaterThan(0);

    const badVersion = { ...validPreparedTable(), version: 2 };
    expect(hardpointTableErrors(badVersion).length).toBeGreaterThan(0);
    expect(isChassisHardpointTable(badVersion)).toBe(false);

    const quad = {
      ...validPreparedTable(),
      configuration: MechConfiguration.QUAD,
    };
    expect(hardpointTableErrors(quad).length).toBeGreaterThan(0);
  });

  it('rejects duplicate hardpoint IDs, invalid sections, and non-biped locations', () => {
    const base = validPreparedTable();
    const dupId = {
      ...base,
      hardpoints: [base.hardpoints[0], base.hardpoints[0]],
    };
    expect(hardpointTableErrors(dupId).join('\n')).toMatch(/duplicate/i);

    const badSection = {
      ...base,
      sections: [SectionId.PELVIS, 'not-a-section'],
    };
    expect(hardpointTableErrors(badSection).length).toBeGreaterThan(0);

    const badHpSection = {
      ...base,
      hardpoints: [{ ...base.hardpoints[0], section: 'bogus-section' }],
    };
    expect(hardpointTableErrors(badHpSection).length).toBeGreaterThan(0);

    const nonBipedLoc = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[1],
          location: MechLocation.FRONT_LEFT_LEG,
        },
      ],
    };
    expect(hardpointTableErrors(nonBipedLoc).length).toBeGreaterThan(0);
  });

  it('rejects hardpoint group mismatches against isUntwistedLegWeaponLocation', () => {
    const base = validPreparedTable();
    const legUpper = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[1],
          location: MechLocation.LEFT_LEG,
          group: MechPartGroup.Upper,
        },
      ],
    };
    expect(hardpointTableErrors(legUpper).length).toBeGreaterThan(0);

    const armLower = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[0],
          location: MechLocation.RIGHT_ARM,
          group: MechPartGroup.Lower,
        },
      ],
    };
    expect(hardpointTableErrors(armLower).length).toBeGreaterThan(0);
  });

  it('rejects joints whose parent disagrees with SECTION_TREE or whose frame is invalid', () => {
    const base = validPreparedTable();
    const wrongParent = {
      ...base,
      joints: [
        {
          section: SectionId.LEFT_UPPER_ARM,
          parent: SectionId.LEFT_TORSO,
          rest: IDENTITY_FRAME,
        },
      ],
    };
    expect(hardpointTableErrors(wrongParent).length).toBeGreaterThan(0);

    const pelvisJoint = {
      ...base,
      joints: [
        {
          section: SectionId.PELVIS,
          parent: SectionId.CENTER_TORSO,
          rest: IDENTITY_FRAME,
        },
      ],
    };
    expect(hardpointTableErrors(pelvisJoint).length).toBeGreaterThan(0);

    const badJointFrame = {
      ...base,
      joints: [
        {
          section: SectionId.LEFT_SHOULDER,
          parent: SectionId.LEFT_TORSO,
          rest: {
            origin: [0, 0, 0],
            forward: [0, 2, 0],
            up: [0, 0, 1],
            scale: 1,
          },
        },
      ],
    };
    expect(hardpointTableErrors(badJointFrame).length).toBeGreaterThan(0);
  });

  it('rejects seat anchors with invalid or malformed frames without throwing', () => {
    const base = validPreparedTable();
    const badSeatFrame = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[0],
          anchor: {
            kind: HardpointAnchorKind.SEAT,
            seatId: 'right-elbow',
            rest: {
              origin: [0, 0, 0],
              forward: [0, 1, 0],
              up: [0, 0, 1],
              scale: 0,
            },
          },
        },
      ],
    };
    expect(hardpointTableErrors(badSeatFrame).length).toBeGreaterThan(0);

    const malformedSeatFrame = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[0],
          anchor: {
            kind: HardpointAnchorKind.SEAT,
            seatId: 'right-elbow',
            rest: null,
          },
        },
      ],
    };
    expect(() => hardpointTableErrors(malformedSeatFrame)).not.toThrow();
    expect(hardpointTableErrors(malformedSeatFrame).length).toBeGreaterThan(0);
  });

  it('evaluates hardpointOmitted through effectiveSection (including torso-hosted arm pods)', () => {
    const forearmHp: IHardpoint = {
      id: 'left-forearm',
      section: SectionId.LEFT_FOREARM,
      location: MechLocation.LEFT_ARM,
      facing: HardpointFacing.FRONT,
      group: MechPartGroup.Upper,
      anchor: { kind: HardpointAnchorKind.PROCEDURAL },
    };
    const torsoHostedArmPod: IHardpoint = {
      id: 'left-pod',
      section: SectionId.LEFT_TORSO,
      location: MechLocation.LEFT_ARM,
      facing: HardpointFacing.FRONT,
      group: MechPartGroup.Upper,
      anchor: { kind: HardpointAnchorKind.PROCEDURAL },
    };
    const shoulderHp: IHardpoint = {
      id: 'left-shoulder-lrm',
      section: SectionId.LEFT_SHOULDER,
      location: MechLocation.LEFT_TORSO,
      facing: HardpointFacing.FRONT,
      group: MechPartGroup.Upper,
      anchor: { kind: HardpointAnchorKind.PROCEDURAL },
    };

    const armLost = omittedSectionsForLocations(['left_arm']);
    const torsoLost = omittedSectionsForLocations(['left_torso']);

    expect(hardpointOmitted(forearmHp, [])).toBe(false);
    expect(hardpointOmitted(forearmHp, [SectionId.LEFT_HAND])).toBe(false);
    expect(hardpointOmitted(forearmHp, [SectionId.LEFT_FOREARM])).toBe(true);
    expect(hardpointOmitted(forearmHp, armLost)).toBe(true);
    expect(hardpointOmitted(forearmHp, torsoLost)).toBe(true);

    // Torso-hosted arm pod still drops when LEFT_ARM is lost.
    expect(hardpointOmitted(torsoHostedArmPod, armLost)).toBe(true);
    expect(hardpointOmitted(torsoHostedArmPod, torsoLost)).toBe(true);
    // Shoulder-hosted LT weapon survives arm loss and drops with LT loss.
    expect(hardpointOmitted(shoulderHp, armLost)).toBe(false);
    expect(hardpointOmitted(shoulderHp, torsoLost)).toBe(true);
  });

  it('validates optional role, customOnly, emptyCover, and sectionCuts fields', () => {
    const base = validPreparedTable();
    const extended: IChassisHardpointTable = {
      ...base,
      hardpoints: [
        {
          ...base.hardpoints[0],
          role: SeatRole.ALTERNATE,
          customOnly: false,
          emptyCover: {
            width: 2.0,
            height: 1.5,
            depth: 0.4,
            material: MechPartMaterial.Armor,
          },
        },
        base.hardpoints[1],
      ],
      sectionCuts: [
        {
          section: SectionId.LEFT_UPPER_ARM,
          group: MechPartGroup.Upper,
          mode: SectionCutMode.REMOVE_SHELLS,
          plane: { point: [-6.5, 0, 0], normal: [-1, 0, 0] },
        },
        {
          section: SectionId.LEFT_TORSO,
          group: MechPartGroup.Upper,
          mode: SectionCutMode.CLIP_AND_CAP,
          plane: { point: [-3.5, 0, 0], normal: [-1, 0, 0] },
          bounds: { lo: [-10, -8, 28], hi: [0, 8, 46] },
        },
      ],
    };
    expect(hardpointTableErrors(extended)).toEqual([]);
    expect(isChassisHardpointTable(extended)).toBe(true);

    expect(
      hardpointTableErrors({
        ...base,
        hardpoints: [{ ...base.hardpoints[0], role: 'bad-role' }],
      }).length,
    ).toBeGreaterThan(0);

    expect(
      hardpointTableErrors({
        ...base,
        hardpoints: [
          {
            ...base.hardpoints[0],
            emptyCover: { width: -1, height: 1, depth: 0.5 },
          },
        ],
      }).length,
    ).toBeGreaterThan(0);

    expect(
      hardpointTableErrors({
        ...base,
        sectionCuts: [
          {
            section: SectionId.LEFT_TORSO,
            group: MechPartGroup.Upper,
            mode: SectionCutMode.CLIP_AND_CAP,
            plane: { point: [-3.5, 0, 0], normal: [0, 0, 0] },
          },
        ],
      }).length,
    ).toBeGreaterThan(0);

    expect(
      hardpointTableErrors({
        ...base,
        sectionCuts: [
          {
            section: SectionId.LEFT_TORSO,
            group: MechPartGroup.Upper,
            mode: SectionCutMode.CLIP_AND_CAP,
            plane: { point: [-3.5, 0, 0], normal: [-1, 0, 0] },
            bounds: { lo: [5, 0, 0], hi: [2, 10, 10] },
          },
        ],
      }).length,
    ).toBeGreaterThan(0);
  });
});
