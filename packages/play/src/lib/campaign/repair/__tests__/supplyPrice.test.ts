import { aggregateSalvageCandidates } from '@/lib/campaign/salvage/salvageEngine';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  isStandInPrice,
  orderedPartPrice,
  supplyKindOf,
  supplyPrice,
} from '../supplyPrice';

const options = createDefaultCampaignOptions();

/** A 50 ton 'Mech with a 200 rated XL engine, as a unit file gives it. */
const mech = {
  unitType: 'BattleMech',
  tonnage: 50,
  techBase: 'INNER_SPHERE',
  engine: { type: 'XL', rating: 200 },
  gyro: { type: 'STANDARD' },
  cockpit: 'STANDARD',
  structure: { type: 'STANDARD' },
  armor: { type: 'FERRO_FIBROUS', allocation: {} },
  movement: { walk: 4 },
  criticalSlots: {
    RIGHT_ARM: ['Hatchet', 'Hatchet', 'Hatchet', 'Hatchet'],
    LEFT_TORSO: ['ISTargeting Computer'],
    RIGHT_TORSO: ['Medium Laser'],
  },
};
const priceFor = (part: string, design: object = mech): number =>
  supplyPrice(options, supplyKindOf(part), part, 1, design);

describe('what a part costs', () => {
  it.each([
    ['Medium Laser', 40_000],
    ['medium-laser', 40_000],
    ['salvage-unit::Medium Laser', 40_000],
    ['LRM 10', 100_000],
    ['ER PPC', 300_000],
    ['CLERMediumLaser', 80_000],
    ['Gauss Rifle', 300_000],
    ['ISDoubleHeatSink', 6_000],
    ['CLDoubleHeatSink', 6_000],
  ])('is the catalog price of %s', (name, price) => {
    expect(orderedPartPrice(options, name, 1)).toBe(price);
    expect(orderedPartPrice(options, name, 2)).toBe(2 * price);
  });

  it.each([
    'Engine',
    'Gyro',
    'Cockpit',
    'Sensors',
    'Life Support',
    'Shoulder',
    'Hip',
    'Upper Arm Actuator',
    'Hand Actuator',
    'Foot Actuator',
    // No price in the catalog, or one that depends on the unit.
    'Jump Jet',
    'Hatchet',
    'Targeting Computer',
    'MASC',
    // Never a price from a part of the name.
    'Medium Laser Mount Bracket',
  ])('is the stand-in rate for %s ordered for no unit', (name) => {
    expect(orderedPartPrice(options, name, 1)).toBe(10_000);
  });

  it('prices a round by its bin, and keeps the armor and structure rates', () => {
    // LRM 20: 30,000 for a ton of 6 rounds. AC/20: 10,000 for 5.
    expect(orderedPartPrice(options, 'ammo-lt-1-ammo-lrm-20', 6)).toBe(30_000);
    expect(orderedPartPrice(options, 'ammo-right_torso-0-ac-20-ammo', 5)).toBe(
      10_000,
    );
    expect(orderedPartPrice(options, 'ammo-unknown-bin', 3)).toBe(300);
    expect(orderedPartPrice(options, 'standard-armor-pt', 2)).toBe(1_250);
    expect(orderedPartPrice(options, 'internal-structure-ct', 2)).toBe(2_500);
  });

  // MekHQ e7adc2c6f's price of each, worked by hand for the 'Mech above.
  it.each([
    ['Engine', 20_000 * 200 * (50 / 75)],
    ['Gyro', 300_000 * 2],
    ['Cockpit', 200_000],
    ['Sensors', 100_000],
    ['Life Support', 50_000],
    ['Upper Arm Actuator', 5_000],
    ['Lower Arm Actuator', 2_500],
    ['Hand Actuator', 4_000],
    ['Upper Leg Actuator', 7_500],
    ['Lower Leg Actuator', 4_000],
    ['Foot Actuator', 6_000],
    ['Jump Jet', 10_000],
    // MiscType.java: 5,000 a ton of hatchet, a ton for each 15 of the 'Mech.
    ['Hatchet', 20_000],
  ])('prices %s from the unit it is for', (part, price) => {
    expect(priceFor(part)).toBe(Math.round(price));
    expect(isStandInPrice(part, mech)).toBe(false);
  });

  it('prices a targeting computer by the weapons the unit aims', () => {
    // One ton of Medium Laser needs one ton of computer at 10,000 a ton.
    expect(priceFor('Targeting Computer')).toBe(10_000);
  });

  it('prices armor and structure points of the unit they are for', () => {
    // Ferro-fibrous: 20,000 a ton of 17.92 points.
    expect(priceFor('standard-armor-pt')).toBe(Math.round(20_000 / 17.92));
    // A tenth of (400 + 2,000) * 50 is one location, of 16 or 8 points.
    expect(priceFor('internal-structure-ct')).toBe(750);
    expect(priceFor('internal-structure-center_torso')).toBe(750);
    expect(priceFor('internal-structure-left_arm')).toBe(1_500);
  });

  it('says when a price is a stand-in', () => {
    // No unit, a part MekHQ does not sell alone, and a unit without the data.
    expect(isStandInPrice('Engine')).toBe(true);
    expect(isStandInPrice('standard-armor-pt')).toBe(true);
    expect(isStandInPrice('Shoulder', mech)).toBe(true);
    expect(isStandInPrice('Engine', { tonnage: 50 })).toBe(true);
    expect(priceFor('Engine', { tonnage: 50 })).toBe(10_000);
    expect(isStandInPrice('Medium Laser')).toBe(false);
  });

  it('still applies the acquisition multiplier', () => {
    const dear = { ...options, acquisitionCostMultiplier: 2 };
    expect(supplyPrice(dear, 'component', 'Medium Laser', 1, {})).toBe(80_000);
  });

  it('values a salvaged part at what an order for it costs', () => {
    const names = ['Gauss Rifle', 'ER PPC', 'IS Ammo AC/20', 'Hip'];
    const outcome = {
      matchId: 'm1',
      report: { winner: GameSide.Player, log: [] },
      unitDeltas: [
        {
          unitId: 'enemy',
          side: GameSide.Opponent,
          destroyed: true,
          finalStatus: UnitFinalStatus.Destroyed,
          destroyedLocations: [],
          destroyedComponents: names,
          internalsRemaining: {},
          armorRemaining: {},
          ammoRemaining: {},
        },
      ],
    } as unknown as Parameters<typeof aggregateSalvageCandidates>[0];
    const parts = aggregateSalvageCandidates(outcome).candidates.filter(
      ({ source }) => source === 'part',
    );
    expect(parts.map(({ originalValue }) => originalValue)).toEqual([
      300_000, 300_000, 10_000, 10_000,
    ]);
  });
});
