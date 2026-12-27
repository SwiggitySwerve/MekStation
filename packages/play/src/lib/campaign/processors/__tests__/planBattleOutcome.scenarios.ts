/**
 * Representative post-battle inputs shared by the pure planner tests and the
 * legacy-wrapper comparison. Store-free: each scenario carries the roster and
 * vault it expects, and the caller decides whether they reach a store.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IAppliedCombatOutcome,
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot/PilotInterfaces';
import type { IUnitReport } from '@/utils/gameplay/postBattleReport';

import { settledRoster } from '@/lib/campaign/battle/settledRoster';
import { serializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { createContract } from '@/types/campaign/Mission';
import { Money } from '@/types/campaign/Money';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  CombatEndReason,
  COMBAT_OUTCOME_VERSION,
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import type {
  ICampaignWithBattleState,
  planBattleOutcome,
} from '../planBattleOutcome';

import { withIdentityManifest } from '../../__tests__/identityBattleUnitManifest';

export const CAMPAIGN_DATE = new Date('3025-06-15T00:00:00Z');
export const NOW_ISO = '3025-06-20T10:00:00.000Z';

export interface IBattleScenario {
  readonly name: string;
  readonly campaign: ICampaignWithBattleState;
  readonly outcome: ICombatOutcome;
  readonly roster: readonly ICampaignRosterEntry[];
  readonly pilots: readonly IPilot[];
}

export function campaignFixture(
  overrides: Partial<ICampaignWithBattleState> = {},
): ICampaignWithBattleState {
  return {
    id: 'camp-1',
    name: 'Plan Co.',
    currentDate: CAMPAIGN_DATE,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(1000) },
    factionStandings: {},
    shoppingList: { items: [] },
    options: {
      ...createDefaultCampaignOptions(),
      automaticAwards: true,
      autoAwardConfig: createDefaultAutoAwardConfig(),
      scenarioXP: 1,
      killsForXP: 1,
      killXPAward: 2,
    },
    campaignType: CampaignType.MERCENARY,
    createdAt: '3024-12-01T00:00:00Z',
    updatedAt: '3025-06-14T00:00:00Z',
    unitCombatStates: {},
    ...overrides,
  };
}

export function rosterEntry(
  pilotId: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: `Pilot ${pilotId}`,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 3,
    campaignXpEarned: 3,
    campaignKills: 1,
    campaignMissions: 2,
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    hireDate: new Date('3025-01-01T00:00:00Z'),
    injuries: [],
    ...overrides,
  };
}

export function vaultPilot(id: string): IPilot {
  return {
    id,
    name: `Pilot ${id}`,
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    createdAt: '3025-01-01T00:00:00Z',
    updatedAt: '3025-01-01T00:00:00Z',
  };
}

export function unitDelta(
  unitId: string,
  overrides: Partial<IUnitCombatDelta> = {},
): IUnitCombatDelta {
  return {
    unitId,
    side: GameSide.Player,
    destroyed: false,
    finalStatus: UnitFinalStatus.Damaged,
    armorRemaining: { CT: 20, LT: 15, RT: 15 },
    internalsRemaining: { CT: 10, LT: 8, RT: 8 },
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 4,
    ammoRemaining: { 'srm6-1': 12 },
    pilotState: {
      conscious: true,
      wounds: 0,
      killed: false,
      finalStatus: PilotFinalStatus.Active,
    },
    ...overrides,
  };
}

export function unitReport(
  unitId: string,
  side: GameSide,
  kills: number,
): IUnitReport {
  return {
    unitId,
    side,
    designation: unitId,
    damageDealt: 12,
    damageReceived: 7,
    kills,
    heatProblems: 0,
    physicalAttacks: 0,
    xpPending: true,
  };
}

export function outcomeFixture(
  overrides: Partial<ICombatOutcome> & {
    readonly winner?: GameSide | 'draw';
    readonly units?: readonly IUnitReport[];
  } = {},
): ICombatOutcome {
  const { winner = GameSide.Player, units = [], ...rest } = overrides;
  const matchId = rest.matchId ?? 'match-1';
  return withIdentityManifest({
    version: COMBAT_OUTCOME_VERSION,
    matchId,
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {
      version: 1,
      matchId,
      winner,
      reason: 'destruction',
      turnCount: 5,
      units: [...units],
      mvpUnitId: null,
      log: [],
    },
    unitDeltas: [],
    capturedAt: '3025-06-15T12:00:00Z',
    ...rest,
  });
}

function withoutManifest(outcome: ICombatOutcome): ICombatOutcome {
  const { unitManifest: _absent, ...rest } = outcome as IAppliedCombatOutcome;
  return rest;
}

function activeContract(id: string) {
  return createContract({
    id,
    name: `Contract ${id}`,
    employerId: 'davion',
    targetId: 'liao',
    status: MissionStatus.ACTIVE,
  });
}

/** A running raid for Davion; the faction names are capitalised on purpose. */
export const raidContract = () => ({
  ...createContract({
    id: 'job',
    name: 'Raid',
    employerId: 'Davion',
    targetId: 'Liao',
  }),
  status: MissionStatus.ACTIVE,
});

/** The roster and `unitId` after a plan's pilot patches are settled. */
export function settledAfter(
  units: readonly IRosterUnitProjection[],
  roster: readonly ICampaignRosterEntry[],
  plan: Pick<ReturnType<typeof planBattleOutcome>, 'pilotPatches'>,
  unitId: string,
) {
  return settledRoster(
    {
      campaignId: 'camp-1',
      units: [...units],
      pilots: roster.map(serializeRosterEntry),
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    },
    roster.map((entry) => ({
      ...entry,
      ...plan.pilotPatches.get(entry.pilotId),
    })),
    [unitId],
    { unitCombatStates: {}, unitMaxStates: {} },
  );
}

/** The scenarios the legacy wrapper and the pure planner must agree on. */
export function battleScenarios(): readonly IBattleScenario[] {
  const contract = activeContract('contract-1');
  return [
    {
      name: 'victory with kills, contract fulfilled and a prior unit state',
      campaign: campaignFixture({
        missions: new Map([[contract.id, contract]]),
        unitCombatStates: {
          'unit-A': {
            ...createInitialCombatState({
              unitId: 'unit-A',
              armorPerLocation: { CT: 30, LT: 20, RT: 20, HD: 9 },
              structurePerLocation: { CT: 16, LT: 12, RT: 12, HD: 3 },
              ammoPerBin: { 'srm6-1': 15, 'ml-1': 0 },
            }),
            destroyedComponents: [
              {
                location: 'unknown',
                slot: -1,
                componentType: 'unknown',
                name: 'Medium Laser',
                destroyedAt: 'match-0',
              },
            ],
          },
        },
      }),
      outcome: outcomeFixture({
        contractId: contract.id,
        scenarioId: 'scenario-9',
        endReason: CombatEndReason.ObjectiveMet,
        units: [
          unitReport('unit-A', GameSide.Player, 2),
          unitReport('enemy-1', GameSide.Opponent, 0),
        ],
        unitDeltas: [
          unitDelta('unit-A', {
            pilotRef: 'pilot-1',
            destroyedComponents: ['Medium Laser', 'SRM 6'],
            destroyedLocations: ['LA'],
            pilotState: {
              conscious: true,
              wounds: 2,
              killed: false,
              finalStatus: PilotFinalStatus.Wounded,
            },
          }),
          unitDelta('enemy-1', {
            side: GameSide.Opponent,
            destroyed: true,
            finalStatus: UnitFinalStatus.Destroyed,
          }),
        ],
      }),
      roster: [rosterEntry('pilot-1', { wounds: 2 }), rosterEntry('bench')],
      pilots: [vaultPilot('pilot-1'), vaultPilot('bench')],
    },
    {
      name: 'defeat: ejected unit lost on field, KIA and NPC pilot',
      campaign: campaignFixture(),
      outcome: outcomeFixture({
        matchId: 'match-defeat',
        winner: GameSide.Opponent,
        units: [unitReport('unit-B', GameSide.Player, 1)],
        unitDeltas: [
          unitDelta('unit-B', {
            pilotRef: 'pilot-2',
            exitReason: 'ejected',
            pilotState: {
              conscious: false,
              wounds: 6,
              killed: true,
              finalStatus: PilotFinalStatus.KIA,
            },
          }),
          unitDelta('unit-C', {
            pilotRef: 'npc-3',
            armorRemaining: { CT: Number.NaN, LT: 4 },
            pilotState: {
              conscious: false,
              wounds: 4,
              killed: false,
              finalStatus: PilotFinalStatus.Unconscious,
            },
          }),
        ],
      }),
      roster: [rosterEntry('pilot-2'), rosterEntry('npc-3', { wounds: 1 })],
      pilots: [vaultPilot('pilot-2')],
    },
    {
      name: 'co-op guest mirror writes no vault record and grants nothing',
      campaign: campaignFixture({
        coopSession: createGuestCoopSession('host-match', 'ROOM'),
      }),
      outcome: outcomeFixture({
        matchId: 'match-guest',
        units: [unitReport('unit-A', GameSide.Player, 1)],
        unitDeltas: [unitDelta('unit-A', { pilotRef: 'pilot-1' })],
      }),
      roster: [rosterEntry('pilot-1')],
      pilots: [vaultPilot('pilot-1')],
    },
    {
      name: 'already processed match is skipped',
      campaign: campaignFixture({ processedBattleIds: ['match-dup'] }),
      outcome: outcomeFixture({
        matchId: 'match-dup',
        unitDeltas: [unitDelta('unit-A', { pilotRef: 'pilot-1' })],
      }),
      roster: [rosterEntry('pilot-1')],
      pilots: [vaultPilot('pilot-1')],
    },
    {
      name: 'unattributed player delta is flagged and quarantined',
      campaign: campaignFixture({
        legacyCombatStateFlags: [],
      }),
      // A legacy outcome with no launch manifest.
      outcome: withoutManifest(
        outcomeFixture({
          matchId: 'match-legacy',
          unitDeltas: [unitDelta('player-1-atlas', { pilotRef: 'pilot-1' })],
        }),
      ),
      roster: [rosterEntry('pilot-1')],
      pilots: [vaultPilot('pilot-1')],
    },
    {
      name: 'draw on turn limit, unknown pilot and unknown contract',
      campaign: campaignFixture({
        pendingBattleOutcomes: [],
        battleUnitManifests: {},
      }),
      outcome: outcomeFixture({
        matchId: 'match-draw',
        winner: 'draw',
        contractId: 'phantom',
        endReason: CombatEndReason.TurnLimit,
        unitDeltas: [unitDelta('ghost')],
      }),
      roster: [],
      pilots: [],
    },
  ];
}
