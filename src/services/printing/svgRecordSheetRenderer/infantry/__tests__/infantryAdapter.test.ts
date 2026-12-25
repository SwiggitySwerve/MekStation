/**
 * Conventional Infantry family adapter — unit tests.
 *
 * Covers `selectInfantryTemplate` (per-unit block key) and
 * `bindInfantry` (catalogued text IDs, platoon `PipCounts`, and the
 * 30-value damage row).
 */

import type { IInfantryRecordSheetData } from '@/types/printing';

import { INFANTRY_TEMPLATE_IDS } from '../../templateElementIds';
import { bindInfantry, computeInfantryPipCounts } from '../bindings';

/** Build a 28-trooper foot rifle platoon fixture. */
function platoon(
  overrides: Partial<IInfantryRecordSheetData> = {},
): IInfantryRecordSheetData {
  return {
    unitType: 'infantry',
    header: {
      unitName: 'Foot Platoon',
      chassis: 'Foot Platoon',
      model: '(Rifle)',
      tonnage: 3,
      techBase: 'Inner Sphere',
      rulesLevel: 'Standard',
      era: '3025',
      role: 'Infantry',
      battleValue: 90,
      cost: 0,
    },
    platoonSize: 28,
    platoonComposition: { squads: 4, troopersPerSquad: 7 },
    motiveType: 'Foot',
    armorKit: 'None',
    primaryWeapon: {
      name: 'Rifle',
      damage: '1/10',
      infantryDamage: 0.28,
      minimumRange: 0,
      shortRange: 1,
      mediumRange: 2,
      longRange: 3,
    },
    secondaryWeapons: [],
    antiMechTraining: false,
    gunnery: 4,
    antiMech: 5,
    ...overrides,
  };
}

describe('computeInfantryPipCounts', () => {
  it('platoon pip count equals the platoon trooper count', () => {
    expect(computeInfantryPipCounts(platoon()).platoonSize).toBe(28);
  });

  it('floors a negative platoon size at zero', () => {
    expect(
      computeInfantryPipCounts(platoon({ platoonSize: -5 })).platoonSize,
    ).toBe(0);
  });
});

describe('bindInfantry', () => {
  it('binds only catalogued template element IDs', () => {
    const { texts } = bindInfantry(platoon());
    const catalogIds = new Set<string>(Object.values(INFANTRY_TEMPLATE_IDS));
    const damagePrefix = INFANTRY_TEMPLATE_IDS.damagePrefix;
    for (const id of Object.keys(texts)) {
      // damage_N IDs are the numbered family — accept the prefix match.
      const ok = catalogIds.has(id) || id.startsWith(damagePrefix);
      expect(ok).toBe(true);
    }
  });

  it('binds the header type, role, BV, armor kit, and PrintInfantry transport weight', () => {
    const { texts } = bindInfantry(platoon());
    expect(texts[INFANTRY_TEMPLATE_IDS.type]).toBe('Foot Platoon (Rifle)');
    expect(texts[INFANTRY_TEMPLATE_IDS.bv]).toBe('90');
    expect(texts[INFANTRY_TEMPLATE_IDS.armorKit]).toBe('None');
    // PrintInfantry.java:128 at megameklab@62bf19360382: "%.1f tons"
    expect(texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe('3.0 tons');
  });

  it('formats fractional transport weight and prints unavailable for non-finite or non-positive tonnage', () => {
    const fractional = bindInfantry(
      platoon({
        header: { ...platoon().header, tonnage: 6.5 },
      }),
    );
    expect(fractional.texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe(
      '6.5 tons',
    );

    for (const invalid of [Number.NaN, 0, -1]) {
      const bound = bindInfantry(
        platoon({
          header: { ...platoon().header, tonnage: invalid },
        }),
      );
      expect(bound.texts[INFANTRY_TEMPLATE_IDS.transportWt]).toBe(
        'unavailable',
      );
    }
  });

  it('binds damage_1..damage_30 = round(perTrooper * j)', () => {
    const { texts } = bindInfantry(platoon());
    // perTrooper 0.28: damage_1 = round(0.28) = 0; damage_30 = round(8.4) = 8.
    expect(texts[`${INFANTRY_TEMPLATE_IDS.damagePrefix}1`]).toBe('0');
    expect(texts[`${INFANTRY_TEMPLATE_IDS.damagePrefix}30`]).toBe('8');
    // every numbered slot 1..30 is present.
    for (let j = 1; j <= 30; j++) {
      expect(texts[`${INFANTRY_TEMPLATE_IDS.damagePrefix}${j}`]).toBeDefined();
    }
  });

  it('binds the field-gun block only when a field gun is present', () => {
    const without = bindInfantry(platoon());
    expect(without.texts[INFANTRY_TEMPLATE_IDS.fieldGunType]).toBeUndefined();

    const withGun = bindInfantry(
      platoon({
        fieldGun: {
          name: 'Field Gun (AC/2)',
          count: 4,
          damage: 2,
          minimumRange: 4,
          shortRange: 8,
          mediumRange: 16,
          longRange: 24,
        },
      }),
    );
    expect(withGun.texts[INFANTRY_TEMPLATE_IDS.fieldGunType]).toBe(
      'Field Gun (AC/2)',
    );
    expect(withGun.texts[INFANTRY_TEMPLATE_IDS.fieldGunQty]).toBe('4');
  });
});
