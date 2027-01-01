import type { IPendingBattleUnitManifest } from '@/types/campaign/BattleUnitManifest';
import type { ICampaign } from '@/types/campaign/Campaign';

import {
  completeLaunchManifest,
  withLaunchCrews,
  type ICampaignBattleUnitManifestRecord,
} from '@/lib/campaign/battleUnitManifest';

import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * The launch manifest of a battle, stamped with the campaign date. Player units
 * with no roster link are resolved against the current force and roster
 * (`completeLaunchManifest`), and each unit's crew is the one it has now
 * (`withLaunchCrews`). Null when `open`, the open campaign, is not the battle's.
 */
export function launchManifestNow(
  open: ICampaign | null,
  {
    campaignId,
    units,
    playerUnits,
    scenarioId,
  }: ICampaignBattleUnitManifestRecord,
): IPendingBattleUnitManifest | null {
  if (!open || !campaignId || open.id !== campaignId) return null;
  const roster = useCampaignRosterStore.getState();
  const manifest = completeLaunchManifest(open, roster.units, {
    units,
    playerUnits,
    scenarioId,
  });
  return {
    ...manifest,
    units: withLaunchCrews(manifest.units, open, roster.units, roster.pilots),
    recordedOn: open.currentDate.toISOString(),
  };
}
