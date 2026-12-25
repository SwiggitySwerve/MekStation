/** The number a refit's roll needs, and which rolls reach it. */
import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { RefitClass } from '@/types/campaign/Refit';

import { makeRosterPilot } from '../../processors/__tests__/campaignDays.test-helpers';
import { refitDifficulty, refitTarget, rollRefitCheck } from '../refitCheck';

const campaign = (quirks: string[] = [], playWithoutQuirks = false) =>
  ({
    currentDate: new Date('3025-06-15T00:00:00Z'),
    missions: new Map(),
    options: { playWithoutQuirks },
    unitMaxStates: { atlas: { maintenanceQuirks: quirks } },
  }) as unknown as ICampaign;
const tech = (experienceLevel: MarketExperienceLevel) =>
  makeRosterPilot(experienceLevel, {
    primaryRole: CampaignPersonnelRole.MEK_TECH,
    experienceLevel,
  });
/** Dice showing these faces, one after the other. */
const dice = (...faces: number[]) => {
  let next = 0;
  return () => (faces[next++]! - 1) / 6;
};

it('is harder for a bigger class, and not known for the classes of older saves', () => {
  const { Omni, A, B, C, D, E, F, EquipmentSwap } = RefitClass;
  expect([Omni, A, B, C, D, E, F, EquipmentSwap].map(refitDifficulty)).toEqual([
    -2,
    2,
    3,
    3,
    4,
    4,
    5,
    undefined,
  ]);
});

it('takes the best technician on duty, or the workshop without one', () => {
  const [elite, green] = [
    tech(MarketExperienceLevel.ELITE),
    tech(MarketExperienceLevel.GREEN),
  ];
  const alone = (person: typeof elite) =>
    refitTarget(campaign(), [person], 'atlas', 3);
  expect(refitTarget(campaign(), [], 'atlas', 3)).toBe(10);
  expect(alone(elite)).toBeLessThan(alone(green));
  expect(refitTarget(campaign(), [green, elite], 'atlas', 3)).toBe(
    alone(elite),
  );
});

it('counts the upkeep quirks unless the campaign plays without quirks', () => {
  const target = (quirk: string, off = false) =>
    refitTarget(campaign([quirk], off), [], 'atlas', 3);
  expect(target('easy_maintain')).toBe(9);
  expect(target('difficult_maintain')).toBe(11);
  expect(target('difficult_maintain', true)).toBe(10);
});

it("adds the faction's era modifier when the option is on", () => {
  const target = (useEraMods?: boolean) =>
    refitTarget(
      {
        ...campaign(),
        campaignType: CampaignType.MERCENARY,
        factionId: 'mercenary',
        currentDate: new Date('3025-01-01'),
        options: { useEraMods },
      } as unknown as ICampaign,
      [],
      'atlas',
      3,
    );
  expect([target(), target(false), target(true)]).toEqual([10, 10, 12]);
});

it('passes on the number, and never on a two', () => {
  expect(rollRefitCheck(7, dice(3, 4))).toEqual({ roll: 7, passed: true });
  expect(rollRefitCheck(8, dice(3, 4)).passed).toBe(false);
  expect(rollRefitCheck(1, dice(1, 1)).passed).toBe(false);
});
