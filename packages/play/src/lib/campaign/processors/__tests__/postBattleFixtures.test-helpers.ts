/** Campaign, unit and pilot inputs shared by the post-battle suites. */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { ILoan } from '@/types/campaign/Loan';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { IPilot } from '@/types/pilot';
import type { IUnitReport } from '@/utils/gameplay/postBattleReport';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import type { ICampaignWithBattleState } from '../postBattleProcessor';

import {
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { vaultPilot } from './planBattleOutcome.scenarios';

/** One running loan, for the contract-closure ledger checks. */
export const closureLoans = (id: string): ILoan[] => [
  {
    id,
    principal: new Money(120000),
    annualRate: 0.08,
    termMonths: 60,
    monthlyPayment: new Money(2500),
    remainingPrincipal: new Money(100000),
    startDate: new Date('3025-01-01T00:00:00Z'),
    nextPaymentDate: new Date('3025-07-01T00:00:00Z'),
    paymentsRemaining: 48,
    isDefaulted: false,
  },
];

export function battleCampaign(
  overrides: Partial<ICampaignWithBattleState> = {},
): ICampaignWithBattleState {
  return {
    id: 'camp-1',
    name: 'Test Campaign',
    currentDate: new Date('3025-06-15T00:00:00Z'),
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

/** A damaged unit whose pilot is unhurt unless `pilotState` says otherwise. */
export function battleDelta(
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

export function battleReportRow(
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

/** A new hire: no experience, kills or missions yet. */
export function newRosterEntry(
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

/** A vault pilot with an empty career; named by id unless overridden. */
export function newVaultPilot(
  id: string,
  overrides: Partial<IPilot> = {},
): IPilot {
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

export function seedBattleRoster(
  pilots: readonly ICampaignRosterEntry[],
  campaignId = 'camp-1',
): void {
  useCampaignRosterStore.setState({
    campaignId,
    units: [],
    pilots: [...pilots],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
}

/** Seeds the roster and a loaded vault; returns the vault's save spy. */
export function seedBattleStores(
  roster: readonly ICampaignRosterEntry[],
  vault: readonly IPilot[],
): jest.Mock {
  seedBattleRoster(roster);
  const saves = jest.fn(() => Promise.resolve(true));
  usePilotStore.setState({
    pilots: [...vault],
    vaultLoaded: true,
    savePilotAwards: saves,
  });
  return saves;
}

/**
 * One roster pilot and the vault pilot of the same id. Leaves the vault's
 * loaded flag alone.
 */
export function seedHeldPilot(
  pilotId: string,
  campaignId?: string,
  overrides: Partial<ICampaignRosterEntry> = {},
): void {
  seedBattleRoster(
    [
      newRosterEntry(pilotId, {
        pilotName: `Pilot ${pilotId}`,
        ...overrides,
      }),
    ],
    campaignId,
  );
  usePilotStore.setState({ pilots: [vaultPilot(pilotId)] });
}
