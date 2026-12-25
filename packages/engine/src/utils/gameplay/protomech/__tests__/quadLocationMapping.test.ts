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
});
