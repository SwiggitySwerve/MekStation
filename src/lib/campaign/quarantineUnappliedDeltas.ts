/**
 * Quarantine for player deltas the post-battle apply could not attribute
 * (R3). The delta is written to no unit; a flag in the campaign payload
 * tells the player, and the delta itself goes to the device-local
 * quarantine store outside the payload.
 *
 * Never lost (review N3): until its quarantine write is CONFIRMED, the
 * campaign payload carries a pending record holding the delta itself
 * (`pendingQuarantineRecords`). It does not depend on the retained
 * outcome (pruned after 31 campaign days) or on the flag (the player may
 * dismiss it). The apply starts the write at its commit point and releases
 * the records once it resolves; every load writes whatever is still
 * pending (`writePendingQuarantineRecords`). Re-writes deduplicate.
 *
 * The flags and pending records themselves are planned by the pure
 * `unappliedDeltaEffects`; this module holds only the store writes.
 */

import type { ILegacyCombatStateQuarantineStore } from '@/services/persistence/legacyCombatStateQuarantineStore';
import type { IUnappliedDeltaQuarantineRecord } from '@/types/campaign/LegacyCombatStateMigration';

import { getDeviceId } from '@/lib/campaign/persistence/deviceId';
import { createIndexedDbLegacyCombatStateQuarantineStore } from '@/services/persistence/legacyCombatStateQuarantineStore';
import { getCampaignStoreForRoster } from '@/stores/campaign/campaignStoreAccessor';
import { pendingQuarantineKey } from '@/types/campaign/LegacyCombatStateMigration';
import { logger } from '@/utils/logger';

/**
 * Drop `confirmed` from the live campaign's pending records (the drop is an
 * ordinary edit, so autosave persists it). A different or absent live
 * campaign is left alone; the records then stay pending until a load
 * writes them again.
 */
export function releasePendingQuarantineRecords(
  campaignId: string,
  confirmed: readonly IUnappliedDeltaQuarantineRecord[],
): void {
  const store = getCampaignStoreForRoster();
  const campaign = store?.getState().campaign;
  if (!store || !campaign || campaign.id !== campaignId) return;
  const done = new Set(confirmed.map(pendingQuarantineKey));
  const pending = campaign.pendingQuarantineRecords ?? [];
  const remaining = pending.filter(
    (record) => !done.has(pendingQuarantineKey(record)),
  );
  // F3: the flags of confirmed deltas name the device holding the copy.
  const deviceId = getDeviceId();
  let flagsChanged = false;
  const flags = (campaign.legacyCombatStateFlags ?? []).map((flag) => {
    if (
      flag.kind !== 'unapplied-delta' ||
      flag.quarantinedOnDeviceId === deviceId ||
      !flag.matchIds.some((matchId) =>
        done.has(`${matchId}|${flag.sessionUnitId}`),
      )
    ) {
      return flag;
    }
    flagsChanged = true;
    return { ...flag, quarantinedOnDeviceId: deviceId };
  });
  if (remaining.length === pending.length && !flagsChanged) return;
  store.getState().updateCampaign({
    pendingQuarantineRecords: remaining,
    ...(flagsChanged ? { legacyCombatStateFlags: flags } : {}),
  });
}

/**
 * Write `records` and release them once the write resolves. A failure is
 * logged; the records stay pending in the payload for the next load.
 */
export async function writePendingQuarantineRecords(
  campaignId: string,
  records: readonly IUnappliedDeltaQuarantineRecord[],
  quarantine: ILegacyCombatStateQuarantineStore,
): Promise<boolean> {
  if (records.length === 0) return true;
  try {
    await quarantine.put(campaignId, records);
  } catch (error) {
    logger.warn(
      '[quarantineUnappliedDeltas] Could not store unapplied deltas; they stay pending in the campaign and are written again on the next load.',
      error,
    );
    return false;
  }
  releasePendingQuarantineRecords(campaignId, records);
  return true;
}

/** Fire-and-forget at the apply's commit point. */
export function quarantineUnappliedDeltas(
  campaignId: string,
  records: readonly IUnappliedDeltaQuarantineRecord[],
): void {
  if (records.length === 0) return;
  let quarantine: ILegacyCombatStateQuarantineStore;
  try {
    quarantine = createIndexedDbLegacyCombatStateQuarantineStore();
  } catch (error) {
    logger.warn(
      '[quarantineUnappliedDeltas] No quarantine store; the deltas stay pending in the campaign.',
      error,
    );
    return;
  }
  void writePendingQuarantineRecords(campaignId, records, quarantine);
}
