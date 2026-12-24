import { aggregateSalvageCandidates } from '@/lib/campaign/salvage/salvageEngine';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { UnitFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { orderedPartPrice, supplyPrice } from '../supplyPrice';

const options = createDefaultCampaignOptions();

describe('what a part costs', () => {
  it.each([
    ['Medium Laser', 40_000],
    ['medium-laser', 40_000],
    ['salvage-unit::Medium Laser', 40_000],
    ['LRM 10', 100_000],
    ['ER PPC', 300_000],
    // 80,000 in the catalog, doubled by the default Clan price.
    ['CLERMediumLaser', 160_000],
    ['Gauss Rifle', 300_000],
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
  ])('is the flat rate for %s, which the catalog cannot price', (name) => {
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

  it('still applies the acquisition multiplier', () => {
    const dear = { ...options, acquisitionCostMultiplier: 2 };
    expect(supplyPrice(dear, 'component', 'Medium Laser', 1, {})).toBe(80_000);
  });

  it('values a salvaged part at what an order for it costs', () => {
    const names = ['Gauss Rifle', 'ER PPC', 'IS Ammo AC/20', 'Hip'];
    const outcome = {
      matchId: 'm1',
      report: { log: [] },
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
