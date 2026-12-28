import type { IForce } from '@/types/force';

import { ForceStatus, ForceType } from '@/types/force';

/** An active lance with four empty slots, inside `parentId` when given. */
export function force(id: string, name: string, parentId?: string): IForce {
  return {
    id,
    name,
    parentId,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: [],
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: 0,
      assignedUnits: 0,
      emptySlots: 4,
      averageSkill: null,
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}
