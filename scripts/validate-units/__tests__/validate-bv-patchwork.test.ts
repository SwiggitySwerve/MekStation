import type { UnitData } from '../../../packages/engine/src/utils/construction/validate-bv-types';

import { calculateUnitBV } from '../../../packages/engine/src/utils/construction/mechBV/calculator';

const unit: UnitData = {
  id: 'patchwork',
  chassis: 'Test',
  model: 'Patchwork',
  unitType: 'BattleMech',
  configuration: 'Biped',
  techBase: 'INNER_SPHERE',
  tonnage: 50,
  engine: { type: 'FUSION', rating: 200 },
  gyro: { type: 'STANDARD' },
  cockpit: 'STANDARD',
  structure: { type: 'STANDARD' },
  armor: {
    type: 'PATCHWORK',
    allocation: { HEAD: 9, CENTER_TORSO: { front: 30, rear: 5 }, LEFT_LEG: 10 },
    typeByLocation: {
      HEAD: 0,
      CENTER_TORSO: 4,
      LEFT_LEG: 2,
    },
  },
  heatSinks: { type: 'SINGLE', count: 10 },
  movement: { walk: 4, jump: 0 },
  equipment: [],
};

// BVCalculator.java:359-420 (48fcb2f64): sum each location using its own type/BAR.
it('uses the torso type for front and rear armor without a global critical override', () => {
  const input = { ...unit, criticalSlots: { LEFT_LEG: ['IS Reactive'] } };
  expect(calculateUnitBV(input).breakdown?.armorBV).toBe(235);
});

it('uses local commercial BAR without lowering the other locations', () => {
  expect(
    calculateUnitBV({
      ...unit,
      armor: {
        type: 'PATCHWORK',
        allocation: { HEAD: 9, LEFT_LEG: 10 },
        typeByLocation: { HEAD: 0, LEFT_LEG: 10 },
      },
    }).breakdown?.armorBV,
  ).toBe(35);
});

it('keeps torso-cockpit armor at the center torso type', () => {
  expect(
    calculateUnitBV({ ...unit, cockpit: 'TORSO_MOUNTED' }).breakdown?.armorBV,
  ).toBe(410);
});

it('applies local armor type to modular armor', () => {
  expect(
    calculateUnitBV({ ...unit, criticalSlots: { LEFT_LEG: ['Modular Armor'] } })
      .breakdown?.armorBV,
  ).toBe(272.5);
});

it('retains modular armor in an otherwise empty location', () => {
  expect(
    calculateUnitBV({
      ...unit,
      criticalSlots: { RIGHT_ARM: ['Modular Armor'] },
    }).breakdown?.armorBV,
  ).toBe(260);
});

it('retains the additive Blue Shield armor multiplier on every section', () => {
  expect(
    calculateUnitBV({ ...unit, criticalSlots: { LEFT_LEG: ['Blue Shield'] } })
      .breakdown?.armorBV,
  ).toBeCloseTo(262, 8);
});

it('uses the local type for a HarJel bonus', () => {
  expect(
    calculateUnitBV({ ...unit, criticalSlots: { CENTER_TORSO: ['HarJel II'] } })
      .breakdown?.harjelBonus,
  ).toBeCloseTo(17.5, 8);
});

// MegaMek 48fcb2f64 MekBVCalculator.java:71-77 and BVCalculator.java:359-420.
// Each physical section is counted once even when the writer uses a display
// name for its points and an enum or short code for the source facts.
it.each(['Center Torso', 'CT', 'CENTER_TORSO'])(
  'joins %s to its native armor and criticals once',
  (torso) => {
    const input = {
      ...unit,
      cockpit: 'TORSO_MOUNTED',
      armor: {
        ...unit.armor,
        allocation: { Head: 9, [torso]: { front: 30, rear: 5 }, LL: 10 },
        typeByLocation: { HEAD: 0, CENTER_TORSO: 4, 'Left Leg': 2 },
      },
      criticalSlots: {
        CENTER_TORSO: ['HarJel II'],
        LEFT_LEG: ['Modular Armor'],
      },
    };
    const result = calculateUnitBV(input);
    expect(result.breakdown?.armorBV).toBe(447.5);
    expect(result.breakdown?.harjelBonus).toBeCloseTo(17.5, 8);
  },
);
