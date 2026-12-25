import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

import { learnableTrades, tradeCost } from '../tradeTraining';

const regular = { gunnery: 4, piloting: 5 };
const mekPilot = { primaryRole: Role.PILOT };

describe('learning a further crew trade', () => {
  it('costs what MekHQ asks for the two skills at their values', () => {
    // Gunnery level 4 costs 120 and Piloting level 3 costs 80.
    expect(tradeCost(mekPilot, Role.VEHICLE_DRIVER, regular, {})).toBe(200);
    expect(tradeCost(mekPilot, Role.SOLDIER, regular, {})).toBe(120);
    expect(tradeCost(mekPilot, Role.BATTLE_ARMOUR, regular, {})).toBe(120);
    expect(
      tradeCost(mekPilot, Role.VEHICLE_DRIVER, regular, {
        xpCostMultiplier: 0.5,
      }),
    ).toBe(100);
  });

  it('does not charge twice for a skill of another trade', () => {
    const driver = { ...mekPilot, trades: [Role.VEHICLE_DRIVER] };
    expect(tradeCost(driver, Role.VEHICLE_CREW_VTOL, regular, {})).toBe(80);
    expect(tradeCost(mekPilot, Role.LAM_PILOT, regular, {})).toBe(200);
  });

  it('is for crews, and only once', () => {
    expect(learnableTrades({ primaryRole: Role.DOCTOR })).toEqual([]);
    expect(learnableTrades(mekPilot)).not.toContain(Role.PILOT);
    expect(
      learnableTrades({ ...mekPilot, trades: [Role.VEHICLE_DRIVER] }),
    ).not.toContain(Role.VEHICLE_DRIVER);
  });
});
