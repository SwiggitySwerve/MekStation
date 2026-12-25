import { describe, expect, it } from '@jest/globals';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  deserializeRosterEntry,
  serializeRosterEntry,
} from '@/lib/campaign/persistence/rosterEntry';
import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel as Level } from '@/types/campaign/markets/marketTypes';

import { checkTurnover, runTurnoverChecks } from '../turnoverCheck';

function person(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    primaryRole: Role.PILOT,
    rankIndex: 0,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3000-01-01'),
    experienceLevel: Level.REGULAR,
    ...overrides,
  };
}

function force(
  type: CampaignType = CampaignType.MERCENARY,
  overrides: Partial<ICampaign> = {},
): ICampaign {
  return {
    ...createCampaign('Reasons', type),
    campaignType: type,
    ...overrides,
  };
}

const lowest = () => 0;

/** What each named reason adds for `entry`; 0 reasons are left out. */
function reasons(
  entry: ICampaignRosterEntry,
  campaign: ICampaign = force(),
  roster: readonly ICampaignRosterEntry[] = [entry],
): Record<string, number> {
  const result = checkTurnover(entry, null, campaign, lowest, roster);
  return Object.fromEntries(
    result.modifiers
      .filter(({ value }) => value !== 0)
      .map(({ displayName, value }) => [displayName, value]),
  );
}

describe('unit rating', () => {
  const rating = (...roster: ICampaignRosterEntry[]) =>
    reasons(roster[0], force(), roster)['Unit Rating'] ?? 0;
  const regular = person('regular');
  const veteran = person('veteran', { experienceLevel: Level.VETERAN });
  const green = person('green', { experienceLevel: Level.GREEN });

  it('takes one off for a company that averages Veteran, nothing below', () => {
    expect(rating(veteran)).toBe(-1);
    expect(rating(regular)).toBe(0);
    expect(rating(green)).toBe(0);
  });

  it('rounds the average half up, as MekHQ does', () => {
    expect(rating(regular, veteran)).toBe(-1);
  });

  it('counts a second job as Green, and leaves out civilians and the dead', () => {
    const second = { ...veteran, secondaryRole: Role.ADMIN_HR };
    expect(rating(second)).toBe(0);
    expect(
      rating(
        veteran,
        { ...green, primaryRole: Role.DEPENDENT },
        { ...green, pilotId: 'dead', status: CampaignPilotStatus.KIA },
      ),
    ).toBe(-1);
  });
});

describe('origin faction', () => {
  it('gives a company its own people the reasons of its kind', () => {
    const own = person('own');
    expect(reasons(own, force(CampaignType.HOUSE_COMMAND))).toMatchObject({
      'Faction Loyalty': -1,
    });
    expect(reasons(own, force(CampaignType.COMSTAR))).toMatchObject({
      'Faction Loyalty': -2,
    });
    expect(reasons(own, force(CampaignType.MERCENARY))).toMatchObject({
      'Mercenary Origin': 1,
    });
    expect(reasons(own, force(CampaignType.CLAN))).toMatchObject({
      'Clan Origin': -2,
    });
    const pirate = reasons(own, force(CampaignType.PIRATE));
    expect(pirate).toMatchObject({ 'Pirate Band': 1 });
    expect(pirate).not.toHaveProperty('Pirate Origin');
  });

  it('uses the faction a recruit came from', () => {
    const house = force(CampaignType.HOUSE_COMMAND);
    const from = (originFaction: string) =>
      reasons(person('recruit', { originFaction }), house);
    expect(from('Davion')).not.toHaveProperty('Faction Loyalty');
    expect(from('Wolf')).toMatchObject({ 'Clan Origin': -2 });
    expect(from('Kell Hounds')).toMatchObject({ 'Mercenary Origin': 1 });
    expect(from('Pirates')).toMatchObject({ 'Pirate Origin': 1 });
  });

  it('knows its own people and its enemies once the campaign names its House', async () => {
    await loadStarMap();
    const davion = force(CampaignType.HOUSE_COMMAND, {
      factionId: 'Davion',
      currentDate: new Date('3029-01-01'),
    });
    const from = (originFaction: string) =>
      reasons(person('recruit', { originFaction }), davion);
    expect(from('Davion')).toMatchObject({ 'Faction Loyalty': -1 });
    expect(from('Liao')).toMatchObject({ 'At War With Their Faction': 4 });
    expect(from('Steiner')).not.toHaveProperty('At War With Their Faction');
    expect(reasons(person('own'), davion)).toMatchObject({
      'Faction Loyalty': -1,
    });
  });
});

describe('management skill', () => {
  const chief = person('chief', { rankIndex: 5, leadership: 3 });
  const junior = person('junior', { rankIndex: 1, leadership: 6 });
  const tech = person('tech', { primaryRole: Role.TECH });
  const roster = [junior, chief, tech];
  const skill = (entry: ICampaignRosterEntry, all = [...roster, entry]) =>
    reasons(entry, force(), all)['Management Skill'] ?? 0;

  it("takes off the Leadership of the profession's highest rank", () => {
    expect(skill(person('line'))).toBe(-3);
    expect(skill(junior, roster)).toBe(-3);
  });

  it('does not reach other professions or civilians', () => {
    expect(skill(tech, roster)).toBe(0);
    expect(skill(person('child', { primaryRole: Role.DEPENDENT }))).toBe(0);
  });

  it('averages the two jobs of someone with a second one', () => {
    const doctor = person('doctor', {
      primaryRole: Role.DOCTOR,
      rankIndex: 2,
      leadership: 2,
    });
    const both = person('both', { secondaryRole: Role.DOCTOR });
    expect(skill(both, [chief, doctor, both])).toBe(-2);
  });
});

describe('out in a battle', () => {
  const fighting = person('fighting', { assignedUnitId: 'unit-1' });
  const waiting = person('waiting', { assignedUnitId: 'unit-2' });
  const campaign = force(CampaignType.MERCENARY, {
    battleUnitManifests: {
      'match-1': {
        complete: true,
        recordedOn: '3025-01-01',
        units: {
          'player-1-x': { rosterUnitId: 'unit-1', crewIds: ['gunner'] },
        },
      },
    },
  });

  it('is not checked when they launched with a crew and were moved since', () => {
    const moved = [person('gunner'), waiting];
    const report = runTurnoverChecks(moved, new Map(), campaign, () => 0);
    expect(report.results.map(({ modifiers }) => modifiers.length > 0)).toEqual(
      [false, true],
    );
  });

  it('is not checked, and leaves the dice of the others as they were', () => {
    const draws: number[] = [];
    const random = () => {
      draws.push(draws.length);
      return 0;
    };
    const report = runTurnoverChecks(
      [fighting, waiting],
      new Map(),
      campaign,
      random,
    );
    expect(report.results[0]).toMatchObject({ passed: true, modifiers: [] });
    expect(report.results[1].modifiers.length).toBeGreaterThan(0);
    expect(report.totalChecked).toBe(1);
    expect(draws).toHaveLength(4);
  });
});

describe('tactical genius', () => {
  it('adds one for someone who is no officer', () => {
    const genius = person('genius', { veteranAbility: 'tactical_genius' });
    expect(reasons(genius)).toMatchObject({ 'Tactical Genius': 1 });
    expect(reasons({ ...genius, isCommander: true })).not.toHaveProperty(
      'Tactical Genius',
    );
  });
});

it('keeps origin and Leadership through a save and load', () => {
  const entry = person('saved', { originFaction: 'Wolf', leadership: 4 });
  const stored = JSON.parse(JSON.stringify(serializeRosterEntry(entry)));
  expect(deserializeRosterEntry(stored)).toMatchObject({
    originFaction: 'Wolf',
    leadership: 4,
  });
});
