/** ProtoMech BV 2.0 unit tests. */

import { describe, it, expect } from '@jest/globals';

import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { getLoggedUnresolvable } from '@/utils/construction/equipmentBV/catalogLoader';
import { calculateProtoMechBV } from '@/utils/construction/protomech/protoMechBV';

import { armor, buildProto, mount } from './protoMechBV.test.helpers';

// MegaMek 48fcb2f64, MiscType.java:1367-1370,9438-9464.
it.each(['ProtoQuadMeleeSystem', 'ProtoMechQuadMeleeSystem'])(
  'prices dynamic %s without static catalog misses',
  (equipmentId) => {
    getLoggedUnresolvable().clear();
    const unit = buildProto({
      tonnage: 9,
      chassisType: ProtoChassis.QUAD,
      equipment: [mount(equipmentId, ProtoLocation.TORSO)],
    });
    expect(calculateProtoMechBV(unit)).toMatchObject({
      offensiveEquipmentBV: 5,
      defensiveEquipmentBV: 0,
      weaponBV: 0,
    });
    expect([...getLoggedUnresolvable()]).toEqual([]);
  },
);

// =============================================================================
// Defensive BV coefficients
// =============================================================================

describe('calculateProtoMechBV — defensive BV', () => {
  it('armor 20 points → armorBV 50 (20 × 2.5)', () => {
    const proto = buildProto({
      tonnage: 5,
      chassisType: ProtoChassis.BIPED,
      walkMP: 4,
      jumpMP: 0,
      armorByLocation: armor({
        [ProtoLocation.HEAD]: 2,
        [ProtoLocation.TORSO]: 8,
        [ProtoLocation.LEFT_ARM]: 3,
        [ProtoLocation.RIGHT_ARM]: 3,
        [ProtoLocation.LEGS]: 4,
      }),
    });
    const bv = calculateProtoMechBV(proto);
    expect(bv.armorBV).toBeCloseTo(50, 5);
  });

  it('structure 12 points → structureBV 18 (12 × 1.5)', () => {
    const proto = buildProto({
      tonnage: 5,
      structureByLocation: armor({
        [ProtoLocation.HEAD]: 2,
        [ProtoLocation.TORSO]: 4,
        [ProtoLocation.LEFT_ARM]: 2,
        [ProtoLocation.RIGHT_ARM]: 2,
        [ProtoLocation.LEGS]: 2,
      }),
    });
    const bv = calculateProtoMechBV(proto);
    expect(bv.structureBV).toBeCloseTo(18, 5);
  });

  // A reopened draft reaches the calculator without a check of its values.
  it('counts no points that a saved design holds as text or not at all', () => {
    const points = armor({
      [ProtoLocation.HEAD]: '2' as unknown as number,
      [ProtoLocation.TORSO]: 8,
    });
    const text = buildProto({
      tonnage: 5,
      armorByLocation: points,
      structureByLocation: points,
    });
    expect(calculateProtoMechBV(text)).toMatchObject({
      armorBV: 20,
      structureBV: 12,
    });
    const missing = {
      ...text,
      armorByLocation: undefined,
      structureByLocation: undefined,
    } as unknown as typeof text;
    expect(calculateProtoMechBV(missing)).toMatchObject({
      armorBV: 0,
      structureBV: 0,
    });
  });
});

// =============================================================================
// Offensive BV + main gun
// =============================================================================

describe('calculateProtoMechBV — offensive BV', () => {
  it('no equipment has zero weapon, physical and offensive BV', () => {
    const proto = buildProto({ tonnage: 5 });
    const bv = calculateProtoMechBV(proto);
    expect(bv.weaponBV).toBe(0);
    expect(bv.physicalWeaponBV).toBe(0);
    expect(bv.offensiveBV).toBe(0);
  });

  it('speed factor applied to offensive total', () => {
    // Explicit Run 7, Jump 4: pinned Java speed factor 1.50.
    const proto = buildProto({
      tonnage: 5,
      walkMP: 6,
      runMP: 7,
      jumpMP: 4,
      equipment: [mount('clan-er-ppc', ProtoLocation.MAIN_GUN, true)],
    });
    const bv = calculateProtoMechBV(proto);
    expect(bv.speedFactor).toBe(1.5);
    expect(bv.weaponBV).toBeGreaterThan(0);
    expect(bv.offensiveBV).toBe(bv.weaponBV * 1.5);
  });
});

// =============================================================================
// Chassis multiplier application
// =============================================================================

describe('calculateProtoMechBV — chassis multipliers', () => {
  it('Glider retains its defensive bonus without a summary discount', () => {
    const biped = buildProto({
      tonnage: 5,
      chassisType: ProtoChassis.BIPED,
      walkMP: 6,
      jumpMP: 0,
      armorByLocation: armor({ [ProtoLocation.TORSO]: 10 }),
      structureByLocation: armor({ [ProtoLocation.TORSO]: 5 }),
    });
    const glider = buildProto({
      ...biped,
      chassisType: ProtoChassis.GLIDER,
    });

    const bipedBV = calculateProtoMechBV(biped);
    const gliderBV = calculateProtoMechBV(glider);

    expect(bipedBV.chassisMultiplier).toBe(1.0);
    expect(gliderBV.chassisMultiplier).toBe(1);
    // Chassis differences are already represented in the defensive factor.
    expect(gliderBV.defensiveFactor).toBe(1.5);
    expect(bipedBV.defensiveFactor).toBe(1.4000000000000001);
    expect(gliderBV.offensiveBV).toBe(bipedBV.offensiveBV);
    expect(gliderBV.final).toBe(gliderBV.baseBV);
  });

  it('Ultraheavy has no generic summary bonus', () => {
    const biped = buildProto({
      tonnage: 12,
      chassisType: ProtoChassis.BIPED,
      walkMP: 3,
      jumpMP: 0,
      armorByLocation: armor({ [ProtoLocation.TORSO]: 20 }),
      structureByLocation: armor({ [ProtoLocation.TORSO]: 10 }),
    });
    const uh = buildProto({
      ...biped,
      chassisType: ProtoChassis.ULTRAHEAVY,
    });

    const bipedBV = calculateProtoMechBV(biped);
    const uhBV = calculateProtoMechBV(uh);

    expect(bipedBV.chassisMultiplier).toBe(1.0);
    expect(uhBV.chassisMultiplier).toBe(1);
    expect(uhBV.final).toBe(bipedBV.final);
  });
});
