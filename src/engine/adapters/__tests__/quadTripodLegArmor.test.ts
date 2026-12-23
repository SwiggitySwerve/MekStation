/**
 * Quad, QuadVee and tripod leg armor must survive both engine paths:
 * the compendium adapter (interactive and multiplayer games) and the
 * simulation runner hydration. Quad front legs occupy the arm slots
 * (MegaMek `QuadMek` reuses LOC_LARM/LOC_RARM), so FLL/FRL land on
 * left_arm/right_arm and RLL/RRL on left_leg/right_leg.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';
import { GameSide } from '@/types/gameplay';

const catalog = getNodeCanonicalUnitService();
function load(ref: string): IFullUnit {
  const unit = catalog.getByIdSync(ref);
  if (!unit) throw new Error(`Missing fixture ${ref}`);
  return unit;
}

type CatalogArmor = {
  type: string;
  allocation: Record<string, number | { front?: number; rear?: number }>;
};

// IFullUnit types `armor` loosely; catalog files carry { type, allocation }.
function catalogArmor(unit: IFullUnit): CatalogArmor {
  return unit.armor as unknown as CatalogArmor;
}

function catalogArmorTotal(unit: IFullUnit): number {
  return Object.values(catalogArmor(unit).allocation).reduce<number>(
    (sum, value) =>
      sum +
      (typeof value === 'number'
        ? value
        : (value.front ?? 0) + (value.rear ?? 0)),
    0,
  );
}

/** The quad allocation spelling saved by the customizer projection. */
function withCustomizerQuadKeys(unit: IFullUnit): IFullUnit {
  const armor = catalogArmor(unit);
  const { FLL, FRL, RLL, RRL, ...rest } = armor.allocation;
  return {
    ...unit,
    armor: {
      ...armor,
      allocation: {
        ...rest,
        FRONT_LEFT_LEG: FLL,
        FRONT_RIGHT_LEG: FRL,
        REAR_LEFT_LEG: RLL,
        REAR_RIGHT_LEG: RRL,
      },
    },
  } as unknown as IFullUnit;
}

const enginePaths: readonly [
  string,
  (unit: IFullUnit) => Readonly<Record<string, number>>,
][] = [
  ['compendium adapter', (unit) => adaptUnitFromData(unit).armor],
  [
    'simulation runner',
    (unit) =>
      runnerConstruction({
        runnerUnitId: 'u1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        fullUnit: unit,
        aiWeapons: [],
      }).state.armor,
  ],
];

const cases: readonly [
  string,
  () => IFullUnit,
  Readonly<Record<string, number>>,
][] = [
  [
    'Goliath GOL-1H (quad)',
    () => load('goliath-gol-1h'),
    { left_arm: 24, right_arm: 24, left_leg: 30, right_leg: 30 },
  ],
  [
    'Scorpion SCP-1N (quad)',
    () => load('scorpion-scp-1n'),
    { left_arm: 10, right_arm: 10, left_leg: 10, right_leg: 10 },
  ],
  [
    'Arion (QuadVee)',
    () => load('arion-unknown'),
    { left_arm: 5, right_arm: 5, left_leg: 5, right_leg: 5 },
  ],
  [
    'Goliath GOL-1H saved with customizer quad keys',
    () => withCustomizerQuadKeys(load('goliath-gol-1h')),
    { left_arm: 24, right_arm: 24, left_leg: 30, right_leg: 30 },
  ],
  [
    'Ares ARS-V1 Zeus (tripod)',
    () => load('ares-ars-v1-zeus'),
    {
      left_arm: 41,
      right_arm: 41,
      left_leg: 56,
      right_leg: 56,
      center_leg: 56,
    },
  ],
];

describe.each(enginePaths)('%s', (_path, armorOf) => {
  it.each(cases)('keeps every leg location of %s', (_name, unitOf, legs) => {
    const unit = unitOf();
    const armor = armorOf(unit);

    expect(armor).toMatchObject(legs);
    expect(
      Object.keys(armor).filter(
        (location) =>
          !/^(head|(center|left|right)_torso(_rear)?|(left|right)_(arm|leg)|center_leg)$/.test(
            location,
          ),
      ),
    ).toEqual([]);
    expect(Object.values(armor).reduce((sum, value) => sum + value, 0)).toBe(
      catalogArmorTotal(unit),
    );
  });
});
