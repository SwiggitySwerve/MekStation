/** Wounds from a battle, doctors and surgery over real campaign days. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';

import type { ICampaignWithBattleState } from '../planBattleOutcome';

import { usePilotStore } from '../../__tests__/campaignDayStores.test-helpers';
import { convertToLegacyDayReport } from '../../dayAdvancement';
import {
  makeRosterPilot,
  playDay,
  playDays,
  resetCampaignDays,
  rosterPilot,
} from './campaignDays.test-helpers';
import { outcomeFixture, unitDelta } from './planBattleOutcome.scenarios';

function campaignWith(
  options: Partial<ICampaignOptions> = {},
): ICampaignWithBattleState {
  return {
    ...createCampaign('Medical Co.', 'mercenary', {
      useTurnover: false,
      permanentInjuries: false,
      ...options,
    }),
    id: 'medical-co',
    rngSeed: 1,
  };
}

const doctor = (
  experienceLevel?: MarketExperienceLevel,
  overrides: Partial<ICampaignRosterEntry> = {},
) =>
  makeRosterPilot('doc', {
    primaryRole: CampaignPersonnelRole.DOCTOR,
    experienceLevel,
    ...overrides,
  });

/** Play the day of a battle that wounded pilot `p1` this often. */
function fight(campaign: ICampaignWithBattleState, wounds: number) {
  usePilotStore.setState({ vaultLoaded: true });
  return playDay({
    ...campaign,
    pendingBattleOutcomes: [
      outcomeFixture({
        unitDeltas: [
          unitDelta('unit-A', {
            pilotRef: 'p1',
            pilotState: {
              conscious: true,
              wounds,
              killed: false,
              finalStatus: PilotFinalStatus.Wounded,
            },
          }),
        ],
      }),
    ],
  } as ICampaignWithBattleState).campaign;
}

const brokenArm = {
  id: 'arm',
  type: 'Broken Arm',
  location: 'Left Arm',
  severity: 1,
  daysToHeal: 0,
  permanent: true,
  acquired: new Date('3024-01-01T00:00:00Z'),
};

describe('injuries over campaign days', () => {
  it('turns each wound of a battle into an injury that rest heals in a week', () => {
    resetCampaignDays([makeRosterPilot('p1')]);
    const after = fight(campaignWith(), 2);
    const { injuries = [] } = rosterPilot('p1');
    expect(injuries.map(({ daysToHeal }) => daysToHeal)).toEqual([7, 7]);
    expect(new Set(injuries.map(({ id }) => id)).size).toBe(2);
    expect(rosterPilot('p1').recoveryTime).toBe(14);

    const halfway = playDays(after, 7);
    expect(rosterPilot('p1')).toMatchObject({
      status: CampaignPilotStatus.Wounded,
      wounds: 1,
      recoveryTime: 7,
    });
    expect(rosterPilot('p1').injuries).toHaveLength(1);
    playDays(halfway, 7);
    expect(rosterPilot('p1')).toMatchObject({
      status: CampaignPilotStatus.Active,
      wounds: 0,
      recoveryTime: 0,
      injuries: [],
    });
  });

  it('heals sooner with a doctor, and sooner still with a better one', () => {
    const daysToRecover = (staff: readonly ICampaignRosterEntry[]) => {
      let total = 0;
      for (let run = 0; run < 12; run++) {
        resetCampaignDays([makeRosterPilot('p1'), ...staff]);
        let campaign = fight({ ...campaignWith(), rngSeed: run }, 4);
        while (rosterPilot('p1').status !== CampaignPilotStatus.Active) {
          campaign = playDay(campaign).campaign;
          total += 1;
        }
      }
      return total / 12;
    };
    const alone = daysToRecover([]);
    const green = daysToRecover([doctor(MarketExperienceLevel.GREEN)]);
    const elite = daysToRecover([doctor(MarketExperienceLevel.ELITE)]);
    expect(alone).toBe(28);
    expect(green).toBeLessThan(alone);
    expect(elite).toBeLessThan(green);
  });

  it('leaves about one in six untreated injuries permanent when that is on', () => {
    const lasting = (staff: readonly ICampaignRosterEntry[]) => {
      resetCampaignDays([
        ...Array.from({ length: 60 }, (_, index) =>
          makeRosterPilot(`p${index}`, {
            status: CampaignPilotStatus.Wounded,
            wounds: 1,
            recoveryTime: 1,
            injuries: [{ ...brokenArm, permanent: false, daysToHeal: 1 }],
          }),
        ),
        ...staff,
      ]);
      const { events } = playDay(campaignWith({ permanentInjuries: true }));
      const ids = Array.from({ length: 60 }, (_, index) => `p${index}`);
      const kept = ids.filter((id) => rosterPilot(id).injuries?.length);
      expect(
        ids.every(
          (id) => rosterPilot(id).status === CampaignPilotStatus.Active,
        ),
      ).toBe(true);
      expect(
        events.filter(({ type }) => type === 'personnel_news'),
      ).toHaveLength(kept.length);
      return kept.length;
    };
    const untreated = lasting([]);
    expect(untreated).toBeGreaterThan(3);
    expect(untreated).toBeLessThan(20);
    const staff = Array.from({ length: 3 }, (_, index) => ({
      ...doctor(),
      pilotId: `doc-${index}`,
    }));
    expect(lasting(staff)).toBe(0);
  });

  it('operates once on the day after the order and reports how it went', () => {
    const results = new Set<string>();
    for (let run = 0; run < 30; run++) {
      resetCampaignDays([
        makeRosterPilot('p1', {
          injuries: [{ ...brokenArm, surgeryOrdered: true }],
        }),
        doctor(MarketExperienceLevel.ELITE),
      ]);
      const day = playDay({ ...campaignWith(), rngSeed: run });
      const news = convertToLegacyDayReport(day).personnelNews ?? [];
      expect(news).toHaveLength(1);
      const [injury] = rosterPilot('p1').injuries ?? [];
      expect(injury?.surgeryOrdered).toBeUndefined();
      const result = !injury
        ? 'gone'
        : injury.hasProsthetic
          ? 'implant'
          : 'did not help';
      expect(news[0]).toContain(result);
      results.add(result);
      expect(
        playDay(day.campaign).events.filter(
          ({ type }) => type === 'personnel_news',
        ),
      ).toEqual([]);
    }
    expect(Array.from(results).sort()).toEqual([
      'did not help',
      'gone',
      'implant',
    ]);
  });

  it('keeps the surgery order while no doctor is fit to work', () => {
    const injuries = [{ ...brokenArm, surgeryOrdered: true }];
    resetCampaignDays([
      makeRosterPilot('p1', { injuries }),
      doctor(undefined, {
        status: CampaignPilotStatus.Wounded,
        recoveryTime: 9,
      }),
    ]);
    playDay(campaignWith());
    expect(rosterPilot('p1').injuries).toEqual(injuries);
  });
});
