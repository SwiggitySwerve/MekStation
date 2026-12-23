/**
 * ProtoMech criticals at pinned MegaMek (goalPins.megamek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587): `TWGameManager.java:21110-21356,
 * 23315-23479`, `ProtoMek.java:129,251-258,334-343`.
 */

import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import {
  applyProtoCriticalHits,
  isProtoShadedCritical,
  protoCriticalHitCount,
} from '../criticalHits';

describe('protoCriticalHitCount', () => {
  it.each([
    [2, 0],
    [7, 0],
    [8, 1],
    [9, 1],
    [10, 2],
    [11, 2],
    [12, 3],
  ])('roll %i -> %i criticals', (roll, hits) => {
    expect(protoCriticalHitCount(roll)).toBe(hits);
  });
});

describe('isProtoShadedCritical', () => {
  it.each([
    [ProtoLocation.HEAD, 1, false],
    [ProtoLocation.HEAD, 2, true],
    [ProtoLocation.LEFT_ARM, 2, true],
    [ProtoLocation.TORSO, 1, true],
    [ProtoLocation.LEGS, 2, false],
    [ProtoLocation.LEGS, 3, true],
  ] as Array<[ProtoLocation, number, boolean]>)(
    '%s critical %i -> %s',
    (location, numHit, shaded) => {
      expect(isProtoShadedCritical(location, numHit)).toBe(shaded);
    },
  );
});

describe('applyProtoCriticalHits', () => {
  it('first head critical: sensor slot 0, head intact, no pilot hit', () => {
    expect(
      applyProtoCriticalHits({
        location: ProtoLocation.HEAD,
        hits: 1,
        critsHit: 0,
        pilotDamageTaken: 0,
      }),
    ).toEqual([
      {
        location: ProtoLocation.HEAD,
        slotIndex: 0,
        systemName: 'Head',
        numHit: 1,
        locationDestroyed: false,
        unitDestroyed: false,
        pilotHit: false,
      },
    ]);
  });

  it('three hits on a fresh head stop at two slots: head destroyed, one pilot hit, unit lives', () => {
    const applied = applyProtoCriticalHits({
      location: ProtoLocation.HEAD,
      hits: 3,
      critsHit: 0,
      pilotDamageTaken: 0,
    });
    expect(applied.map((c) => c.slotIndex)).toEqual([0, 1]);
    expect(applied[1]).toEqual(
      expect.objectContaining({
        locationDestroyed: true,
        unitDestroyed: false,
        pilotHit: true,
      }),
    );
  });

  it('second head critical after the head already wounded the pilot adds no wound', () => {
    const [applied] = applyProtoCriticalHits({
      location: ProtoLocation.HEAD,
      hits: 1,
      critsHit: 1,
      pilotDamageTaken: 1,
    });
    expect(applied.pilotHit).toBe(false);
    expect(applied.locationDestroyed).toBe(true);
  });

  it('third leg critical destroys the legs and wounds the pilot', () => {
    const [applied] = applyProtoCriticalHits({
      location: ProtoLocation.LEGS,
      hits: 1,
      critsHit: 2,
      pilotDamageTaken: 0,
    });
    expect(applied).toEqual(
      expect.objectContaining({
        systemName: 'Leg',
        locationDestroyed: true,
        pilotHit: true,
        unitDestroyed: false,
      }),
    );
  });

  it('every torso critical wounds the pilot and the third destroys the unit', () => {
    const applied = applyProtoCriticalHits({
      location: ProtoLocation.TORSO,
      hits: 3,
      critsHit: 0,
      pilotDamageTaken: 0,
    });
    expect(applied.map((c) => c.pilotHit)).toEqual([true, true, true]);
    expect(applied.map((c) => c.unitDestroyed)).toEqual([false, false, true]);
    expect(applied.some((c) => c.locationDestroyed)).toBe(false);
  });

  it('a main gun has no critical slots', () => {
    expect(
      applyProtoCriticalHits({
        location: ProtoLocation.MAIN_GUN,
        hits: 3,
        critsHit: 0,
        pilotDamageTaken: 0,
      }),
    ).toEqual([]);
  });
});
