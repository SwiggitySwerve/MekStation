/**
 * Automatic awards over campaign days: the switch, one test per category that
 * is judged from battle records, and what a battle records for them.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilot, IPilotBattleRecord } from '@/types/pilot/PilotInterfaces';

import { createCampaignWithData } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { Money } from '@/types/campaign/Money';
import {
  COMBAT_OUTCOME_VERSION,
  CombatEndReason,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import {
  campaignDayStores,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { applyPostBattle } from '../postBattleProcessor';
import {
  makeRosterPilot,
  playDay,
  resetCampaignDays,
} from './campaignDays.test-helpers';

const PILOT = 'ace-1';
const FIRST = '3025-07-01T00:00:00Z';

function campaign(
  { automaticAwards }: { automaticAwards?: boolean } = {
    automaticAwards: true,
  },
): ICampaign {
  return createCampaignWithData({
    id: 'awards-days',
    name: 'Awards',
    currentDate: new Date(FIRST),
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(10_000_000) },
    factionStandings: {},
    options: { ...createDefaultCampaignOptions(), automaticAwards },
    campaignType: CampaignType.MERCENARY,
  });
}

function record(
  n: number,
  overrides: Partial<IPilotBattleRecord> = {},
): IPilotBattleRecord {
  return {
    matchId: `match-${n}`,
    campaignId: 'awards-days',
    contractId: null,
    scenarioId: null,
    appliedOn: `3025-06-${String(n).padStart(2, '0')}T00:00:00.000Z`,
    kills: 0,
    damageDealt: 0,
    damageReceived: 0,
    survived: true,
    result: 'victory',
    ...overrides,
  };
}

function seed(
  battleRecords: readonly IPilotBattleRecord[] = [],
  entry: Partial<ICampaignRosterEntry> = {},
): void {
  resetCampaignDays([makeRosterPilot(PILOT, { pilotName: 'Ada', ...entry })]);
  usePilotStore.setState({
    pilots: [
      {
        id: PILOT,
        name: 'Ada',
        type: PilotType.Persistent,
        status: PilotStatus.Active,
        skills: { gunnery: 4, piloting: 5 },
        wounds: 0,
        abilities: [],
        battleRecords,
        createdAt: '3024-01-01T00:00:00Z',
        updatedAt: '3024-01-01T00:00:00Z',
      } satisfies IPilot,
    ],
  });
}

const held = (): string[] =>
  (usePilotStore.getState().pilots[0].awards ?? []).map((a) => a.awardId);

/** The awards one monthly day gives a pilot with these battles. */
function monthly(
  battleRecords: readonly IPilotBattleRecord[],
  entry?: Partial<ICampaignRosterEntry>,
): string[] {
  seed(battleRecords, entry);
  playDay(campaign());
  return held();
}

/** A won battle: the player's `team` units against `enemies` of the other side. */
function battle(
  matchId: string,
  { team = 1, enemies = 1, ejects = [] as number[], kills = 0 } = {},
): ICombatOutcome {
  const units = [
    ...Array.from({ length: team }, (_, i) => ({
      unitId: `own-${i}`,
      pilotRef: i === 0 ? PILOT : `mate-${i}`,
      side: GameSide.Player,
      ejected: ejects.includes(i),
    })),
    ...Array.from({ length: enemies }, (_, i) => ({
      unitId: `foe-${i}`,
      pilotRef: `foe-${i}`,
      side: GameSide.Opponent,
      ejected: false,
    })),
  ];
  return {
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 5,
      units: units.map((u, i) => ({
        unitId: u.unitId,
        side: u.side,
        designation: u.unitId,
        damageDealt: 0,
        damageReceived: 0,
        kills: i === 0 ? kills : 0,
        heatProblems: 0,
        physicalAttacks: 0,
        xpPending: true,
      })),
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: units.map((u) => ({
      unitId: u.unitId,
      pilotRef: u.pilotRef,
      side: u.side,
      destroyed: false,
      finalStatus: UnitFinalStatus.Damaged,
      ...(u.ejected && { exitReason: 'ejected' as const }),
      armorRemaining: {},
      internalsRemaining: {},
      destroyedLocations: [],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: {},
      pilotState: {
        conscious: true,
        wounds: 0,
        killed: false,
        finalStatus: PilotFinalStatus.Active,
      },
    })),
    capturedAt: '2026-12-11T09:30:00Z',
  };
}

describe('the Automatic Awards switch', () => {
  it('tells the day report who earned what, once, and not on a replay or the next month', () => {
    seed([record(1)]);
    const first = playDay(campaign());
    expect(held()).toContain('recruit');
    expect(
      first.events
        .filter((e) => e.type === 'personnel_news')
        .map((e) => e.description),
    ).toContain('Ada earned the Recruit.');
    const after = held();

    const replayed = playDay(campaign());
    const nextMonth = playDay(first.campaign, '3025-08-01T00:00:00Z');

    expect(held()).toEqual(after);
    for (const day of [replayed, nextMonth]) {
      expect(day.events.filter((e) => e.type === 'award_granted')).toEqual([]);
    }
  });

  it.each([false, undefined])('gives nothing when it is %s', (value) => {
    seed([record(1)]);
    playDay(campaign({ automaticAwards: value }));
    expect(held()).toEqual([]);
  });
});

describe('awards judged from battle records', () => {
  it('counts only battles of this campaign fought since the hire', () => {
    expect(
      monthly([record(1), record(20, { campaignId: 'another' }), record(2)], {
        hireDate: new Date('3025-06-15T00:00:00Z'),
      }),
    ).not.toContain('recruit');
  });

  it('service: ten games make a Regular', () => {
    const nine = Array.from({ length: 9 }, (_, i) => record(i + 1));
    expect(monthly(nine)).not.toContain('regular');
    expect(monthly([...nine, record(10)])).toContain('regular');
  });

  it('survival: an ejection breaks the run, and coming back earns Phoenix', () => {
    const run = [1, 2, 3, 4, 5].map((n) => record(n));
    expect(monthly(run)).toContain('veteran');
    const ejected = run.map((r, i) =>
      i === 2 ? { ...r, ejected: true as const } : r,
    );
    const awards = monthly(ejected);
    expect(awards).not.toContain('veteran');
    expect(awards).toContain('phoenix');
    expect(monthly([record(1), record(2, { ejected: true })])).not.toContain(
      'phoenix',
    );
  });

  it('scenario kills and combat: the best single battle counts, not the total', () => {
    const spread = [
      record(1, { kills: 2, damageDealt: 60 }),
      record(2, { kills: 2, damageDealt: 60 }),
    ];
    expect(monthly(spread)).not.toContain('one-man-army');
    expect(monthly(spread)).not.toContain('devastator');
    const one = monthly([record(1, { kills: 3, damageDealt: 100 })]);
    expect(one).toContain('one-man-army');
    expect(one).toContain('devastator');
    expect(one).not.toContain('annihilator');
  });

  it('special: a real battle records the odds and the last one standing', () => {
    seed();
    applyPostBattle(
      battle('outnumbered', { enemies: 2 }),
      campaign(),
      campaignDayStores,
    );
    expect(held()).toContain('against-all-odds');
    expect(held()).not.toContain('last-mech-standing');

    seed();
    applyPostBattle(
      battle('alone', { team: 2, enemies: 1, ejects: [1] }),
      campaign(),
      campaignDayStores,
    );
    expect(held()).toContain('last-mech-standing');
    expect(held()).not.toContain('against-all-odds');
  });

  it('a real battle the pilot ejected from earns no Survivor', () => {
    seed();
    applyPostBattle(
      battle('bail', { ejects: [0] }),
      campaign(),
      campaignDayStores,
    );
    expect(usePilotStore.getState().pilots[0].battleRecords?.[0]).toMatchObject(
      { survived: true, ejected: true },
    );
    expect(held()).not.toContain('survivor');
  });
});
