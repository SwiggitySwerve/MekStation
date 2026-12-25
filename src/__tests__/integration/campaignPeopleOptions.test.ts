/**
 * The options about people that a player can change, and what a changed one
 * does to the wounded, the tired and a bondsman.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';

import { processDailyCosts } from '@/lib/campaign/dailyCostsProcessing';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { applyPilotDelta } from '@/lib/campaign/processors/postBattleProcessor.helpers';
import { checkTurnover } from '@/lib/campaign/turnover/turnoverCheck';
import { monthlySalary } from '@/lib/finances/salaryService';
import { changeCampaignOption } from '@/stores/campaign/campaignOptionActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { campaignOptionSections } from '@/types/campaign/options/workingOptions';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

const live = () => campaignStore().getState().campaign!;
const shown = () =>
  campaignOptionSections(live().options)
    .flatMap(({ fields }) => fields)
    .map(({ id }) => id);

const person = (
  change: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry => ({
  pilotId: 'p1',
  pilotName: 'Ari',
  status: CampaignPilotStatus.Active,
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 0,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 0,
  campaignMissions: 0,
  hireDate: live().currentDate,
  ...change,
});

/** Ari after a battle that wounded them `wounds` times. */
const afterBattle = (wounds: number) =>
  applyPilotDelta({
    campaign: live(),
    matchId: 'm1',
    pilotId: 'p1',
    delta: {
      side: GameSide.Player,
      pilotState: { finalStatus: PilotFinalStatus.Wounded, wounds },
    } as unknown as IUnitCombatDelta,
    outcomeWonByPlayer: false,
    entry: person(),
    pilot: null,
  })!.patch;

beforeEach(() => {
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  campaignStore().getState().createCampaign('People', 'mercenary');
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

it('offers what the campaign reads, and the fatigue rate only with fatigue', () => {
  expect(shown()).toEqual(
    expect.arrayContaining([
      'medicalSystem',
      'useFatigue',
      'trackTimeInService',
      'requireForceCommanders',
      'maxLancesPerCompany',
      'useEdge',
    ]),
  );
  expect(shown()).not.toContain('fatigueRate');
  expect(changeCampaignOption('useFatigue', true)).toEqual({ applied: true });
  expect(shown()).toContain('fatigueRate');
});

it('offers all three medical systems', () => {
  expect(shown()).toContain('tougherHealing');
  expect(
    changeCampaignOption('medicalSystem', MedicalSystem.ALTERNATE),
  ).toEqual({ applied: true });
  expect(live().options.medicalSystem).toBe(MedicalSystem.ALTERNATE);
  expect(shown()).not.toContain('permanentInjuries');
  expect(changeCampaignOption('medicalSystem', MedicalSystem.ADVANCED)).toEqual(
    { applied: true },
  );
  expect(live().options.medicalSystem).toBe(MedicalSystem.ADVANCED);
  expect(shown()).not.toContain('tougherHealing');
});

it('gives a wound a week, or under Advanced Medical the time of its injury', () => {
  const standard = afterBattle(2);
  expect(standard.recoveryTime).toBe(14);
  expect(standard.injuries?.map(({ daysToHeal }) => daysToHeal)).toEqual([
    7, 7,
  ]);

  changeCampaignOption('medicalSystem', MedicalSystem.ADVANCED);
  const advanced = afterBattle(2);
  const days = advanced.injuries!.map(({ daysToHeal }) => daysToHeal);
  // Injuries come from where the hits land, each with its own time.
  expect(advanced.injuries!.every(({ originalDays }) => originalDays)).toBe(
    true,
  );
  expect(advanced.recoveryTime).toBe(Math.max(...days));
});

it('gives each hit an Alternate injury, rest lasting as long as the longest', () => {
  changeCampaignOption('medicalSystem', MedicalSystem.ALTERNATE);
  const patch = afterBattle(2);
  expect(patch.injuries!.length).toBeGreaterThanOrEqual(2);
  expect(patch.status).toBe(CampaignPilotStatus.Wounded);
  expect(patch.recoveryTime).toBe(
    Math.max(...patch.injuries!.map(({ daysToHeal }) => daysToHeal)),
  );
});

it('tires people in battle only while fatigue is on', () => {
  expect(afterBattle(1)).not.toHaveProperty('fatigue');
  changeCampaignOption('useFatigue', true);
  // One point for the battle and one for the wound.
  expect(afterBattle(1).fatigue).toBe(2);
});

it('pays a bondsman nothing and never lets them leave', () => {
  const bondsman = person({ isBondsman: true });
  expect(monthlySalary(person(), null, live().options).isPositive()).toBe(true);
  expect(monthlySalary(bondsman, null, live().options).isZero()).toBe(true);
  const both = processDailyCosts(live(), [person(), bondsman]).costs;
  const one = processDailyCosts(live(), [person()]).costs;
  expect(both.salaries.amount).toBe(one.salaries.amount);

  const lowest = () => 0;
  expect(checkTurnover(person(), null, live(), lowest).modifiers).not.toEqual(
    [],
  );
  expect(checkTurnover(bondsman, null, live(), lowest)).toMatchObject({
    passed: true,
    modifiers: [],
  });
});
