/** @spec openspec/specs/campaign-system/spec.md */
import type { IForce } from '@/types/campaign/Force';

import { ForceRole, FormationLevel } from '@/types/campaign/enums';

/** A new campaign's top-level force: a standard regiment with no parent. */
export function createCampaignRootForce({
  id,
  name,
  unitIds,
  createdAt,
  updatedAt,
}: {
  readonly id: string;
  readonly name: string;
  readonly unitIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}): IForce {
  return {
    id,
    name,
    parentForceId: undefined,
    subForceIds: [],
    unitIds: [...unitIds],
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.REGIMENT,
    createdAt,
    updatedAt,
  };
}
