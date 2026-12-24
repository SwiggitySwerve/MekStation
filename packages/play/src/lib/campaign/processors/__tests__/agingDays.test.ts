/** Birth dates, coming of age and growing old over real campaign days. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { calculateAge } from '@/lib/campaign/events/eventProbability';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { usePilotStore } from '../../__tests__/campaignDayStores.test-helpers';
import { convertToLegacyDayReport } from '../../dayAdvancement';
import {
  makeRosterPilot,
  playDay,
  playDays,
  resetCampaignDays,
  rosterPilot,
} from './campaignDays.test-helpers';

const START = '3025-06-10T00:00:00.000Z';

function campaignWith(options: Partial<ICampaignOptions> = {}) {
  return {
    ...createCampaign('Old Guard', 'mercenary', {
      useTurnover: false,
      ...options,
    }),
    id: 'old-guard',
    rngSeed: 1,
    currentDate: new Date(START),
  };
}

const vaultPilot = (id: string, birthDate: string) =>
  ({
    id,
    name: id,
    birthDate,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
  }) as unknown as IPilot;

const newsOf = (result: ReturnType<typeof playDay>) =>
  convertToLegacyDayReport(result).personnelNews ?? [];

describe('aging over campaign days', () => {
  it('gives everyone on the books one plausible age that then stays put', () => {
    const people = [
      ...Array.from({ length: 40 }, (_, index) =>
        makeRosterPilot(`green-${index}`, {
          experienceLevel: MarketExperienceLevel.GREEN,
        }),
      ),
      ...Array.from({ length: 40 }, (_, index) =>
        makeRosterPilot(`elite-${index}`, {
          experienceLevel: MarketExperienceLevel.ELITE,
        }),
      ),
    ];
    const gone = [
      makeRosterPilot('dead', { status: CampaignPilotStatus.KIA }),
      makeRosterPilot('left', { status: CampaignPilotStatus.Retired }),
    ];
    const birthDates = () =>
      Object.fromEntries(
        people.map(({ pilotId }) => [pilotId, rosterPilot(pilotId).birthDate]),
      );

    resetCampaignDays([...people, ...gone]);
    const campaign = campaignWith();
    const first = playDay(campaign).campaign;
    const given = birthDates();
    const mean = (prefix: string) => {
      const ages = people
        .filter(({ pilotId }) => pilotId.startsWith(prefix))
        .map(({ pilotId }) => {
          const { birthDate = '', agedTo } = rosterPilot(pilotId);
          expect(birthDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(agedTo).toBe(calculateAge(birthDate, START));
          expect(agedTo).toBeGreaterThanOrEqual(16);
          return agedTo!;
        });
      return ages.reduce((sum, age) => sum + age, 0) / ages.length;
    };
    // Three and nine dice on top of 14.
    expect(mean('green')).toBeGreaterThan(22);
    expect(mean('green')).toBeLessThan(33);
    expect(mean('elite')).toBeGreaterThan(44);
    expect(mean('elite')).toBeLessThan(62);
    expect(rosterPilot('dead').birthDate).toBeUndefined();
    expect(rosterPilot('left').birthDate).toBeUndefined();

    playDays(first, 3);
    expect(birthDates()).toEqual(given);
    resetCampaignDays([...people].reverse());
    playDay(campaign);
    expect(birthDates()).toEqual(given);
  });

  it.each([true, false])(
    'awards the coming of age once, even when the day is skipped (random events %s)',
    (useRandomEvents) => {
      for (const jumpTo of [undefined, '3025-09-01T00:00:00.000Z']) {
        resetCampaignDays([makeRosterPilot('cadet')]);
        usePilotStore.setState({
          pilots: [vaultPilot('cadet', '3009-06-12')],
          vaultLoaded: true,
        });
        const campaign = campaignWith({ useRandomEvents });
        let day = playDay(campaign);
        expect(rosterPilot('cadet')).toMatchObject({ agedTo: 15, xp: 0 });
        const news: string[] = [];
        day = playDay(day.campaign, jumpTo);
        news.push(...newsOf(day));
        for (let count = 0; count < 3; count++) {
          day = playDay(day.campaign);
          news.push(...newsOf(day));
        }
        playDay(campaign, '3025-09-01T00:00:00.000Z');

        expect(rosterPilot('cadet')).toMatchObject({
          agedTo: 16,
          xp: 5,
          campaignXpEarned: 5,
        });
        expect(news).toEqual([
          'Pilot cadet turned 16 and has come of age: +5 experience.',
        ]);
      }
    },
  );

  it('counts a birthday that falls on the first day of the campaign', () => {
    resetCampaignDays([makeRosterPilot('cadet')]);
    usePilotStore.setState({ pilots: [vaultPilot('cadet', '3009-06-10')] });
    playDay(campaignWith());
    expect(rosterPilot('cadet')).toMatchObject({ agedTo: 16, xp: 5 });
  });

  it('changes traits in old age only when aging effects are on', () => {
    const turn71 = (useAgingEffects: boolean) => {
      resetCampaignDays([
        makeRosterPilot('plain', { birthDate: '2954-06-10', agedTo: 60 }),
        makeRosterPilot('gifted', {
          birthDate: '2954-06-10',
          agedTo: 60,
          traits: { toughness: true, fastLearner: true },
        }),
      ]);
      return newsOf(playDay(campaignWith({ useAgingEffects })));
    };

    expect(turn71(false)).toEqual([]);
    expect(rosterPilot('plain')).toMatchObject({ agedTo: 71, xp: 0 });
    expect(rosterPilot('plain').traits?.glassJaw).toBeUndefined();

    expect(turn71(true)).toEqual([
      'Pilot plain turned 61 and has gained Slow Learner.',
      'Pilot plain turned 71 and has gained Glass Jaw.',
      'Pilot gifted turned 61 and has lost Fast Learner.',
      'Pilot gifted turned 71 and has lost Toughness and gained Slow Learner.',
    ]);
    expect(rosterPilot('plain').traits).toMatchObject({
      glassJaw: true,
      slowLearner: true,
    });
    expect(rosterPilot('gifted').traits).toMatchObject({
      toughness: false,
      fastLearner: false,
      slowLearner: true,
    });
    expect(rosterPilot('gifted').traits?.glassJaw).toBeUndefined();
  });
});
