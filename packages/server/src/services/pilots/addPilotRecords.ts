import type { IPilotOperationResult } from '@/services/pilots/PilotRepository.types';
/**
 * Updates a pilot; the awards and battle records in `updates` join those they
 * have. A page only ever adds some, and its copy can lack what the save of a day
 * it got no answer to wrote. Only a battle correction takes any back, and it
 * writes the row itself.
 */
import type { IPilot } from '@/types/pilot';

import { withPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import { getPilotService } from '@/services/pilots';

export function updatePilotAddingRecords(
  id: string,
  updates: Partial<IPilot>,
): IPilotOperationResult {
  const service = getPilotService();
  const pilot =
    updates.awards || updates.battleRecords ? service.getPilot(id) : null;
  if (!pilot) return service.updatePilot(id, updates);
  const { awards, battleRecords } = withPilotRecords(pilot, updates);
  return service.updatePilot(id, { ...updates, awards, battleRecords });
}
