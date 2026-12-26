import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import { realJourneyPrice } from '../journeyPrice';

const people = (count: number, status = CampaignPilotStatus.Active) =>
  Array.from(
    { length: count },
    (_, index) =>
      ({ pilotId: `${status}-${index}`, status }) as ICampaignRosterEntry,
  );

/** The price a day of these units and people, on a journey without a jump. */
function aDay(
  groups: readonly (readonly [group: string | undefined, tons: number])[],
  pilots: readonly ICampaignRosterEntry[] = [],
  trip = { jumps: 0, days: 1 },
): number {
  const units = groups.map((_, index) => ({ unitId: `unit-${index}` }));
  const campaign = {
    ...createCampaign('Movers', 'mercenary'),
    unitMaxStates: Object.fromEntries(
      groups.map(([priceGroup, tons], index) => [
        `unit-${index}`,
        {
          newPrice: { cBills: 1, priceGroup, upkeep: { tons } },
        } as unknown as IUnitMaxState,
      ]),
    ),
  };
  return realJourneyPrice(campaign, { units, pilots }, trip).amount;
}

const COLLAR = 14_286;
const mechs = (count: number) =>
  Array.from({ length: count }, () => ['mech/heavy', 70] as const);

describe('the real price of a journey', () => {
  it("is MekHQ's for 12 'Mechs and 27 people, 2 jumps in 27 days", () => {
    // A day: 19,713 for the 'Mechs, 6,571 for two passenger bays, one collar.
    expect(aDay(mechs(12), people(27), { jumps: 2, days: 27 })).toBe(
      (19_713 + 6_571 + COLLAR) * 27 + 200_000,
    );
  });

  it('takes a second DropShip for the 15th bay and a second JumpShip for the fifth DropShip', () => {
    expect(aDay(mechs(14))).toBe(22_998 + COLLAR);
    expect(aDay(mechs(15))).toBe(24_641 + 28_571);
    const jump = { jumps: 1, days: 0 };
    expect(aDay(mechs(56), [], jump)).toBe(100_000);
    expect(aDay(mechs(57), [], jump)).toBe(200_000);
  });

  it.each([
    ['a light vehicle', 'vehicle', 50, 821],
    ['a heavy vehicle', 'vehicle', 51, 1_643],
    ['a super-heavy vehicle', 'vehicle', 101, 3_285],
    ['a fighter', 'fighter', 50, 1_643],
    ['a small craft', 'smallCraft', 200, 3_285],
    ['a unit of an old save', undefined, 0, 1_643],
  ])('asks for %s', (_, group, tons, price) => {
    expect(aDay([[group, tons]])).toBe(price + COLLAR);
  });

  it.each([
    ['infantry', 4],
    ['battleArmor', 4],
    ['protoMech', 5],
  ])('puts %s together, %d in a bay', (group, holds) => {
    const units = (count: number) =>
      Array.from({ length: count }, () => [group, 5] as const);
    expect(aDay(units(holds))).toBe(3_285 + COLLAR);
    expect(aDay(units(holds + 1))).toBe(6_571 + COLLAR);
  });

  it('leaves the dead and the missing out, and charges nothing for nobody', () => {
    expect(
      aDay(
        [],
        [
          ...people(15),
          ...people(9, CampaignPilotStatus.KIA),
          ...people(9, CampaignPilotStatus.MIA),
        ],
      ),
    ).toBe(3_285 + COLLAR);
    expect(aDay([], [], { jumps: 3, days: 40 })).toBe(0);
  });
});
