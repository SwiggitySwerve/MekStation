/**
 * Infantry Construction Tests
 *
 * Covers the spec scenarios of the infantry-unit-system delta spec.
 */

import { isInfantryArmorKitAvailable } from '@/components/customizer/infantry/InfantryBuildTab.logic';
import { createInfantryStore } from '@/stores/useInfantryStore';
import {
  InfantryMotive,
  IPlatoonComposition,
  INFANTRY_MOTIVE_PROFILES,
  PLATOON_DEFAULTS,
  MOTIVE_MP,
  ANTI_MECH_ELIGIBLE_MOTIVES,
  SNEAK_ELIGIBLE_MOTIVES,
  PLATOON_MIN_TROOPERS,
  PLATOON_MAX_TROOPERS,
  VTOL_MAX_TROOPERS,
} from '@/types/unit/InfantryInterfaces';
import { IInfantryFieldGun } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import {
  createDefaultInfantryState,
  calculateInfantryTransportWeight,
} from '@/unit-editor/infantryState';
import {
  FIELD_GUN_CATALOG,
  buildFieldGun,
  deriveFieldGunCrewCount,
  findFieldGunById,
} from '@/utils/construction/infantry/fieldGuns';
import {
  totalTroopers,
  secondaryWeaponCount,
  HEAVY_WEAPON_MOTIVES,
} from '@/utils/construction/infantry/platoonComposition';
import {
  validatePlatoonSize,
  validatePlatoonDefaultWarning,
  validateMotiveCompatibility,
  validatePrimaryWeapon,
  validateFieldGuns,
  validateAntiMechTraining,
} from '@/utils/construction/infantry/validation';
import { getInfantryWeaponTable } from '@/utils/construction/infantry/weaponTable';

// =============================================================================
// Scenario helpers
// =============================================================================

/**
 * Build a minimal field gun entry for testing without importing the full catalog.
 */
function makeFieldGun(
  equipmentId: string,
  name: string,
  crew: number,
): IInfantryFieldGun {
  return {
    weaponId: equipmentId,
    crewCount: crew,
    equipmentId,
    name,
    crew,
    ammoRounds: 10,
  };
}

function requiredFieldGunEntry(id: string) {
  const entry = findFieldGunById(id);
  if (!entry) {
    throw new Error(`Missing field gun catalog entry: ${id}`);
  }
  return entry;
}

// =============================================================================
// Spec Scenario 1: Foot default composition — 7 × 4 = 28
// =============================================================================

describe('Platoon Composition Defaults', () => {
  it('Foot default: 7 squads × 4 troopers = 28 total', () => {
    const comp: IPlatoonComposition = PLATOON_DEFAULTS[InfantryMotive.FOOT];
    expect(comp.squads).toBe(7);
    expect(comp.troopersPerSquad).toBe(4);
    expect(totalTroopers(comp)).toBe(28);
  });

  // Spec Scenario 2: Jump default — 5 × 5 = 25
  it('Jump default: 5 squads × 5 troopers = 25 total', () => {
    const comp: IPlatoonComposition = PLATOON_DEFAULTS[InfantryMotive.JUMP];
    expect(totalTroopers(comp)).toBe(25);
  });

  // Spec Scenario 3: Mechanized default — 4 × 5 = 20
  it('Mechanized-Tracked default: 4 squads × 5 troopers = 20 total', () => {
    const comp: IPlatoonComposition =
      PLATOON_DEFAULTS[InfantryMotive.MECHANIZED_TRACKED];
    expect(totalTroopers(comp)).toBe(20);
  });

  it('Motorized default: 7 squads x 4 troopers = 28 total', () => {
    const comp: IPlatoonComposition =
      PLATOON_DEFAULTS[InfantryMotive.MOTORIZED];
    expect(comp.squads).toBe(7);
    expect(comp.troopersPerSquad).toBe(4);
    expect(totalTroopers(comp)).toBe(28);
  });
});

// =============================================================================
// Spec Scenario 4: VTOL troop cap — VAL-INF-MOTIVE
// =============================================================================

describe('VAL-INF-MOTIVE: VTOL troop cap', () => {
  it('emits error when VTOL platoon exceeds 10 troopers', () => {
    // 11 troopers — over the VTOL cap
    const errors = validateMotiveCompatibility(
      InfantryMotive.MECHANIZED_VTOL,
      11,
    );
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/VTOL motive supports up to 10 troopers/);
  });

  it('passes when VTOL platoon has exactly 10 troopers', () => {
    const errors = validateMotiveCompatibility(
      InfantryMotive.MECHANIZED_VTOL,
      VTOL_MAX_TROOPERS,
    );
    expect(errors).toHaveLength(0);
  });

  it('non-VTOL motives are not affected by the VTOL cap', () => {
    const errors = validateMotiveCompatibility(InfantryMotive.FOOT, 30);
    expect(errors).toHaveLength(0);
  });
});

describe('Armor kit availability by motive', () => {
  it('allows Flak for Foot and Motorized platoons', () => {
    for (const motive of [InfantryMotive.FOOT, InfantryMotive.MOTORIZED]) {
      expect(isInfantryArmorKitAvailable(motive, InfantryArmorKit.FLAK)).toBe(
        true,
      );
    }
  });

  it('refuses every sneak suit outside Foot motive', () => {
    const sneakKits = Object.values(InfantryArmorKit).filter((kit) =>
      kit.startsWith('Sneak'),
    );
    expect(sneakKits).toHaveLength(6);
    for (const kit of sneakKits) {
      expect(isInfantryArmorKitAvailable(InfantryMotive.FOOT, kit)).toBe(true);
      for (const motive of [
        InfantryMotive.JUMP,
        InfantryMotive.MOTORIZED,
        InfantryMotive.MECHANIZED_TRACKED,
      ]) {
        expect(isInfantryArmorKitAvailable(motive, kit)).toBe(false);
      }
    }
  });

  it('SNEAK_ELIGIBLE_MOTIVES contains only Foot', () => {
    expect(SNEAK_ELIGIBLE_MOTIVES.size).toBe(1);
    expect(SNEAK_ELIGIBLE_MOTIVES.has(InfantryMotive.FOOT)).toBe(true);
  });

  it('allows the Environmental kit for any motive', () => {
    for (const motive of Object.values(InfantryMotive)) {
      expect(
        isInfantryArmorKitAvailable(motive, InfantryArmorKit.ENVIRONMENTAL),
      ).toBe(true);
    }
  });
});

// =============================================================================
// Spec Scenario 8: 28 Laser Rifle troopers / 7 SRM secondary at ratio 1-per-4
// =============================================================================

describe('Primary and Secondary Weapon Selection', () => {
  it('28-trooper platoon with SRM Launcher secondary at ratio 1-per-4 = 7 secondaries', () => {
    const count = secondaryWeaponCount(28, 4);
    expect(count).toBe(7);
  });
});

describe('Infantry weapon table', () => {
  it('loads the expected foundation weapon entries', () => {
    const ids = new Set(getInfantryWeaponTable().map((weapon) => weapon.id));
    expect(ids.has('inf-laser-rifle')).toBe(true);
    expect(ids.has('inf-auto-rifle')).toBe(true);
    expect(ids.has('inf-srm2')).toBe(true);
    expect(ids.has('inf-lrm5')).toBe(true);
    expect(ids.has('inf-mg')).toBe(true);
    expect(ids.has('inf-flamer')).toBe(true);
  });

  it('each weapon entry exposes range, divisor, ammo, heat, and special tags', () => {
    for (const weapon of getInfantryWeaponTable()) {
      expect(weapon.rangeShort).toBeGreaterThanOrEqual(0);
      expect(weapon.rangeMedium).toBeGreaterThanOrEqual(0);
      expect(weapon.rangeLong).toBeGreaterThanOrEqual(0);
      expect(weapon.damageDivisor).toBeGreaterThan(0);
      expect(typeof weapon.ammoType).toBe('string');
      expect(weapon.heat).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(weapon.special)).toBe(true);
    }
  });
});

// =============================================================================
// Spec Scenario 9: Heavy primary weapon on Foot — VAL-INF-WEAPON
// =============================================================================

describe('VAL-INF-WEAPON: Heavy primary on Foot', () => {
  it('emits error when Foot platoon is given a heavy primary weapon', () => {
    const errors = validatePrimaryWeapon(InfantryMotive.FOOT, true);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(
      /heavy primary weapon requires Mechanized or Motorized motive/,
    );
  });

  it('HEAVY_WEAPON_MOTIVES does not include Foot or Jump', () => {
    expect(HEAVY_WEAPON_MOTIVES.has(InfantryMotive.FOOT)).toBe(false);
    expect(HEAVY_WEAPON_MOTIVES.has(InfantryMotive.JUMP)).toBe(false);
  });

  it('Mechanized-Tracked may use heavy primary', () => {
    const errors = validatePrimaryWeapon(
      InfantryMotive.MECHANIZED_TRACKED,
      true,
    );
    expect(errors).toHaveLength(0);
  });

  it('Motorized may use heavy primary', () => {
    const errors = validatePrimaryWeapon(InfantryMotive.MOTORIZED, true);
    expect(errors).toHaveLength(0);
  });
});

// =============================================================================
// Spec Scenario 10: field gun crew
// =============================================================================

describe('VAL-INF-FIELD-GUN: Field gun crew accounting', () => {
  // Spec Scenario 10b: AC/20 over-crew — VAL-INF-FIELD-GUN
  it('5-trooper platoon with AC/20 (crew 5): VAL-INF-FIELD-GUN fires', () => {
    const ac20 = makeFieldGun('ac20', 'Autocannon/20', 5);
    const errors = validateFieldGuns(InfantryMotive.FOOT, 5, [ac20]);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/field gun crew/);
  });

  it('field gun crew strictly less than platoon size passes', () => {
    const ac5 = makeFieldGun('ac5', 'Autocannon/5', 3);
    const errors = validateFieldGuns(InfantryMotive.FOOT, 20, [ac5]);
    expect(errors).toHaveLength(0);
  });

  it('approved field-gun catalog includes AC/2, AC/5, LRM launchers, MG, and Flamer', () => {
    const ids = new Set(FIELD_GUN_CATALOG.map((gun) => gun.id));
    expect(ids.has('ac2')).toBe(true);
    expect(ids.has('ac5')).toBe(true);
    expect(ids.has('lrm5')).toBe(true);
    expect(ids.has('lrm20')).toBe(true);
    expect(ids.has('mg')).toBe(true);
    expect(ids.has('flamer')).toBe(true);
  });

  it('derives crew size and default ammo from the selected field-gun type', () => {
    const ac5 = buildFieldGun(requiredFieldGunEntry('ac5'));
    const lrm5 = buildFieldGun(requiredFieldGunEntry('lrm5'));
    const ac20 = buildFieldGun(requiredFieldGunEntry('ac20'));

    expect(ac5.crewCount).toBe(3);
    expect(ac5.ammoRounds).toBe(20);
    expect(lrm5.crewCount).toBe(2);
    expect(deriveFieldGunCrewCount('ac20')).toBe(5);
    expect(ac20.crewCount).toBe(5);
  });

  it('stores ammo rounds separately from crew count', () => {
    const ac5 = buildFieldGun(requiredFieldGunEntry('ac5'), 12);
    expect(ac5.weaponId).toBe('ac5');
    expect(ac5.crewCount).toBe(3);
    expect(ac5.ammoRounds).toBe(12);
  });

  it('tracks the deployed field-gun tonnage in the catalog', () => {
    expect(findFieldGunById('ac5')?.tonnage).toBe(8);
  });

  it('rejects field guns outside the approved list', () => {
    const customGun = makeFieldGun('gauss-rifle', 'Gauss Rifle', 4);
    const errors = validateFieldGuns(InfantryMotive.FOOT, 20, [customGun]);
    expect(errors.some((error) => error.includes('approved list'))).toBe(true);
  });
});

// =============================================================================
// Spec Scenario 11: Anti-mech — Motorized excluded
// =============================================================================

describe('VAL-INF-ANTI-MECH: Anti-mech training eligibility', () => {
  it('Motorized platoon with antiMechTraining=true emits VAL-INF-ANTI-MECH', () => {
    const errors = validateAntiMechTraining(InfantryMotive.MOTORIZED, true);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(
      /anti-mech training requires Foot, Jump, or Mechanized motive/,
    );
  });

  it('Foot platoon with antiMechTraining=true passes', () => {
    const errors = validateAntiMechTraining(InfantryMotive.FOOT, true);
    expect(errors).toHaveLength(0);
  });

  it('Jump platoon with antiMechTraining=true passes', () => {
    const errors = validateAntiMechTraining(InfantryMotive.JUMP, true);
    expect(errors).toHaveLength(0);
  });

  it('Mechanized motives are eligible for anti-mech training', () => {
    const mechanizedMotives = [
      InfantryMotive.MECHANIZED_TRACKED,
      InfantryMotive.MECHANIZED_WHEELED,
      InfantryMotive.MECHANIZED_HOVER,
      InfantryMotive.MECHANIZED_VTOL,
    ];
    for (const motive of mechanizedMotives) {
      expect(ANTI_MECH_ELIGIBLE_MOTIVES.has(motive)).toBe(true);
      const errors = validateAntiMechTraining(motive, true);
      expect(errors).toHaveLength(0);
    }
  });

  it('Motorized is absent from ANTI_MECH_ELIGIBLE_MOTIVES', () => {
    expect(ANTI_MECH_ELIGIBLE_MOTIVES.has(InfantryMotive.MOTORIZED)).toBe(
      false,
    );
  });
});

// =============================================================================
// VAL-INF-PLATOON: Out-of-range platoon size
// =============================================================================

describe('VAL-INF-PLATOON: Platoon size bounds', () => {
  it('platoon size 35 emits "platoon size 35 exceeds maximum 30"', () => {
    const errors = validatePlatoonSize(35);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/platoon size 35 exceeds maximum 30/);
  });

  it('platoon size 4 emits below-minimum error', () => {
    const errors = validatePlatoonSize(4);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/below minimum/);
  });

  it('platoon size within 5–30 passes', () => {
    expect(validatePlatoonSize(5)).toHaveLength(0);
    expect(validatePlatoonSize(30)).toHaveLength(0);
    expect(validatePlatoonSize(15)).toHaveLength(0);
  });

  it('custom 1-30 platoon sizes are supported with a default-size warning', () => {
    expect(validatePlatoonSize(12)).toHaveLength(0);
    const warnings = validatePlatoonDefaultWarning(InfantryMotive.FOOT, 12);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('differs from Foot default 28');
  });
});

// =============================================================================
// Motive MP derivation (Foot, Jump, Hover)
// =============================================================================

describe('Motive MP derivation', () => {
  it('Foot: ground MP 1, jump MP 0', () => {
    expect(MOTIVE_MP[InfantryMotive.FOOT].groundMP).toBe(1);
    expect(MOTIVE_MP[InfantryMotive.FOOT].jumpMP).toBe(0);
  });

  it('Jump: ground MP 1, jump MP 3', () => {
    expect(MOTIVE_MP[InfantryMotive.JUMP].groundMP).toBe(1);
    expect(MOTIVE_MP[InfantryMotive.JUMP].jumpMP).toBe(3);
  });

  it('Mechanized Hover: ground MP 5', () => {
    expect(MOTIVE_MP[InfantryMotive.MECHANIZED_HOVER].groundMP).toBe(5);
  });

  it('Motorized: ground MP 3', () => {
    expect(MOTIVE_MP[InfantryMotive.MOTORIZED]).toEqual({
      groundMP: 3,
      jumpMP: 0,
    });
  });

  it('Mechanized Tracked: ground MP 3 and adds mechanized armor', () => {
    const profile = INFANTRY_MOTIVE_PROFILES[InfantryMotive.MECHANIZED_TRACKED];
    expect(profile.movement.groundMP).toBe(3);
    expect(profile.hasMechanizedArmor).toBe(true);
  });

  it('Mechanized Wheeled: ground MP 4', () => {
    expect(MOTIVE_MP[InfantryMotive.MECHANIZED_WHEELED].groundMP).toBe(4);
  });

  it('Mechanized VTOL: ground MP 1, VTOL MP 5, vertical', () => {
    const profile = INFANTRY_MOTIVE_PROFILES[InfantryMotive.MECHANIZED_VTOL];
    expect(profile.movement).toEqual({ groundMP: 1, jumpMP: 5 });
    expect(profile.movementMode).toBe('vertical');
  });
});

describe('buildFieldGun', () => {
  it('builds the AC/5 field gun with its crew and ammo', () => {
    const fieldGun = buildFieldGun(requiredFieldGunEntry('ac5'));
    expect(fieldGun.weaponId).toBe('ac5');
    expect(fieldGun.crewCount).toBe(3);
    expect(fieldGun.ammoRounds).toBe(20);
  });
});

describe('Infantry store construction state', () => {
  const storeId = '00000000-0000-4000-8000-000000000101';

  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults legacy squad fields from construction composition', () => {
    const state = createDefaultInfantryState({ id: storeId });
    expect(state.platoonComposition).toEqual({
      squads: 7,
      troopersPerSquad: 4,
    });
    expect(state.numberOfSquads).toBe(7);
    expect(state.squadSize).toBe(4);
  });

  it('persists motive, composition, field-gun aliases, and ammo rounds', () => {
    const store = createInfantryStore(
      createDefaultInfantryState({ id: storeId }),
    );
    const ac5 = buildFieldGun(requiredFieldGunEntry('ac5'));

    store.getState().setInfantryMotive(InfantryMotive.MOTORIZED);
    store.getState().setPlatoonComposition({
      squads: 3,
      troopersPerSquad: 4,
    });
    store.getState().addFieldGun(ac5);
    store.getState().setFieldGunAmmo(0, 12);

    const raw = localStorage.getItem(`megamek-infantry-${storeId}`);
    expect(raw).not.toBeNull();
    const persisted = JSON.parse(raw ?? '{}') as {
      state?: {
        infantryMotive?: InfantryMotive;
        platoonComposition?: IPlatoonComposition;
        fieldGuns?: IInfantryFieldGun[];
      };
    };

    expect(persisted.state?.infantryMotive).toBe(InfantryMotive.MOTORIZED);
    expect(persisted.state?.platoonComposition).toEqual({
      squads: 3,
      troopersPerSquad: 4,
    });
    expect(persisted.state?.fieldGuns?.[0]?.weaponId).toBe('ac5');
    expect(persisted.state?.fieldGuns?.[0]?.crewCount).toBe(3);
    expect(persisted.state?.fieldGuns?.[0]?.ammoRounds).toBe(12);
  });

  it('carrying weight follows TestInfantry.getWeight (includes field guns and their ammunition, adds zero armor kit mass)', () => {
    const state = createDefaultInfantryState({
      id: storeId,
      platoonComposition: { squads: 7, troopersPerSquad: 4 },
    });
    const armoredState = {
      ...state,
      armorKit: InfantryArmorKit.FLAK,
      fieldGuns: [buildFieldGun(requiredFieldGunEntry('ac5'))],
    };

    // TestInfantry.java:550-553,628,654-655: ceil(28 * 0.085 + 8 + 1, HALF_TON) = ceil(11.38, 0.5) = 11.5
    expect(calculateInfantryTransportWeight(armoredState)).toBe(11.5);
  });
});
