/**
 * One ProtoMech damage step at pinned MegaMek (goalPins.megamek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587): `TWDamageManager.java:577-751`,
 * `ProtoMek.java:129,745-757`.
 */

import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { applyProtoLocationDamage, protoTransferLocation } from '../damage';

function step(
  overrides: Partial<Parameters<typeof applyProtoLocationDamage>[0]>,
) {
  return applyProtoLocationDamage({
    location: ProtoLocation.HEAD,
    damage: 1,
    armor: 2,
    structure: 2,
    destroyed: false,
    pilotDamageTaken: 0,
    ...overrides,
  });
}

describe('protoTransferLocation', () => {
  it('sends every location but the torso to the torso', () => {
    for (const location of [
      ProtoLocation.HEAD,
      ProtoLocation.LEFT_ARM,
      ProtoLocation.RIGHT_ARM,
      ProtoLocation.LEGS,
      ProtoLocation.MAIN_GUN,
    ]) {
      expect(protoTransferLocation(location)).toBe(ProtoLocation.TORSO);
    }
    expect(protoTransferLocation(ProtoLocation.TORSO)).toBeNull();
  });
});

describe('applyProtoLocationDamage', () => {
  it('armor-only damage rolls no critical', () => {
    expect(step({ damage: 2 })).toEqual(
      expect.objectContaining({
        absorbed: 2,
        armorRemaining: 0,
        structureRemaining: 2,
        criticalRoll: false,
        locationDestroyed: false,
        transferTo: null,
      }),
    );
  });

  it('structure damage rolls one critical', () => {
    expect(step({ damage: 3 })).toEqual(
      expect.objectContaining({
        structureRemaining: 1,
        criticalRoll: true,
        locationDestroyed: false,
        pilotHits: 0,
      }),
    );
  });

  it('a destroyed head wounds once, transfers the rest, and does not destroy the unit', () => {
    expect(step({ damage: 6 })).toEqual(
      expect.objectContaining({
        absorbed: 4,
        structureRemaining: 0,
        locationDestroyed: true,
        criticalRoll: true,
        pilotHits: 1,
        remaining: 2,
        transferTo: ProtoLocation.TORSO,
        unitDestroyed: false,
      }),
    );
  });

  it('structure equal to the damage is destroyed', () => {
    expect(step({ armor: 0, structure: 2, damage: 2 }).locationDestroyed).toBe(
      true,
    );
  });

  it('caps destruction wounds by what the location already caused', () => {
    expect(
      step({
        location: ProtoLocation.TORSO,
        armor: 0,
        structure: 3,
        damage: 3,
        pilotDamageTaken: 2,
      }),
    ).toEqual(
      expect.objectContaining({
        pilotHits: 1,
        unitDestroyed: true,
        remaining: 0,
        transferTo: null,
      }),
    );
  });

  it('a destroyed location passes all damage to the torso without a critical', () => {
    expect(
      step({ destroyed: true, armor: 0, structure: 0, damage: 3 }),
    ).toEqual(
      expect.objectContaining({
        absorbed: 0,
        criticalRoll: false,
        pilotHits: 0,
        remaining: 3,
        transferTo: ProtoLocation.TORSO,
      }),
    );
  });

  it('main gun destruction causes no pilot damage', () => {
    expect(
      step({
        location: ProtoLocation.MAIN_GUN,
        armor: 0,
        structure: 1,
        damage: 2,
      }),
    ).toEqual(
      expect.objectContaining({
        locationDestroyed: true,
        pilotHits: 0,
        transferTo: ProtoLocation.TORSO,
      }),
    );
  });
});
