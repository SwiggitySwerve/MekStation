/** Campaign and force fixtures shared by several suites; registers no tests. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';
import type { IFinances } from '@/types/campaign/IFinances';
import type { IMission } from '@/types/campaign/Mission';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { Money } from '@/types/campaign/Money';

export function createTestForce(
  id: string,
  name: string,
  parentForceId?: string,
  subForceIds: string[] = [],
  unitIds: string[] = [],
  date: string = '2026-01-26T10:00:00Z',
): IForce {
  return {
    id,
    name,
    parentForceId,
    subForceIds,
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: date,
    updatedAt: date,
  };
}

export function createTestCampaign(overrides?: {
  forces?: Map<string, IForce>;
  rootForceId?: string;
  missions?: Map<string, IMission>;
}): ICampaign {
  const forces = overrides?.forces ?? new Map<string, IForce>();
  const rootForceId = overrides?.rootForceId ?? 'force-root';

  return {
    id: 'campaign-001',
    name: 'Test Campaign',
    currentDate: new Date('3025-06-15T00:00:00Z'),
    factionId: 'mercenary',
    forces,
    rootForceId,
    missions: overrides?.missions ?? new Map<string, IMission>(),
    finances: {
      transactions: [],
      balance: new Money(1000000),
    } as IFinances,
    factionStandings: {},
    shoppingList: { items: [] },
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: '2026-01-26T10:00:00Z',
    updatedAt: '2026-01-26T10:00:00Z',
    // Per canonicalize-unit-combat-state PR-A: required ICampaign field.
    unitCombatStates: {},
  };
}
