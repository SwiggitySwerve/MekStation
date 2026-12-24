/**
 * ProtoMech hit table at pinned MegaMek
 * (`ProtoMek.java:661-737`, goalPins.megamek 48fcb2f64a1b3f2d575707ce5653dad64927b587).
 */

import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import {
  PROTO_HIT_TABLE,
  type ProtoHitSlot,
  determineProtoHitLocationFromRoll,
} from '../hitLocation';

describe('PROTO_HIT_TABLE', () => {
  const expected: Array<[number, ProtoHitSlot]> = [
    [2, 'main_gun'],
    [3, 'near_miss'],
    [4, 'right_arm'],
    [5, 'legs'],
    [6, 'torso'],
    [7, 'torso'],
    [8, 'torso'],
    [9, 'legs'],
    [10, 'left_arm'],
    [11, 'near_miss'],
    [12, 'head'],
  ];
  it.each(expected)('roll %i -> %s', (roll, slot) => {
    expect(PROTO_HIT_TABLE[roll]).toBe(slot);
  });
});

describe('determineProtoHitLocationFromRoll', () => {
  const biped = { chassisType: ProtoChassis.BIPED, hasMainGun: true };

  it.each([
    [[1, 1], ProtoLocation.MAIN_GUN],
    [[1, 2], null],
    [[2, 2], ProtoLocation.RIGHT_ARM],
    [[2, 3], ProtoLocation.LEGS],
    [[3, 4], ProtoLocation.TORSO],
    [[4, 5], ProtoLocation.LEGS],
    [[5, 5], ProtoLocation.LEFT_ARM],
    [[5, 6], null],
    [[6, 6], ProtoLocation.HEAD],
  ] as Array<[[number, number], ProtoLocation | null]>)(
    'biped dice %j -> %s',
    (dice, location) => {
      const result = determineProtoHitLocationFromRoll(dice, biped);
      expect(result.location).toBe(location);
      expect(result.roll).toBe(dice[0] + dice[1]);
    },
  );

  it('sends main-gun results to the torso without a main gun', () => {
    expect(
      determineProtoHitLocationFromRoll([1, 1], {
        chassisType: ProtoChassis.BIPED,
        hasMainGun: false,
      }).location,
    ).toBe(ProtoLocation.TORSO);
  });

  it('glider and ultraheavy use the biped table', () => {
    for (const chassisType of [ProtoChassis.GLIDER, ProtoChassis.ULTRAHEAVY]) {
      expect(
        determineProtoHitLocationFromRoll([2, 2], {
          chassisType,
          hasMainGun: false,
        }).location,
      ).toBe(ProtoLocation.RIGHT_ARM);
    }
  });

  it('rejects an impossible roll total', () => {
    expect(() => determineProtoHitLocationFromRoll([0, 1], biped)).toThrow(
      /out of range/,
    );
  });
});
