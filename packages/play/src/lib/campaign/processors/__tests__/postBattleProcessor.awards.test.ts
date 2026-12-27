/**
 * An applied campaign battle grants the awards it qualifies for, after its
 * commit point, for the categories a battle can move: `post_scenario` for a
 * scenario battle, else `post_mission`. A co-op guest grants nothing. The day
 * pipeline saves nothing itself; outside it the grant is saved at once.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot';

import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { withIdentityManifest } from '../../__tests__/identityBattleUnitManifest';
import { applyOutcomePrestige } from '../../prestige/applyOutcomePrestige';
import { createAutoAwardsProcessor } from '../autoAwardsProcessor';
import {
  applyPostBattle,
  createPostBattleProcessor,
  type ICampaignWithBattleState,
} from '../postBattleProcessor';
import {
  battleCampaign,
  battleDelta,
  battleReportRow,
  newRosterEntry,
  newVaultPilot,
  seedBattleStores,
} from './postBattleFixtures.test-helpers';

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
  return battleCampaign({
    name: 'Awards Co.',
    options: {
      ...createDefaultCampaignOptions(),
      automaticAwards: true,
      autoAwardConfig: createDefaultAutoAwardConfig(),
    },
    ...overrides,
  });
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
        battleReportRow(f.unitId, f.side ?? GameSide.Player, f.kills, 10, 5),
      ),
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: fighters.map((f) =>
      battleDelta(f.unitId, f.side ?? GameSide.Player, f.pilotRef),
    ),
    capturedAt: '2026-12-11T09:30:00Z',
  });
}

let saves: jest.Mock;

function seed(
  roster: readonly ICampaignRosterEntry[] = [
    newRosterEntry(VAULT),
    newRosterEntry(NPC),
  ],
  vault: readonly IPilot[] = [newVaultPilot(VAULT)],
): void {
  saves = seedBattleStores(roster, vault);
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
        newRosterEntry(VAULT),
        newRosterEntry(NPC),
        newRosterEntry(BENCH, {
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
      [newVaultPilot(VAULT), newVaultPilot(BENCH)],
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
    seed([newRosterEntry(BENCH, { campaignKills: 1 })], [newVaultPilot(BENCH)]);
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
      pilots: [newRosterEntry(VAULT), newRosterEntry(NPC)],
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
    ).toEqual(BATTLE_GRANTS.map((id) => [id, 1]));
  });

  it('a throwing apply grants nothing, even to a pilot already qualified, and its retry grants', () => {
    // One kill from before, never granted (the monthly tick has not run).
    seed([newRosterEntry(VAULT, { campaignKills: 1 }), newRosterEntry(NPC)]);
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
        newRosterEntry(VAULT, {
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
        newRosterEntry(NPC),
      ],
      [newVaultPilot(VAULT, { skills: { gunnery: 2, piloting: 2 } })],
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
});

describe('PR3b: bestAwardOnly holds post-battle (G8)', () => {
  it('a battle taking the pilot from 3 to 5 kills grants only Ace among the kill awards', () => {
    seed([newRosterEntry(VAULT, { campaignKills: 3 }), newRosterEntry(NPC)]);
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
      [newRosterEntry(VAULT), newRosterEntry(GUEST_DEPLOYED)],
      [newVaultPilot(VAULT), newVaultPilot(GUEST_DEPLOYED)],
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
