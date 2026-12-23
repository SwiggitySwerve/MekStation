/**
 * Quad ProtoMech hit remapping at pinned MegaMek: quads have no arms, and
 * arm results hit the single Legs location (`ProtoMek.java:698-731`,
 * goalPins.megamek 48fcb2f64a1b3f2d575707ce5653dad64927b587).
 */

import { describe, expect, it } from '@jest/globals';

import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { mapSlotToLocation } from '../hitLocation';

describe('mapSlotToLocation — Quad ProtoMech', () => {
  it('sends both arm results to Legs', () => {
    expect(mapSlotToLocation('right_arm', ProtoChassis.QUAD, false)).toBe(
      ProtoLocation.LEGS,
    );
    expect(mapSlotToLocation('left_arm', ProtoChassis.QUAD, false)).toBe(
      ProtoLocation.LEGS,
    );
  });

  it('keeps Legs, Head, Torso and Main Gun', () => {
    expect(mapSlotToLocation('legs', ProtoChassis.QUAD, true)).toBe(
      ProtoLocation.LEGS,
    );
    expect(mapSlotToLocation('head', ProtoChassis.QUAD, true)).toBe(
      ProtoLocation.HEAD,
    );
    expect(mapSlotToLocation('torso', ProtoChassis.QUAD, true)).toBe(
      ProtoLocation.TORSO,
    );
    expect(mapSlotToLocation('main_gun', ProtoChassis.QUAD, true)).toBe(
      ProtoLocation.MAIN_GUN,
    );
  });

  it('never resolves to Front or Rear Legs', () => {
    const slots = [
      'main_gun',
      'right_arm',
      'left_arm',
      'legs',
      'torso',
      'head',
    ] as const;
    for (const slot of slots) {
      const location = mapSlotToLocation(slot, ProtoChassis.QUAD, false);
      expect(location).not.toBe(ProtoLocation.FRONT_LEGS);
      expect(location).not.toBe(ProtoLocation.REAR_LEGS);
    }
  });

  it('keeps arms for a biped', () => {
    expect(mapSlotToLocation('right_arm', ProtoChassis.BIPED, false)).toBe(
      ProtoLocation.RIGHT_ARM,
    );
    expect(mapSlotToLocation('left_arm', ProtoChassis.BIPED, false)).toBe(
      ProtoLocation.LEFT_ARM,
    );
  });

  it('returns null for a near miss', () => {
    expect(mapSlotToLocation('near_miss', ProtoChassis.QUAD, false)).toBeNull();
  });
});
