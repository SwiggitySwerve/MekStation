/**
 * Writes the awards and battle records a campaign day gave its pilots. Runs
 * inside the transaction that stores the day, on the same database, so either
 * both are written or neither. Only pilots on the saved roster get theirs;
 * those without a record, and those a Solo workspace holds, are skipped.
 */
import type { IDayPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { pilotHeldBySoloWorkspace } from '@/api-routes/legacySoloWorkspaceGuard';
import { withPilotRecords } from '@/lib/campaign/personnel/dayPilotRecords';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { getPilotService } from './PilotService';

export function saveDayPilotRecords(
  { rosterProjection }: SerializedCampaignBody,
  records: readonly IDayPilotRecords[],
): void {
  const service = getPilotService();
  const roster = new Set(rosterProjection?.pilots.map((one) => one.pilotId));
  for (const { pilotId, ...gained } of records) {
    const pilot = roster.has(pilotId) ? service.getPilot(pilotId) : null;
    if (
      !pilot ||
      pilotHeldBySoloWorkspace(getSQLiteService().getDatabase(), pilotId)
    )
      continue;
    const { awards, battleRecords } = withPilotRecords(pilot, gained);
    const result = service.updatePilot(pilotId, { awards, battleRecords });
    if (!result.success)
      throw new Error(result.error ?? 'the pilot records were not saved');
  }
}
