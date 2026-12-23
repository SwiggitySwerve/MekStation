/**
 * Applying a campaign battle outcome writes one career record per vault pilot
 * it resolves (`IPilot.battleRecords`, row 2.3.13 PR3a, ruling P5), from the
 * same `applyOutcome` step that moves the roster's per-campaign counters
 * (`campaignKills` / `campaignMissions`). Records are keyed by matchId, so a
 * re-apply adds none; a co-op guest mirror writes none (2.3.68 W2.3).
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IPilot, IPilotBattleRecord } from '@/types/pilot';
import type { IUnitReport } from '@/utils/gameplay/postBattleReport';

import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { resetPilotRequestsForTests } from '@/stores/usePilotStore.api';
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

import { withIdentityManifest } from '../../__tests__/identityBattleUnitManifest';
import { applyOutcomePrestige } from '../../prestige/applyOutcomePrestige';
import {
  applyPostBattle,
  createPostBattleProcessor,
  type ICampaignWithBattleState,
} from '../postBattleProcessor';

const postBattleProcessor = createPostBattleProcessor(campaignDayStores);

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
const VAULT = 'pilot-vault';
const NPC = 'pilot-npc';

function campaign(
  overrides: Partial<ICampaignWithBattleState> = {},
): ICampaignWithBattleState {
  return {
    id: 'camp-1',
    name: 'Records Co.',
    currentDate: CAMPAIGN_DATE,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    shoppingList: { items: [] },
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: '3024-12-01T00:00:00Z',
    updatedAt: '3025-06-14T00:00:00Z',
    unitCombatStates: {},
    ...overrides,
  };
}

function delta(
  unitId: string,
  side: GameSide,
  pilotRef?: string,
  pilotState: Partial<IUnitCombatDelta['pilotState']> = {},
): IUnitCombatDelta {
  return {
    unitId,
    ...(pilotRef ? { pilotRef } : {}),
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
      ...pilotState,
    },
  };
}

function unitReport(
  unitId: string,
  side: GameSide,
  kills: number,
  damageDealt: number,
  damageReceived: number,
): IUnitReport {
  return {
    unitId,
    side,
    designation: unitId,
    damageDealt,
    damageReceived,
    kills,
    heatProblems: 0,
    physicalAttacks: 0,
    xpPending: true,
  };
}

/** The vault pilot, an NPC roster pilot and an opponent fought this battle. */
function outcome(
  matchId: string,
  pilotState: Partial<IUnitCombatDelta['pilotState']> = {},
  { winner = GameSide.Player as GameSide | 'draw', vaultKills = 2 } = {},
): ICombatOutcome {
  return withIdentityManifest({
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: 'contract-7',
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId,
      winner,
      reason: 'destruction',
      turnCount: 5,
      units: [
        unitReport('unit-vault', GameSide.Player, vaultKills, 48, 9),
        unitReport('unit-npc', GameSide.Player, 1, 20, 4),
        unitReport('unit-opp', GameSide.Opponent, 0, 13, 68),
      ],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [
      delta('unit-vault', GameSide.Player, VAULT, pilotState),
      delta('unit-npc', GameSide.Player, NPC),
      delta('unit-opp', GameSide.Opponent, 'pilot-opp'),
    ],
    capturedAt: '2026-12-11T09:30:00Z',
  });
}

function rosterEntry(pilotId: string): ICampaignRosterEntry {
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
    hireDate: new Date('3025-01-01'),
    injuries: [],
  };
}

function vaultPilot(): IPilot {
  return {
    id: VAULT,
    name: 'Vault Pilot',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    awards: [],
    battleRecords: [],
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
  };
}

let saves: jest.Mock;

function seed(): void {
  useCampaignRosterStore.setState({
    campaignId: 'camp-1',
    units: [],
    pilots: [rosterEntry(VAULT), rosterEntry(NPC)],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  saves = jest.fn(() => Promise.resolve(true));
  usePilotStore.setState({ pilots: [vaultPilot()], savePilotAwards: saves });
}

const records = (): readonly IPilotBattleRecord[] =>
  usePilotStore.getState().pilots.find((p) => p.id === VAULT)?.battleRecords ??
  [];

const roster = (pilotId: string): ICampaignRosterEntry =>
  useCampaignRosterStore.getState().pilots.find((p) => p.pilotId === pilotId)!;

const savePilotAwards = usePilotStore.getState().savePilotAwards;

afterEach(() => {
  prestigeMock.mockClear();
  useCampaignRosterStore.setState({ campaignId: null, units: [], pilots: [] });
  usePilotStore.setState({ pilots: [], savePilotAwards });
  resetPilotRequestsForTests();
});

describe('applyOutcome writes one battle record per vault pilot (T3)', () => {
  beforeEach(seed);

  it('records the vault pilot from the outcome and the campaign date; the NPC and the opponent get none', () => {
    postBattleProcessor.process(
      campaign({ pendingBattleOutcomes: [outcome('match-1')] }),
      CAMPAIGN_DATE,
    );

    expect(records()).toEqual([
      {
        matchId: 'match-1',
        campaignId: 'camp-1',
        contractId: 'contract-7',
        scenarioId: null,
        appliedOn: CAMPAIGN_DATE.toISOString(),
        kills: 2,
        damageDealt: 48,
        damageReceived: 9,
        survived: true,
        result: 'victory',
      },
    ]);
    expect(usePilotStore.getState().pilots).toHaveLength(1);
  });

  it('records a killed pilot as not surviving', () => {
    postBattleProcessor.process(
      campaign({
        pendingBattleOutcomes: [
          outcome('match-kia', {
            killed: true,
            finalStatus: PilotFinalStatus.KIA,
          }),
        ],
      }),
      CAMPAIGN_DATE,
    );
    expect(records().map((r) => r.survived)).toEqual([false]);
  });

  it('records a KIA pilot as not surviving even without the killed flag', () => {
    applyPostBattle(
      outcome('match-kia-status', { finalStatus: PilotFinalStatus.KIA }),
      campaign(),
      campaignDayStores,
    );
    expect(records().map((r) => r.survived)).toEqual([false]);
  });

  it('records a draw as a draw, and a loss as a defeat', () => {
    applyPostBattle(
      outcome('match-draw', {}, { winner: 'draw' }),
      campaign(),
      campaignDayStores,
    );
    applyPostBattle(
      outcome('match-loss', {}, { winner: GameSide.Opponent }),
      campaign(),
      campaignDayStores,
    );
    expect(records().map((r) => [r.matchId, r.result])).toEqual([
      ['match-draw', 'draw'],
      ['match-loss', 'defeat'],
    ]);
  });

  it('records negative report kills as zero, like the roster tally', () => {
    applyPostBattle(
      outcome('match-neg', {}, { vaultKills: -3 }),
      campaign(),
      campaignDayStores,
    );
    expect(records().map((r) => r.kills)).toEqual([0]);
    expect(roster(VAULT).campaignKills).toBe(0);
  });

  it('a re-apply of the same matchId adds no record, even past the processed ledger', () => {
    const first = applyPostBattle(
      outcome('match-1'),
      campaign(),
      campaignDayStores,
    );
    expect(records()).toHaveLength(1);

    applyPostBattle(outcome('match-1'), first.campaign, campaignDayStores);
    // A campaign save that never landed: the ledger lost the matchId, the
    // vault kept the record.
    applyPostBattle(outcome('match-1'), campaign(), campaignDayStores);

    expect(records().map((r) => r.matchId)).toEqual(['match-1']);
  });

  it('a throwing apply writes no record, and its retry writes one', () => {
    prestigeMock.mockImplementationOnce(() => {
      throw new Error('induced mid-apply failure');
    });
    const failed = postBattleProcessor.process(
      campaign({ pendingBattleOutcomes: [outcome('match-throw')] }),
      CAMPAIGN_DATE,
    );
    expect(records()).toEqual([]);

    postBattleProcessor.process(failed.campaign, CAMPAIGN_DATE);
    expect(records().map((r) => r.matchId)).toEqual(['match-throw']);
  });

  it('the pipeline names the recorded pilot on its event and sends no save', () => {
    const result = postBattleProcessor.process(
      campaign({ pendingBattleOutcomes: [outcome('match-1')] }),
      CAMPAIGN_DATE,
    );
    expect(saves).not.toHaveBeenCalled();
    const applied = result.events.find((e) => e.type === 'post_battle_applied');
    expect(applied?.data?.battleRecordPilotIds).toEqual([VAULT]);
  });

  it('applyPostBattle (review page, retry) saves the record at once', () => {
    applyPostBattle(outcome('match-1'), campaign(), campaignDayStores);
    expect(saves.mock.calls).toEqual([[VAULT]]);
  });
});

describe('invariant 1: one applied outcome moves both owners by exactly one', () => {
  beforeEach(seed);

  it.each([
    [
      'the day pipeline',
      (o: ICombatOutcome) =>
        postBattleProcessor.process(
          campaign({ pendingBattleOutcomes: [o] }),
          CAMPAIGN_DATE,
        ),
    ],
    [
      'applyPostBattle (review page and retry)',
      (o: ICombatOutcome) => applyPostBattle(o, campaign(), campaignDayStores),
    ],
  ])('%s', (_path, apply) => {
    expect(roster(VAULT).campaignMissions).toBe(0);
    expect(records()).toHaveLength(0);

    apply(outcome('match-one'));

    expect(roster(VAULT).campaignMissions).toBe(1);
    expect(roster(VAULT).campaignKills).toBe(2);
    expect(records()).toHaveLength(1);
    expect(records()[0].kills).toBe(roster(VAULT).campaignKills);
  });
});

describe('a co-op guest mirror writes no vault record (T9, 2.3.68 W2.3)', () => {
  beforeEach(seed);

  const guest = (overrides: Partial<ICampaignWithBattleState> = {}) =>
    campaign({
      coopSession: createGuestCoopSession('host-match', 'ROOM-G'),
      ...overrides,
    });

  it('applyPostBattle on a guest writes and saves no record', () => {
    applyPostBattle(outcome('match-guest'), guest(), campaignDayStores);
    expect(records()).toEqual([]);
    expect(saves).not.toHaveBeenCalled();
  });

  it('the pipeline on a guest writes no record', () => {
    const result = postBattleProcessor.process(
      guest({ pendingBattleOutcomes: [outcome('match-guest')] }),
      CAMPAIGN_DATE,
    );
    expect(records()).toEqual([]);
    const applied = result.events.find((e) => e.type === 'post_battle_applied');
    expect(applied?.data?.battleRecordPilotIds).toEqual([]);
  });

  it('a co-op host still writes the record', () => {
    applyPostBattle(
      outcome('match-host'),
      campaign({ coopSession: createHostCoopSession('ROOM-H', 'host-match') }),
      campaignDayStores,
    );
    expect(records().map((r) => r.matchId)).toEqual(['match-host']);
  });
});

describe('F1: an empty vault that no load has filled refuses the apply (review round 2)', () => {
  beforeEach(() => {
    seed();
    // A campaign page opened fresh: the pilot store is not persisted.
    usePilotStore.setState({ pilots: [] });
  });

  it('the day pipeline keeps the outcome queued with its error; nothing moves', () => {
    const result = postBattleProcessor.process(
      campaign({ pendingBattleOutcomes: [outcome('match-unloaded')] }),
      CAMPAIGN_DATE,
    );
    const queued = (result.campaign as ICampaignWithBattleState)
      .pendingBattleOutcomes;
    expect(queued?.map((o) => o.matchId)).toEqual(['match-unloaded']);
    const failed = result.events.find(
      (e) => e.type === 'post_battle_apply_failed',
    );
    expect(String(failed?.data?.error)).toMatch(/pilot vault/i);
    expect(roster(VAULT).campaignMissions).toBe(0);
    expect(roster(NPC).campaignMissions).toBe(0);
    usePilotStore.setState({ pilots: [vaultPilot()] });
    expect(records()).toEqual([]);
  });

  it('applyPostBattle throws before the commit point and sends no save', () => {
    expect(() =>
      applyPostBattle(outcome('match-unloaded'), campaign(), campaignDayStores),
    ).toThrow(/pilot vault/i);
    expect(roster(VAULT).campaignMissions).toBe(0);
    expect(saves).not.toHaveBeenCalled();
  });

  it('a co-op guest is not refused: it writes no record either way', () => {
    applyPostBattle(
      outcome('match-guest-unloaded'),
      campaign({ coopSession: createGuestCoopSession('host-match', 'ROOM-G') }),
      campaignDayStores,
    );
    expect(saves).not.toHaveBeenCalled();
    usePilotStore.setState({ pilots: [vaultPilot()] });
    expect(records()).toEqual([]);
  });
});
