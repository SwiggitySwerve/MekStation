/** A campaign and a force shared by the day-processor suites. */
import type { IForce } from '@/types/campaign/Force';
import type { IMission } from '@/types/campaign/Mission';

import {
  type ICampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { Money } from '@/types/campaign/Money';

export function createTestForce(id: string, unitIds: string[] = []): IForce {
  return {
    id,
    name: `Force ${id}`,
    parentForceId: undefined,
    subForceIds: [],
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

export function createTestCampaign(overrides?: Partial<ICampaign>): ICampaign {
  return {
    id: 'campaign-001',
    name: 'Test Campaign',
    currentDate: new Date('3025-06-15T00:00:00Z'),
    factionId: 'mercenary',
    forces: new Map<string, IForce>(),
    rootForceId: 'force-root',
    missions: new Map<string, IMission>(),
    finances: { transactions: [], balance: new Money(1000000) },
    factionStandings: {},
    shoppingList: { items: [] },
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
    unitCombatStates: overrides?.unitCombatStates ?? {},
  };
}
