import type { IAward } from './AwardInterfaces';

import { AWARD_CATALOG } from './AwardCatalogData';

export function getAwardById(id: string): IAward | undefined {
  return AWARD_CATALOG.find((award) => award.id === id);
}

export function getAutoGrantableAwards(): readonly IAward[] {
  return AWARD_CATALOG.filter((award) => award.autoGrantCriteria !== undefined);
}
