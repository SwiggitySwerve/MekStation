import { createCampaign } from '@/types/campaign/Campaign';
/** The fatigue numbers, against MekHQ `Fatigue.java` and `Person.java`. */
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';

import {
  battleScenarios,
  NOW_ISO,
  rosterEntry,
} from '../../processors/__tests__/planBattleOutcome.scenarios';
import { planBattleOutcome } from '../../processors/planBattleOutcome';
import {
  effectiveFatigue,
  fatigueAfterBattle,
  fatigueAfterDays,
  fatigueLevel,
  fatigueTurnoverModifier,
} from '../fatigue';

it.each([
  [-2, 0],
  [0, 0],
  [8, 0],
  [9, 1],
  [12, 1],
  [13, 2],
  [16, 2],
  [17, 3],
  [30, 3],
])('effective fatigue %i adds %i to a turnover check', (effective, added) => {
  expect(fatigueTurnoverModifier(effective)).toBe(added);
});

it.each([
  [4, null],
  [5, 'tired'],
  [8, 'tired'],
  [9, 'fatigued'],
  [11, 'fatigued'],
  [12, 'exhausted'],
  [16, 'exhausted'],
  [17, 'critical'],
])('effective fatigue %i reads as %s', (effective, level) => {
  expect(fatigueLevel(effective)).toBe(level);
});

it.each([
  ['green', 10],
  ['regular', 10],
  ['veteran', 9],
  ['elite', 8],
] as const)('a %s person with 10 points feels %i', (experienceLevel, felt) => {
  const entry = rosterEntry('p', {
    fatigue: 10,
    experienceLevel: experienceLevel as never,
  });
  expect(effectiveFatigue(entry, null, createCampaign('c', 'davion'))).toBe(
    felt,
  );
});

it('Clan personnel and bondsmen feel 2 points less', () => {
  const entry = rosterEntry('p', { fatigue: 10 });
  const mercenary = createCampaign('c', 'davion');
  const clan = { ...mercenary, campaignType: CampaignType.CLAN };
  const felt = effectiveFatigue(entry, null, mercenary);
  expect(effectiveFatigue(entry, null, clan)).toBe(felt - 2);
  expect(
    effectiveFatigue({ ...entry, isBondsman: true }, null, mercenary),
  ).toBe(felt - 2);
});

it.each([
  ['no trait', {}, 4],
  ['Glass Jaw', { glassJaw: true }, 8],
  ['Toughness', { toughness: true }, 2],
  ['both', { glassJaw: true, toughness: true }, 4],
])('a battle at rate 4 with %s adds %i', (_name, traits, added) => {
  expect(
    fatigueAfterBattle(rosterEntry('p', { traits }), 4, 0, false, []),
  ).toBe(added);
});

it.each([
  ['Unfit', {}, ['flaw_unfit'], 8],
  ['Fit', {}, ['atow_fit'], 2],
  ['Unfit and Fit', {}, ['flaw_unfit', 'atow_fit'], 4],
  ['Fit and Toughness', { toughness: true }, ['atow_fit'], 1],
  ['Unfit and Glass Jaw', { glassJaw: true }, ['flaw_unfit'], 12],
  ['Fit and Glass Jaw', { glassJaw: true }, ['atow_fit'], 4],
])('a battle at rate 4 with %s adds %i', (_name, traits, abilities, added) => {
  const entry = rosterEntry('p', { traits });
  expect(fatigueAfterBattle(entry, 4, 0, false, abilities)).toBe(added);
});

it.each([
  [[], 4],
  [['atow_fit'], 2],
  [['flaw_unfit'], 8],
])('a settled battle reads %j from the pilot record', (own, added) => {
  const { campaign, outcome, roster, pilots } = battleScenarios()[0]!;
  const settled = (options: { useFatigue: boolean }) =>
    planBattleOutcome({
      campaign: {
        ...campaign,
        options: { ...campaign.options, ...options, fatigueRate: 4 },
      },
      outcome,
      roster,
      units: [],
      pilots: pilots.map((pilot) => ({
        ...pilot,
        abilities: own.map((abilityId) => ({
          abilityId,
          acquiredDate: NOW_ISO,
        })),
      })),
      nowIso: NOW_ISO,
      writesVault: true,
    }).pilotPatches.get('pilot-1')?.fatigue;
  // Two wounds at rate 4, and the battle itself.
  expect(settled({ useFatigue: true })).toBe(8 + added);
  expect(settled({ useFatigue: false })).toBeUndefined();
});

it('adds the rate per wound unscaled, at least 1 for the battle, up to 30', () => {
  const tough = rosterEntry('p', { traits: { toughness: true } });
  // Toughness halves the battle's 1 point, which still counts as 1; wounds do not scale.
  expect(fatigueAfterBattle(tough, 1, 2, false, [])).toBe(3);
  expect(fatigueAfterBattle(tough, 1, 2, true, [])).toBe(2);
  expect(
    fatigueAfterBattle(rosterEntry('p', { fatigue: 29 }), 5, 1, false, []),
  ).toBe(30);
});

it('takes the weekly recovery off once for each Monday among the days', () => {
  // 3030-02-02 is a Tuesday, so the next Mondays are 6 and 13 days on.
  const campaign = {
    ...createCampaign('Tired', 'mercenary'),
    currentDate: new Date('3030-02-02T00:00:00.000Z'),
  };
  const tired = rosterEntry('p1', { fatigue: 10 });
  expect(fatigueAfterDays(tired, campaign, 6)).toBe(tired);
  expect(fatigueAfterDays(tired, campaign, 7).fatigue).toBe(7);
  expect(fatigueAfterDays(tired, campaign, 14).fatigue).toBe(4);
  expect(fatigueAfterDays(tired, campaign, 2_000_000_000).fatigue).toBe(0);
  const missing = { ...tired, status: CampaignPilotStatus.MIA };
  expect(fatigueAfterDays(missing, campaign, 14)).toBe(missing);
  const fresh = rosterEntry('p1');
  expect(fatigueAfterDays(fresh, campaign, 14)).toBe(fresh);
});
