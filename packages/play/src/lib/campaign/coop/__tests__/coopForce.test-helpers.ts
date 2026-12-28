import type { IForce } from '@/types/campaign/Force';

import { ForceRole, FormationLevel } from '@/types/campaign/enums';

/** A standard lance holding `unitIds`, created and updated at `timestamp`. */
export function makeForce(
  id: string,
  unitIds: string[],
  timestamp = '3025-01-01T00:00:00Z',
): IForce {
  return {
    id,
    name: `Force ${id}`,
    subForceIds: [],
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}
