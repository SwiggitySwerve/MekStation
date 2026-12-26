/**
 * Conventional Infantry carrying/transport weight adapter tests. The editor
 * store, record sheet and end-to-end parity cases are in
 * `buildInfantryUnitObject.carryingWeight.test.ts`.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `ConvInfantry.java:2153-2155` (`getWeight() -> TestInfantry.getWeight(this)`)
 *   - `TestInfantry.java:550-553,565-674` (motive multipliers, beast mounts,
 *     specializations, Anti-Mek gear, field weapons + ammo, `Ceil.HALF_TON`,
 *     no armor-kit mass)
 *   - `BLKInfantryFile.java:78-111,229-260`
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `PrintInfantry.java:128` (`String.format("%.1f tons", infantry.getWeight())`)
 */

import type { InfantryCarryingWeightUnitInput } from '@/utils/construction/infantry/carryingWeightTypes';

import { TechBase } from '@/types/enums/TechBase';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  calculateInfantryTransportWeight,
  computeInfantryStateBV,
  computeInfantryStateCarryingWeight,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { loadCatalogInfantry } from '@/utils/construction/infantry/__tests__/carryingWeight.test-helpers';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
  computeInfantryCarryingWeightFromUnit,
} from '@/utils/construction/infantry/carryingWeight';
import {
  buildFieldGun,
  FIELD_GUN_CATALOG,
} from '@/utils/construction/infantry/fieldGuns';

function requiredFieldGun(id: string) {
  const entry = FIELD_GUN_CATALOG.find((g) => g.id === id);
  if (!entry) throw new Error(`Missing field gun catalog entry: ${id}`);
  return buildFieldGun(entry);
}

describe('computeInfantryCarryingWeightFromState — pinned TestInfantry parity', () => {
  it('computes all non-beast motives via TestInfantry.getWeight multipliers and Ceil.HALF_TON', () => {
    const cases: ReadonlyArray<{
      label: string;
      patch: Partial<InfantryState>;
      expectedExact: number;
      expectedDesign: number;
    }> = [
      {
        label: 'Foot (28 × 0.085 = 2.38 -> 2.5 t)',
        patch: {
          infantryMotive: InfantryMotive.FOOT,
          motionType: SquadMotionType.FOOT,
          platoonComposition: { squads: 4, troopersPerSquad: 7 },
          squadSize: 7,
          numberOfSquads: 4,
        },
        expectedExact: 2.38,
        expectedDesign: 2.5,
      },
      {
        label: 'Jump (21 × 0.165 = 3.465 -> 3.5 t)',
        patch: {
          infantryMotive: InfantryMotive.JUMP,
          motionType: SquadMotionType.JUMP,
          platoonComposition: { squads: 3, troopersPerSquad: 7 },
          squadSize: 7,
          numberOfSquads: 3,
        },
        expectedExact: 3.465,
        expectedDesign: 3.5,
      },
      {
        label: 'Motorized (28 × 0.195 = 5.46 -> 5.5 t)',
        patch: {
          infantryMotive: InfantryMotive.MOTORIZED,
          motionType: SquadMotionType.MOTORIZED,
          platoonComposition: { squads: 4, troopersPerSquad: 7 },
          squadSize: 7,
          numberOfSquads: 4,
        },
        expectedExact: 5.46,
        expectedDesign: 5.5,
      },
      {
        label: 'Mechanized Wheeled (20 × 1.0 = 20 -> 20 t)',
        patch: {
          infantryMotive: InfantryMotive.MECHANIZED_WHEELED,
          motionType: SquadMotionType.WHEELED,
          platoonComposition: { squads: 4, troopersPerSquad: 5 },
          squadSize: 5,
          numberOfSquads: 4,
        },
        expectedExact: 20,
        expectedDesign: 20,
      },
      {
        label: 'Mechanized Tracked (18 × 1.0 = 18 -> 18 t)',
        patch: {
          infantryMotive: InfantryMotive.MECHANIZED_TRACKED,
          motionType: SquadMotionType.TRACKED,
          platoonComposition: { squads: 3, troopersPerSquad: 6 },
          squadSize: 6,
          numberOfSquads: 3,
        },
        expectedExact: 18,
        expectedDesign: 18,
      },
      {
        label: 'Mechanized Hover (15 × 1.0 = 15 -> 15 t)',
        patch: {
          infantryMotive: InfantryMotive.MECHANIZED_HOVER,
          motionType: SquadMotionType.HOVER,
          platoonComposition: { squads: 3, troopersPerSquad: 5 },
          squadSize: 5,
          numberOfSquads: 3,
        },
        expectedExact: 15,
        expectedDesign: 15,
      },
      {
        label: 'Mechanized VTOL (16 × 1.9 = 30.4 -> 30.5 t)',
        patch: {
          infantryMotive: InfantryMotive.MECHANIZED_VTOL,
          motionType: SquadMotionType.VTOL,
          platoonComposition: { squads: 4, troopersPerSquad: 4 },
          squadSize: 4,
          numberOfSquads: 4,
        },
        expectedExact: 30.4,
        expectedDesign: 30.5,
      },
      {
        label: 'Foot SCUBA / UMU (12 × 0.135 = 1.62 -> 2.0 t)',
        patch: {
          infantryMotive: InfantryMotive.FOOT,
          motionType: SquadMotionType.UMU,
          umuMP: 1,
          platoonComposition: { squads: 2, troopersPerSquad: 6 },
          squadSize: 6,
          numberOfSquads: 2,
        },
        expectedExact: 1.62,
        expectedDesign: 2,
      },
      {
        label: 'Motorized SCUBA / UMU > 1 (12 × 0.295 = 3.54 -> 4.0 t)',
        patch: {
          infantryMotive: InfantryMotive.FOOT,
          motionType: SquadMotionType.UMU,
          umuMP: 2,
          platoonComposition: { squads: 2, troopersPerSquad: 6 },
          squadSize: 6,
          numberOfSquads: 2,
        },
        expectedExact: 3.54,
        expectedDesign: 4,
      },
    ];

    for (const c of cases) {
      const state: InfantryState = {
        ...createDefaultInfantryState(),
        ...c.patch,
      };
      const result = computeInfantryCarryingWeightFromState(state);
      expect({ label: c.label, available: result.available }).toEqual({
        label: c.label,
        available: true,
      });
      if (!result.available) continue;
      expect(result.weightExact).toBeCloseTo(c.expectedExact, 6);
      expect(result.weightDesign).toBe(c.expectedDesign);
      expect(calculateInfantryTransportWeight(state)).toBe(c.expectedDesign);
    }
  });

  it('adds zero weight for armor kits while preserving armor-kit BV effect', () => {
    const bare = createDefaultInfantryState({
      platoonComposition: { squads: 4, troopersPerSquad: 7 },
    });
    const flak: InfantryState = { ...bare, armorKit: InfantryArmorKit.FLAK };
    const clan: InfantryState = { ...bare, armorKit: InfantryArmorKit.CLAN };
    const env: InfantryState = {
      ...bare,
      armorKit: InfantryArmorKit.ENVIRONMENTAL,
    };

    // TestInfantry.java:580-666 — 28 × 0.085 = 2.38 -> 2.5 t regardless of kit.
    expect(calculateInfantryTransportWeight(bare)).toBe(2.5);
    expect(calculateInfantryTransportWeight(flak)).toBe(2.5);
    expect(calculateInfantryTransportWeight(clan)).toBe(2.5);
    expect(calculateInfantryTransportWeight(env)).toBe(2.5);

    // BV still reflects kit protection: the Clan kit's divisor is 2, Flak's is 1
    // (MiscType.java, 48fcb2f64), so Flak adds nothing.
    expect(computeInfantryStateBV(flak).final).toBe(
      computeInfantryStateBV(bare).final,
    );
    expect(computeInfantryStateBV(clan).final).toBeGreaterThan(
      computeInfantryStateBV(bare).final,
    );
  });

  it('reports the native ceiling without billing another half ton for a binary64 tail', () => {
    // TestInfantry.java:550-553,601-658 (MegaMek 48fcb2f64).
    const state = {
      ...createDefaultInfantryState({
        platoonComposition: { squads: 2, troopersPerSquad: 5 },
      }),
      specialization: InfantrySpecialization.PARATROOPER,
      hasAntiMechTraining: true,
    };
    const result = computeInfantryStateCarryingWeight(state);
    expect(result).toMatchObject({
      available: true,
      weightExact: 1.5000000000000002,
      weightRounded: 1.5,
      weightDesign: 2,
      carryingTons: 1.5,
    });
    expect(calculateInfantryTransportWeight(state)).toBe(1.5);
    expect(
      calculateInfantryTransportWeight({
        ...state,
        platoonComposition: { squads: 1, troopersPerSquad: 11 },
      }),
    ).toBe(2);
  });

  it('includes specializations (Engineers, Paratroops, Paramedics), Anti-Mek gear, and field guns', () => {
    const base = createDefaultInfantryState({
      platoonComposition: { squads: 4, troopersPerSquad: 7 },
    });
    // Engineers (+0.1): 28 × 0.185 = 5.18 -> 5.5 t
    expect(
      calculateInfantryTransportWeight({
        ...base,
        specialization: InfantrySpecialization.ENGINEER,
      }),
    ).toBe(5.5);

    // Paratrooper (+0.05): 28 × 0.135 = 3.78 -> 4.0 t
    expect(
      calculateInfantryTransportWeight({
        ...base,
        specialization: InfantrySpecialization.PARATROOPER,
      }),
    ).toBe(4);

    // Anti-Mek training (+0.015): 28 × 0.10 = 2.8 -> 3.0 t
    expect(
      calculateInfantryTransportWeight({
        ...base,
        hasAntiMechTraining: true,
      }),
    ).toBe(3);

    // Motorized + AC/5 field gun and its bin, which TestInfantry.java:657-658
    // adds (28 × 0.195 + 8 + 1 = 14.46 -> 14.5 t)
    const motorizedWithAc5: InfantryState = {
      ...base,
      infantryMotive: InfantryMotive.MOTORIZED,
      motionType: SquadMotionType.MOTORIZED,
      fieldGuns: [requiredFieldGun('ac5')],
    };
    const fgRes = computeInfantryCarryingWeightFromState(motorizedWithAc5);
    expect(fgRes.available).toBe(true);
    if (fgRes.available) {
      expect(fgRes.weightExact).toBeCloseTo(28 * 0.195 + 8 + 1, 6);
      expect(fgRes.weightDesign).toBe(14.5);
    }

    // All 13 approved editor field guns resolve cleanly without fallback.
    for (const entry of FIELD_GUN_CATALOG) {
      const res = computeInfantryCarryingWeightFromState({
        ...base,
        fieldGuns: [buildFieldGun(entry)],
      });
      expect(res.available).toBe(true);
      if (res.available) {
        expect(res.weightExact).toBeCloseTo(
          28 * 0.085 + entry.tonnage + (entry.ammoName ? 1 : 0),
          6,
        );
      }
    }
  });

  it('handles incomplete or invalid editor state honestly without fabricating fallback mass', () => {
    const base = createDefaultInfantryState();

    const nanSquad = computeInfantryCarryingWeightFromState({
      ...base,
      platoonComposition: { squads: 4, troopersPerSquad: Number.NaN },
      squadSize: Number.NaN,
    });
    expect(nanSquad.available).toBe(false);
    expect(
      Number.isNaN(
        calculateInfantryTransportWeight({
          ...base,
          platoonComposition: { squads: 4, troopersPerSquad: Number.NaN },
          squadSize: Number.NaN,
        }),
      ),
    ).toBe(true);

    const zeroSquads = computeInfantryCarryingWeightFromState({
      ...base,
      platoonComposition: { squads: 0, troopersPerSquad: 7 },
      numberOfSquads: 0,
    });
    expect(zeroSquads.available).toBe(false);

    const missingBeast = computeInfantryCarryingWeightFromState({
      ...base,
      motionType: SquadMotionType.BEAST,
      beastMount: undefined,
    });
    expect(missingBeast.available).toBe(false);

    const invalidBeast = computeInfantryCarryingWeightFromState({
      ...base,
      motionType: SquadMotionType.BEAST,
      beastMount: 'Beast:Unicorn',
    });
    expect(invalidBeast.available).toBe(false);

    const unresolvedGun = computeInfantryCarryingWeightFromState({
      ...base,
      fieldGuns: [
        {
          weaponId: 'bogus-cannon',
          equipmentId: 'bogus-cannon',
          name: 'BogusFieldCannon',
          crewCount: 2,
          crew: 2,
          ammoRounds: 0,
        },
      ],
    });
    expect(unresolvedGun.available).toBe(false);
    if (!unresolvedGun.available) {
      expect(unresolvedGun.unresolved).toContain('BogusFieldCannon');
    }
  });
});

describe('computeInfantryCarryingWeightFromContract — reusable contract adapter', () => {
  it('computes carrying weight for canonical contracts and fails closed on missing/ambiguous data', () => {
    const hipposaur = loadCatalogInfantry(
      'beast-infantry-hipposaur-auto-rifle-auto-cannon',
    );
    const hippoRes = computeInfantryCarryingWeightFromContract(hipposaur);
    expect(hippoRes.available).toBe(true);
    if (hippoRes.available) {
      expect(hippoRes.weightExact).toBeCloseTo(143.6, 6);
      expect(hippoRes.weightDesign).toBe(144);
    }

    // Synthetic Microlite contract (1.4 t/trooper, TestInfantry.java:611)
    const microlite = computeInfantryCarryingWeightFromContract({
      unitType: 'Infantry',
      techBase: 'INNER_SPHERE',
      motionType: 'VTOL',
      motiveType: 'Microlite',
      platoon: { squadSize: 5, squadCount: 2 },
    });
    expect(microlite.available).toBe(true);
    if (microlite.available) {
      expect(microlite.weightExact).toBeCloseTo(14, 6);
      expect(microlite.weightDesign).toBe(14);
    }

    // Missing platoon -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'Infantry',
        motiveType: 'Leg',
      }).available,
    ).toBe(false);

    // Missing motion/motive -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'Infantry',
        platoon: { squadSize: 7, squadCount: 4 },
      }).available,
    ).toBe(false);

    // Beast without beastMount -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'Infantry',
        motionType: 'BEAST',
        platoon: { squadSize: 7, squadCount: 1 },
      }).available,
    ).toBe(false);

    // Ambiguous bare MECHANIZED -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'Infantry',
        motionType: 'MECHANIZED',
        platoon: { squadSize: 7, squadCount: 3 },
      }).available,
    ).toBe(false);

    // An embedded editor payload cannot override the contract family.
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'BattleMech',
        smallUnitEditor: createDefaultInfantryState({}),
      }).available,
    ).toBe(false);

    // Non-Infantry contract -> unavailable
    expect(
      computeInfantryCarryingWeightFromContract({
        unitType: 'BattleMech',
        motiveType: 'Leg',
        platoon: { squadSize: 7, squadCount: 4 },
      }).available,
    ).toBe(false);
  });
});

describe('computeInfantryCarryingWeightFromUnit — handler adapter', () => {
  it('computes carrying weight on non-native IInfantry and rejects ambiguous/incomplete units', () => {
    const unit: InfantryCarryingWeightUnitInput = {
      unitType: UnitType.INFANTRY,
      techBase: TechBase.INNER_SPHERE,
      squadSize: 7,
      numberOfSquads: 4,
      motionType: SquadMotionType.MOTORIZED,
      movement: { groundMP: 3, jumpMP: 0, umuMP: 0 },
      specialization: InfantrySpecialization.NONE,
      fieldGuns: [],
      hasAntiMechTraining: false,
    };

    const res = computeInfantryCarryingWeightFromUnit(unit);
    expect(res.available).toBe(true);
    if (res.available) {
      expect(res.weightExact).toBeCloseTo(28 * 0.195, 6);
      expect(res.weightDesign).toBe(5.5);
    }

    // Ambiguous bare MECHANIZED without concrete hull mode fails closed.
    const ambiguous = computeInfantryCarryingWeightFromUnit({
      ...unit,
      motionType: SquadMotionType.MECHANIZED,
    });
    expect(ambiguous.available).toBe(false);
  });
});
