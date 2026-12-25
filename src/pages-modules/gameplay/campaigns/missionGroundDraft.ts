/**
 * The ground the host chose for the co-op battle on the launch page. It lives
 * in this browser tab, so a reload and Back keep it. Only the last battle's
 * choice is kept: a loaded board is large.
 */
import { z } from 'zod';

import { TerrainPreset } from '@/types/encounter';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';

import type { MissionGround } from './missionLaunchPage.helpers';

const STORAGE_KEY = 'mekstation.campaign.missionGround';

const draftSchema = z.object({
  battle: z.string(),
  ground: z.union([
    z.strictObject({ terrain: z.enum(TerrainPreset) }),
    z.strictObject({ board: importedBoardSchema }),
  ]),
});

/** One text for a battle of a mission of a campaign. */
export function missionGroundKey(
  campaignId: string | null,
  missionId: string | null,
  battleId: string | null,
): string {
  return JSON.stringify([campaignId, missionId, battleId]);
}

/** The ground kept for this battle; null when none is kept or readable. */
export function readMissionGround(battle: string): MissionGround | null {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    const parsed = draftSchema.safeParse(JSON.parse(stored ?? 'null'));
    return parsed.success && parsed.data.battle === battle
      ? parsed.data.ground
      : null;
  } catch {
    return null;
  }
}

/** Keep the ground chosen for this battle; `null` forgets the kept one. */
export function saveMissionGround(
  battle: string,
  ground: MissionGround | null,
): void {
  try {
    // First, so an older choice does not outlive one too large to keep.
    sessionStorage.removeItem(STORAGE_KEY);
    if (ground)
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ battle, ground }));
  } catch {
    // Without storage the choice lasts until the next reload.
  }
}
