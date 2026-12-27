import type { IContract } from '@/types/campaign/Mission';

import {
  type ICampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { Money } from '@/types/campaign/Money';
import { createPaymentTerms } from '@/types/campaign/PaymentTerms';
import {
  CombatRole,
  AtBMoraleLevel,
  type ICombatTeam,
} from '@/types/campaign/scenario/scenarioTypes';

export function createMockCampaign(overrides?: Partial<ICampaign>): ICampaign {
  const baseDate = new Date('2025-01-27');
  const defaultOptions = createDefaultCampaignOptions();
  return {
    id: 'campaign-test',
    name: 'Test Campaign',
    currentDate: baseDate,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'force-root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    combatTeams: [],
    options: {
      ...defaultOptions,
      useAtBScenarios: false,
      difficultyMultiplier: 1.0,
    },
    campaignType: CampaignType.MERCENARY,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    ...overrides,
    unitCombatStates: overrides?.unitCombatStates ?? {},
  };
}

export function createMockContract(overrides?: Partial<IContract>): IContract {
  return {
    id: 'contract-001',
    name: 'Test Contract',
    status: MissionStatus.ACTIVE,
    type: 'contract',
    systemId: 'test-system',
    scenarioIds: [],
    description: 'Test contract',
    briefing: 'Test briefing',
    startDate: '3025-01-01',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    employerId: 'davion',
    targetId: 'liao',
    paymentTerms: createPaymentTerms({
      basePayment: new Money(100000),
      salvagePercent: 50,
    }),
    salvageRights: 'Integrated',
    commandRights: 'Independent',
    moraleLevel: AtBMoraleLevel.STALEMATE,
    ...overrides,
  };
}

export function createMockTeam(overrides?: Partial<ICombatTeam>): ICombatTeam {
  return {
    forceId: 'force-001',
    role: CombatRole.MANEUVER,
    battleChance: 40,
    ...overrides,
  };
}
