/** The campaign, roster row and vault pilot of the auto award processor tests. */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { createDefaultAutoAwardConfig } from '@/types/campaign/awards/autoAwardTypes';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import {
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';

export const PILOT_ID = 'pilot-001';
export const FIRST_OF_MONTH = new Date('3025-06-01T00:00:00Z');

function makeEntry(
  overrides: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId: PILOT_ID,
    pilotName: 'Test Pilot',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 0,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    hireDate: new Date('3020-01-01'),
    primaryRole: CampaignPersonnelRole.PILOT,
    rankIndex: 0,
    ...overrides,
  };
}

function makeVaultPilot(overrides: Partial<IPilot> = {}): IPilot {
  return {
    id: PILOT_ID,
    name: 'Test Pilot',
    type: PilotType.Persistent,
    status: PilotStatus.Active,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    awards: [],
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
    ...overrides,
  };
}

export function createTestCampaign(
  overrides: Partial<ICampaign> = {},
): ICampaign {
  return {
    id: 'campaign-test',
    name: 'Test Campaign',
    currentDate: FIRST_OF_MONTH,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    options: {
      ...createDefaultCampaignOptions(),
      automaticAwards: true,
      autoAwardConfig: createDefaultAutoAwardConfig(),
    },
    campaignType: CampaignType.MERCENARY,
    createdAt: '3020-01-01T00:00:00Z',
    updatedAt: '3025-06-15T00:00:00Z',
    ...overrides,
    unitCombatStates: overrides.unitCombatStates ?? {},
  };
}

export function seedStores(
  entryOverrides: Partial<ICampaignRosterEntry> = {},
  pilotOverrides: Partial<IPilot> = {},
): void {
  useCampaignRosterStore.setState({
    campaignId: 'campaign-test',
    pilots: [makeEntry(entryOverrides)],
    units: [],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  usePilotStore.setState({ pilots: [makeVaultPilot(pilotOverrides)] });
}

export function clearStores(): void {
  useCampaignRosterStore.getState().reset();
  usePilotStore.setState({ pilots: [] });
}
