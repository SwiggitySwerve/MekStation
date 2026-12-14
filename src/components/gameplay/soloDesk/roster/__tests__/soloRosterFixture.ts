import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
/** Desk facts shared by the roster panel's behaviour and axe tests. */
import type { SerializedCampaignRosterEntry } from '@/types/campaign/SerializedCampaign';
import type {
  ISoloOperationDesk,
  ISoloRosterUnit,
} from '@/types/campaign/SoloOperations';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import type { IHouseRuleReview } from '@/utils/gameplay/houseRules';

import { selectUnitReadiness } from '@/lib/campaign/readiness/selectUnitReadiness';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

export function pilot(
  pilotId: string,
  pilotName: string,
  extra: Partial<SerializedCampaignRosterEntry> = {},
): SerializedCampaignRosterEntry {
  return {
    pilotId,
    pilotName,
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: '3025-01-01T00:00:00.000Z',
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...extra,
  };
}

export function projection(
  unitId: string,
  unitName: string,
  chassisVariant: string,
  pilotId?: string,
): IRosterUnitProjection {
  return { unitId, unitName, chassisVariant, pilotId, readiness: 'Ready' };
}

export function combatState(
  unitId: string,
  partial: Partial<IUnitCombatState>,
): IUnitCombatState {
  return {
    unitId,
    currentArmorPerLocation: {},
    currentStructurePerLocation: {},
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: {},
    combatReady: true,
    lastCombatOutcomeId: 'match-1',
    lastUpdated: '3025-02-01T00:00:00.000Z',
    ...partial,
  };
}

export const pilots = [
  pilot('p-ana', 'Ana Ruiz', { xp: 140, campaignMissions: 3, wounds: 1 }),
  pilot('p-ivo', 'Ivo Brandt', {
    status: CampaignPilotStatus.Wounded,
    wounds: 2,
    recoveryTime: 4,
    xp: 35,
    campaignMissions: 1,
  }),
  pilot('p-sol', 'Sol Varga', {
    status: CampaignPilotStatus.Retired,
    departureReason: 'retired',
  }),
  pilot('p-kai', 'Kai Moreno'),
];

export const atlasLimits: IUnitMaxState = {
  unitId: 'u-atlas',
  maxArmorPerLocation: { head: 9, left_torso: 32 },
  maxStructurePerLocation: { head: 3, left_torso: 21 },
  maxAmmoPerBin: { 'ac20-rt': 10, 'srm6-lt': 15 },
};
export const atlasCondition = combatState('u-atlas', {
  currentArmorPerLocation: { head: 9, left_torso: 20 },
  currentStructurePerLocation: { head: 3, left_torso: 21 },
  ammoRemaining: { 'ac20-rt': 4 },
});

export const repairs: IRepairTicket[] = [
  {
    ticketId: 't-armor',
    unitId: 'u-atlas',
    kind: 'armor',
    location: 'left_torso',
    pointsToRestore: 12,
    expectedHours: 4,
    remainingHours: 3,
    partsRequired: [{ partId: 'armor-pt', quantity: 12, matched: false }],
    source: 'combat',
    matchId: 'match-1',
    createdAt: '3025-02-01T00:00:00.000Z',
    status: 'queued',
  },
  {
    ticketId: 't-ammo',
    unitId: 'u-atlas',
    kind: 'ammo',
    ammoBinId: 'ac20-rt',
    expectedHours: 1,
    partsRequired: [],
    source: 'combat',
    matchId: 'match-1',
    createdAt: '3025-02-01T00:00:00.000Z',
    status: 'in-progress',
  },
  {
    ticketId: 't-orphan',
    unitId: 'u-gone',
    kind: 'component',
    componentName: 'Medium Laser',
    expectedHours: 2,
    partsRequired: [],
    source: 'manual',
    matchId: null,
    createdAt: '3025-02-01T00:00:00.000Z',
    status: 'parts-needed',
  },
];

export function rosterUnit(
  unit: IRosterUnitProjection,
  condition?: IUnitCombatState,
  limits?: IUnitMaxState,
): ISoloRosterUnit {
  return {
    ...selectUnitReadiness({
      unit,
      pilots,
      combatState: condition,
      maxState: limits,
      campaign: { repairQueue: repairs },
    }),
    condition,
    limits,
  };
}

export function desk(units: readonly ISoloRosterUnit[]): ISoloOperationDesk {
  return {
    campaignId: 'c-1',
    name: 'Iron Watch',
    currentDate: '3025-02-02T00:00:00.000Z',
    balance: 1_000_000,
    head: { kind: 'snapshot', version: 1 },
    rules: {} as IHouseRuleReview,
    offers: [],
    operation: null,
    units,
    pilots,
    forces: [{ id: 'f-1', name: 'Alpha Lance', unitIds: ['u-atlas'] }],
    missions: [],
    repairs,
    transactions: [],
    salvage: {},
    receipts: [],
  };
}

export const fullDesk = desk([
  rosterUnit(
    projection('u-atlas', 'Atlas', 'AS7-D', 'p-ana'),
    atlasCondition,
    atlasLimits,
  ),
  rosterUnit(projection('u-locust', 'Locust', 'LCT-1V')),
  rosterUnit(
    projection('u-wasp', 'Wasp', 'WSP-1A', 'p-kai'),
    combatState('u-wasp', {
      currentArmorPerLocation: { head: 5 },
      currentStructurePerLocation: { head: 3 },
    }),
  ),
]);
