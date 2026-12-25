/**
 * Row 2.3.86 (2.3.13 PR3b): an applied campaign battle grants the awards it
 * qualifies for, from `applyOutcome` after its commit point (D-5), on every
 * apply path. The grant is scoped to the categories a battle can move
 * (P3(b)); the trigger is `post_scenario` for a scenario battle and
 * `post_mission` otherwise. Inside the day pipeline nothing is saved (the
 * store saves once the day stands); outside it the grant is saved at once. A
 * co-op guest grants nothing (P4(a)).
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot';
import type { IUnitReport } from '@/utils/gameplay/postBattleReport';

import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { withIdentityManifest } from '../../__tests__/identityBattleUnitManifest';
import { applyOutcomePrestige } from '../../prestige/applyOutcomePrestige';
import * as autoAwardsModule from '../autoAwardsProcessor';
import { createAutoAwardsProcessor } from '../autoAwardsProcessor';
import {
  applyPostBattle,
  createPostBattleProcessor,
  type ICampaignWithBattleState,
} from '../postBattleProcessor';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);
const autoAwardsProcessor = createAutoAwardsProcessor(campaignDayStores);

jest.mock('../../prestige/applyOutcomePrestige', () => {
  const actual = jest.requireActual(
    '../../prestige/applyOutcomePrestige',
  ) as typeof import('../../prestige/applyOutcomePrestige');
  return {
    __esModule: true,
    applyOutcomePrestige: jest.fn(actual.applyOutcomePrestige),
  };
});

const prestigeMock = applyOutcomePrestige as jest.MockedFunction<
  typeof applyOutcomePrestige
>;

const CAMPAIGN_DATE = new Date('3025-06-15T00:00:00Z');
const FIRST_OF_JULY = new Date('3025-07-01T00:00:00Z');
/** What one won battle with a kill earns a new pilot. */
const BATTLE_GRANTS = [
  'campaign-initiate',
  'first-blood',
  'recruit',
  'survivor',
];

const VAULT = 'pilot-vault';
const NPC = 'pilot-npc';

function campaign(
  overrides: Partial<ICampaignWithBattleState> = {},
): ICampaignWithBattleState {
  return {
    id: 'camp-1',
    name: 'Awards Co.',
    currentDate: CAMPAIGN_DATE,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    shoppingList: { items: [] },
    options: {
      ...createDefaultCampaignOptions(),
      automaticAwards: true,
      autoAwardConfig: createDefaultAutoAwardConfig(),
    },
    campaignType: CampaignType.MERCENARY,
    createdAt: '3024-12-01T00:00:00Z',
    updatedAt: '3025-06-14T00:00:00Z',
    unitCombatStates: {},
    ...overrides,
  };
}

function delta(unitId: string, side: GameSide, pilotRef: string) {
  return {
    unitId,
    pilotRef,
    side,
    destroyed: false,
    finalStatus: UnitFinalStatus.Damaged,
    armorRemaining: { CT: 20 },
    internalsRemaining: { CT: 10 },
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
  } satisfies IUnitCombatDelta;
}

function unitReport(unitId: string, side: GameSide, kills: number) {
  return {
    unitId,
    side,
    designation: unitId,
    damageDealt: 10,
    damageReceived: 5,
    kills,
    heatProblems: 0,
    physicalAttacks: 0,
    xpPending: true,
  } satisfies IUnitReport;
}

interface IFighter {
  readonly unitId: string;
  readonly pilotRef: string;
  readonly kills: number;
  readonly side?: GameSide;
}

/** A battle won by the player; each fighter scores its kills. */
function outcome(
  matchId: string,
  {
    scenarioId = null as string | null,
    fighters = [
      { unitId: 'unit-vault', pilotRef: VAULT, kills: 2 },
      { unitId: 'unit-npc', pilotRef: NPC, kills: 1 },
      {
        unitId: 'unit-opp',
        pilotRef: 'pilot-opp',
        kills: 0,
        side: GameSide.Opponent,
      },
    ] as readonly IFighter[],
  } = {},
): ICombatOutcome {
  return withIdentityManifest({
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: 'contract-7',
    scenarioId,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 5,
      units: fighters.map((f) =>
        unitReport(f.unitId, f.side ?? GameSide.Player, f.kills),
      ),
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: fighters.map((f) =>
      delta(f.unitId, f.side ?? GameSide.Player, f.pilotRef),
    ),
    capturedAt: '2026-12-11T09:30:00Z',
  });
}

function rosterEntry(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: pilotId,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    // Hired this year: no time award qualifies unless a test says so.
    hireDate: new Date('3025-01-01'),
    injuries: [],
    ...overrides,
  };
}

function vaultPilot(id: string, overrides: Partial<IPilot> = {}): IPilot {
  return {
    id,
    name: id,
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    awards: [],
    battleRecords: [],
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
    ...overrides,
  };
}

let saves: jest.Mock;

function seed(
  roster: readonly ICampaignRosterEntry[] = [
    rosterEntry(VAULT),
    rosterEntry(NPC),
  ],
  vault: readonly IPilot[] = [vaultPilot(VAULT)],
): void {
  useCampaignRosterStore.setState({
    campaignId: 'camp-1',
    units: [],
    pilots: [...roster],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  saves = jest.fn(() => Promise.resolve(true));
  usePilotStore.setState({
    pilots: [...vault],
    vaultLoaded: true,
    savePilotAwards: saves,
  });
}

const awards = (pilotId = VAULT) =>
  usePilotStore.getState().pilots.find((p) => p.id === pilotId)?.awards ?? [];

const awardIds = (pilotId = VAULT) =>
  awards(pilotId)
    .map((a) => a.awardId)
    .sort();

const grantEvents = (events: readonly { type: string; data?: unknown }[]) =>
  events
    .filter((e) => e.type === 'award_granted')
    .map((e) => e.data as Record<string, unknown>);

const savePilotAwards = usePilotStore.getState().savePilotAwards;

afterEach(() => {
  prestigeMock.mockClear();
  useCampaignRosterStore.setState({ campaignId: null, units: [], pilots: [] });
  usePilotStore.setState({ pilots: [], savePilotAwards });
});

describe('PR3b: applyOutcome grants the awards an applied battle earns', () => {
  beforeEach(() => seed());

  it('the day pipeline grants First Blood and Campaign Initiate at the campaign date, emits award_granted, and saves nothing', () => {
    const result = postBattleProcessor.process(
      campaign({ pendingBattleOutcomes: [outcome('match-1')] }),
      CAMPAIGN_DATE,
    );

    expect(awardIds()).toEqual(BATTLE_GRANTS);
    for (const award of awards()) {
      expect(award).toEqual({
        awardId: award.awardId,
        earnedAt: CAMPAIGN_DATE.toISOString(),
        context: { campaignId: 'camp-1', matchIds: ['match-1'] },
        timesEarned: 1,
      });
    }
    expect(
      grantEvents(result.events)
        .map((d) => [d.personId, d.awardId, d.category, d.trigger])
        .sort(),
    ).toEqual([
      [VAULT, 'campaign-initiate', 'scenario', 'post_mission'],
      [VAULT, 'first-blood', 'kill', 'post_mission'],
      [VAULT, 'recruit', 'service', 'post_mission'],
      [VAULT, 'survivor', 'survival', 'post_mission'],
    ]);
    expect(saves).not.toHaveBeenCalled();
  });

  it('a scenario battle grants under post_scenario; a contract battle under post_mission', () => {
    const scenario = postBattleProcessor.process(
      campaign({
        pendingBattleOutcomes: [
          outcome('match-scn', { scenarioId: 'scenario-3' }),
        ],
      }),
      CAMPAIGN_DATE,
    );
    expect(new Set(grantEvents(scenario.events).map((d) => d.trigger))).toEqual(
      new Set(['post_scenario']),
    );

    seed();
    const mission = postBattleProcessor.process(
      campaign({ pendingBattleOutcomes: [outcome('match-msn')] }),
      CAMPAIGN_DATE,
    );
    expect(new Set(grantEvents(mission.events).map((d) => d.trigger))).toEqual(
      new Set(['post_mission']),
    );
  });

  it('applyPostBattle (review page, retry) saves the grant at once, one save per pilot', () => {
    const result = applyPostBattle(
      outcome('match-1'),
      campaign(),
      campaignDayStores,
    );
    expect(awardIds()).toEqual(BATTLE_GRANTS);
    expect(grantEvents(result.events)).toHaveLength(BATTLE_GRANTS.length);
    expect(saves.mock.calls).toEqual([[VAULT]]);
  });

  it('a roster pilot who sat the battle out is not granted at battle end; the next monthly tick grants it', () => {
    const BENCH = 'pilot-bench';
    seed(
      [
        rosterEntry(VAULT),
        rosterEntry(NPC),
        rosterEntry(BENCH, {
          injuries: [
            {
              id: 'inj-bench',
              type: 'Burn',
              location: 'Left Arm',
              severity: 1,
              daysToHeal: 3,
              permanent: false,
              acquired: new Date('3025-06-01T00:00:00Z'),
            },
          ],
        }),
      ],
      [vaultPilot(VAULT), vaultPilot(BENCH)],
    );
    const battle = applyPostBattle(
      outcome('match-1'),
      campaign(),
      campaignDayStores,
    );
    expect(awardIds(BENCH)).toEqual([]);
    expect(grantEvents(battle.events).map((d) => d.personId)).not.toContain(
      BENCH,
    );
    expect(awardIds()).toEqual(BATTLE_GRANTS);
    expect(saves.mock.calls).toEqual([[VAULT]]);

    const monthly = autoAwardsProcessor.process(
      campaign({ currentDate: FIRST_OF_JULY }),
      FIRST_OF_JULY,
    );
    expect(awardIds(BENCH)).toEqual(['purple-heart']);
    expect(
      grantEvents(monthly.events)
        .filter((d) => d.personId === BENCH)
        .map((d) => d.awardId),
    ).toEqual(['purple-heart']);
  });

  it('a battle no roster pilot fought grants nothing, even to a benched pilot already qualified', () => {
    const BENCH = 'pilot-bench';
    // One kill from before, never granted (the monthly tick has not run).
    seed([rosterEntry(BENCH, { campaignKills: 1 })], [vaultPilot(BENCH)]);
    const result = applyPostBattle(
      outcome('match-empty', {
        fighters: [{ unitId: 'unit-x', pilotRef: 'not-on-roster', kills: 1 }],
      }),
      campaign(),
      campaignDayStores,
    );

    expect(result.summary.pilotsUpdated).toEqual([]);
    expect(awardIds(BENCH)).toEqual([]);
    expect(grantEvents(result.events)).toEqual([]);
    expect(saves).not.toHaveBeenCalled();
  });

  it('a re-apply after the ledger lost the matchId grants nothing again (timesEarned stays 1)', () => {
    applyPostBattle(outcome('match-1'), campaign(), campaignDayStores);
    // The campaign save never landed: the roster and ledger start over, the
    // vault kept the grant.
    useCampaignRosterStore.setState({
      pilots: [rosterEntry(VAULT), rosterEntry(NPC)],
    });
    const again = applyPostBattle(
      outcome('match-1'),
      campaign(),
      campaignDayStores,
    );

    expect(grantEvents(again.events)).toEqual([]);
    expect(
      awards()
        .map((a) => [a.awardId, a.timesEarned])
        .sort(),
    ).toEqual([
      ['campaign-initiate', 1],
      ['first-blood', 1],
      ['recruit', 1],
      ['survivor', 1],
    ]);
  });

  it('a throwing apply grants nothing, even to a pilot already qualified, and its retry grants', () => {
    // One kill from before, never granted (the monthly tick has not run).
    seed([rosterEntry(VAULT, { campaignKills: 1 }), rosterEntry(NPC)]);
    prestigeMock.mockImplementationOnce(() => {
      throw new Error('induced mid-apply failure');
    });
    const failed = postBattleProcessor.process(
      campaign({ pendingBattleOutcomes: [outcome('match-throw')] }),
      CAMPAIGN_DATE,
    );
    expect(awards()).toEqual([]);
    expect(grantEvents(failed.events)).toEqual([]);

    postBattleProcessor.process(failed.campaign, CAMPAIGN_DATE);
    expect(awardIds()).toEqual([...BATTLE_GRANTS, 'warrior']);
  });
});

describe('PR3b: P3(b) scoping on the apply paths (G5)', () => {
  /** Qualifies for TIME, SKILL and RANK before the battle, and INJURY. */
  function seedVeteran(): void {
    seed(
      [
        rosterEntry(VAULT, {
          hireDate: new Date('3020-01-01'),
          rankIndex: 9,
          injuries: [
            {
              id: 'inj-1',
              type: 'Burn',
              location: 'Left Arm',
              severity: 1,
              daysToHeal: 3,
              permanent: false,
              acquired: new Date('3025-06-01T00:00:00Z'),
            },
          ],
        }),
        rosterEntry(NPC),
      ],
      [vaultPilot(VAULT, { skills: { gunnery: 2, piloting: 2 } })],
    );
  }

  it('a post-battle grant carries no TIME, SKILL or RANK award; the next monthly tick still grants them', () => {
    seedVeteran();
    const battle = postBattleProcessor.process(
      campaign({ pendingBattleOutcomes: [outcome('match-vet')] }),
      CAMPAIGN_DATE,
    );
    expect(
      [...new Set(grantEvents(battle.events).map((d) => d.category))].sort(),
    ).toEqual(['injury', 'kill', 'scenario', 'service', 'survival']);
    expect(awardIds()).toEqual([
      'campaign-initiate',
      'first-blood',
      'purple-heart',
      'recruit',
      'survivor',
    ]);

    const monthly = autoAwardsProcessor.process(
      campaign({ currentDate: FIRST_OF_JULY }),
      FIRST_OF_JULY,
    );
    expect(
      [...new Set(grantEvents(monthly.events).map((d) => d.category))].sort(),
    ).toEqual(['rank', 'skill', 'time']);
    expect(awardIds()).toEqual(
      expect.arrayContaining([
        'one-year-service',
        'five-year-service',
        'expert-marksman',
        'officer-commission',
        'command-rank',
      ]),
    );
  });

  it('applyPostBattle is scoped the same way', () => {
    seedVeteran();
    const result = applyPostBattle(
      outcome('match-vet'),
      campaign(),
      campaignDayStores,
    );
    expect(
      [...new Set(grantEvents(result.events).map((d) => d.category))].sort(),
    ).toEqual(['injury', 'kill', 'scenario', 'service', 'survival']);
  });
});

describe('PR3b: bestAwardOnly holds post-battle (G8)', () => {
  it('a battle taking the pilot from 3 to 5 kills grants only Ace among the kill awards', () => {
    seed([rosterEntry(VAULT, { campaignKills: 3 }), rosterEntry(NPC)]);
    const best = campaign({
      options: {
        ...createDefaultCampaignOptions(),
        automaticAwards: true,
        autoAwardConfig: {
          ...createDefaultAutoAwardConfig(),
          bestAwardOnly: true,
        },
      },
    });
    applyPostBattle(outcome('match-ace'), best, campaignDayStores);
    expect(awardIds()).toEqual([
      'ace',
      'campaign-initiate',
      'recruit',
      'survivor',
    ]);
  });
});

describe('PR3b: a co-op guest grants nothing (G7, P4(a))', () => {
  beforeEach(() => seed());

  const guest = (overrides: Partial<ICampaignWithBattleState> = {}) =>
    campaign({
      coopSession: createGuestCoopSession('host-match', 'ROOM-G'),
      ...overrides,
    });

  it('applyPostBattle on a guest grants and saves nothing', () => {
    const result = applyPostBattle(
      outcome('match-guest'),
      guest(),
      campaignDayStores,
    );
    expect(awards()).toEqual([]);
    expect(grantEvents(result.events)).toEqual([]);
    expect(saves).not.toHaveBeenCalled();
  });

  it('the pipeline on a guest grants nothing', () => {
    const result = postBattleProcessor.process(
      guest({ pendingBattleOutcomes: [outcome('match-guest')] }),
      CAMPAIGN_DATE,
    );
    expect(awards()).toEqual([]);
    expect(grantEvents(result.events)).toEqual([]);
  });

  it('a co-op host grants', () => {
    applyPostBattle(
      outcome('match-host'),
      campaign({ coopSession: createHostCoopSession('ROOM-H', 'host-match') }),
      campaignDayStores,
    );
    expect(awardIds()).toEqual(BATTLE_GRANTS);
  });
});

describe('PR3b P4 probe: does a guest-contributed pilot resolve on the host?', () => {
  // A co-op launch builds one encounter from the shared campaign: both
  // players' forces are forces of the host campaign, and each unit's
  // pilotRef is the campaign roster projection's pilotId
  // (campaignOwnedForceMaterialization.ts unitsForForce). So a pilot a guest
  // deploys is a host roster pilot; the host resolves it in its roster and
  // its vault like any other. A pilot only the guest's own vault holds never
  // reaches a host outcome through the launch; if one did, it would resolve
  // to no roster entry and get nothing.
  const GUEST_DEPLOYED = 'pilot-guest-deployed';
  const GUEST_VAULT_ONLY = 'pilot-guest-vault-only';

  it('the host grants the guest-deployed roster pilot; a guest-vault-only ref resolves to nothing', () => {
    seed(
      [rosterEntry(VAULT), rosterEntry(GUEST_DEPLOYED)],
      [vaultPilot(VAULT), vaultPilot(GUEST_DEPLOYED)],
    );
    const host = campaign({
      coopSession: createHostCoopSession('ROOM-H', 'host-match'),
    });
    const result = applyPostBattle(
      outcome('match-coop', {
        fighters: [
          { unitId: 'unit-host', pilotRef: VAULT, kills: 1 },
          { unitId: 'unit-guest', pilotRef: GUEST_DEPLOYED, kills: 1 },
          { unitId: 'unit-stray', pilotRef: GUEST_VAULT_ONLY, kills: 4 },
        ],
      }),
      host,
      campaignDayStores,
    );

    expect(result.summary.errors).toEqual([]);
    expect(awardIds(VAULT)).toEqual(BATTLE_GRANTS);
    expect(awardIds(GUEST_DEPLOYED)).toEqual(BATTLE_GRANTS);
    expect(
      grantEvents(result.events).some((d) => d.personId === GUEST_VAULT_ONLY),
    ).toBe(false);
    expect(
      usePilotStore
        .getState()
        .pilots.map((p) => p.id)
        .sort(),
    ).toEqual([GUEST_DEPLOYED, VAULT].sort());
    expect(saves.mock.calls.map(([id]) => id).sort()).toEqual(
      [GUEST_DEPLOYED, VAULT].sort(),
    );
  });
});

describe('PR3b: one way to grant post-battle', () => {
  it('autoAwardsProcessor no longer exports processPostMissionAwards / processPostScenarioAwards', () => {
    expect(Object.keys(autoAwardsModule)).not.toEqual(
      expect.arrayContaining(['processPostMissionAwards']),
    );
    expect(Object.keys(autoAwardsModule)).not.toEqual(
      expect.arrayContaining(['processPostScenarioAwards']),
    );
  });
});
