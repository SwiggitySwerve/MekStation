import { ProtoMechLocation as L } from '@/types/construction/UnitLocation';

import { getCatalogHeatNeutralWeaponHeat } from '../../vehicle/supportPayload';
import {
  computeProtoWeight,
  computeProtoWeightBreakdown,
  getProtoMountWeight,
} from '../weight';

const base = {
  weightPerUnit: 5,
  engineRating: 0,
  armorType: 42,
  hasMainGun: false,
  armorByLocation: {
    [L.HEAD]: 3,
    [L.TORSO]: 0,
    [L.LEFT_ARM]: 0,
    [L.RIGHT_ARM]: 0,
    [L.LEGS]: 0,
    [L.MAIN_GUN]: 0,
  },
  equipment: [],
};

describe('native ProtoMech weight accounting', () => {
  it('withholds a variable catalog placeholder until its context is supplied', () => {
    expect(getProtoMountWeight('ISMASC')).toBeUndefined();
    expect(getProtoMountWeight('Supercharger')).toBeUndefined();
    expect(getProtoMountWeight('ISTargeting Computer')).toBeUndefined();
    expect(getProtoMountWeight('TAG')).toBe(1);
  });

  it('includes structure, controls and odd-count Standard armor', () => {
    expect(computeProtoWeightBreakdown(base).minimum).toBe(1.15);
    expect(
      computeProtoWeightBreakdown({ ...base, weightPerUnit: 10 }).minimum,
    ).toBe(1.9);
  });

  it.each([99])('retains the existing armor guard for %s', (armorType) => {
    expect(
      computeProtoWeightBreakdown({ ...base, armorType }).minimum,
    ).toBeUndefined();
  });

  it('does not invent an engine mass outside the supported table', () => {
    expect(
      computeProtoWeightBreakdown({ ...base, engineRating: 501 }).minimum,
    ).toBeUndefined();
  });

  it('retains native LRM and per-shot ammunition mass and absent-gun exclusion', () => {
    const equipment = [
      { equipmentId: 'CLLRM10', location: L.TORSO },
      { equipmentId: 'Clan Ammo SRM-2 (10)', location: L.TORSO },
      { equipmentId: 'CLERMediumLaser', location: L.MAIN_GUN },
    ];
    expect(computeProtoWeightBreakdown({ ...base, equipment }).minimum).toBe(
      3.35,
    );
    expect(
      computeProtoWeightBreakdown({ ...base, equipment, hasMainGun: true })
        .minimum,
    ).toBe(5.6);
  });

  it('retains a known lower bound with an unsupported mount', () => {
    const equipment = [
      { equipmentId: 'not-in-catalog', location: L.TORSO },
      { equipmentId: 'ProtoMagneticClamp', location: L.TORSO },
    ];
    expect(computeProtoWeightBreakdown({ ...base, equipment }).minimum).toBe(
      1.4,
    );
  });

  it.each([
    ['CLStreakSRM5', 3.65, 3.65],
    ['CLLRM10', 3.15, 3.15],
    ['CLERMediumLaser', 3.4, 3.4],
    ['CLMediumChemicalLaser', 2.15, 2.15],
    ['ProtoMechJumpJet', 1.2, 1.2],
    ['CLMyomerBooster', 1.275, 1.275],
    ['ProtoQuadMeleeSystem', 2.15, 2.15],
    ['ExtendedJumpJetSystem', 1.25, 1.25],
    ['ProtoMagneticClamp', 1.4, 1.4],
    ['Clan Ammo SRM-2 (10)', 1.35, 1.35],
  ])(
    'uses the same known contributions for %s',
    (equipmentId, minimum, total) => {
      const unit = {
        ...base,
        equipment: [{ equipmentId, location: L.TORSO }],
      };
      expect(computeProtoWeightBreakdown(unit).minimum).toBe(minimum);
      expect(computeProtoWeight(unit)).toEqual({ total, missingEquipment: [] });
    },
  );

  it.each(['not-in-catalog'])(
    'preserves unavailable complete mass for %s',
    (equipmentId) => {
      const unit = { ...base, equipment: [{ equipmentId, location: L.TORSO }] };
      expect(computeProtoWeightBreakdown(unit).minimum).toBe(1.15);
      expect(computeProtoWeight(unit)).toEqual({
        total: null,
        missingEquipment: [equipmentId],
      });
    },
  );

  it.each([
    ['Medium Chemical Laser', 'Energy', ['Requires ammo'], 0],
    ['ER Medium Laser', 'Energy', [], 5],
    ['Plasma Cannon', 'Energy', ['Requires ammo'], 5],
    ['Missile launcher', 'Missile', [], 0],
  ])(
    'preserves the extracted catalog heat adapter for %s',
    (name, category, special, heat) => {
      expect(
        getCatalogHeatNeutralWeaponHeat({
          id: 'heat-adapter-probe',
          name,
          category,
          special,
          heat: 5,
          battleValue: 0,
          techBase: 'Clan',
        }),
      ).toBe(heat);
    },
  );
});
