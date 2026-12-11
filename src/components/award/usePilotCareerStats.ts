import { useMemo } from 'react';

import type { IPilotStats } from '@/types/award';

import { derivePilotStats } from '@/lib/campaign/awards/derivePilotStats';
import { usePilotById } from '@/stores/usePilotStore';

/**
 * The pilot's career stats, derived from its vault battle records
 * (`IPilot.battleRecords`, one per applied campaign battle). Undefined while
 * the pilot has no record.
 */
export function usePilotCareerStats(pilotId: string): IPilotStats | undefined {
  const records = usePilotById(pilotId)?.battleRecords;
  return useMemo(
    () =>
      records && records.length > 0 ? derivePilotStats(records) : undefined,
    [records],
  );
}
