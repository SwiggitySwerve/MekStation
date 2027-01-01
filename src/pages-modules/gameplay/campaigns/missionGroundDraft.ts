/**
 * What the host chose for the co-op battle on the launch page: its ground, what
 * it hides and whether other forces arrive later. It lives in this browser tab, so a reload and Back keep it.
 * Only the last battle's choice is kept: a loaded board is large.
 */
import { z } from 'zod';

import { SITE_CLIMATES } from '@/types/battlefield/SiteProfile';
import { TerrainPreset } from '@/types/encounter';
import { mapNumberSchema } from '@/types/gameplay/BattleLimits';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';

import type { MissionGround } from './missionLaunchPage.helpers';

const STORAGE_KEY = 'mekstation.campaign.missionGround';
const HIDDEN_KEY = 'mekstation.campaign.missionHidden';
const LATER_KEY = 'mekstation.campaign.missionLater';

const draftSchema = z.object({
  battle: z.string(),
  ground: z.union([
    z.strictObject({
      terrain: z.enum(TerrainPreset),
      mapNumber: mapNumberSchema.optional(),
    }),
    z.strictObject({ board: importedBoardSchema }),
    z.strictObject({ climate: z.enum(SITE_CLIMATES) }),
  ]),
});

const hiddenSchema = z.object({
  battle: z.string(),
  hidden: z.enum(FOG_DETAILS),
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

/** What this battle was chosen to hide; empty when nothing was chosen. */
export function readMissionHidden(battle: string): string {
  try {
    const stored = sessionStorage.getItem(HIDDEN_KEY);
    const parsed = hiddenSchema.safeParse(JSON.parse(stored ?? 'null'));
    return parsed.success && parsed.data.battle === battle
      ? parsed.data.hidden
      : '';
  } catch {
    return '';
  }
}

/** Keep what this battle is to hide; an empty choice forgets the kept one. */
export function saveMissionHidden(battle: string, hidden: string): void {
  try {
    if (hidden)
      sessionStorage.setItem(HIDDEN_KEY, JSON.stringify({ battle, hidden }));
    else sessionStorage.removeItem(HIDDEN_KEY);
  } catch {
    // Without storage the choice lasts until the next reload.
  }
}

/** Whether other forces were chosen to arrive later in this battle. */
export function readMissionLater(battle: string): boolean {
  try {
    return sessionStorage.getItem(LATER_KEY) === battle;
  } catch {
    return false;
  }
}

/** Keep that other forces arrive later in this battle, or forget it. */
export function saveMissionLater(battle: string, later: boolean): void {
  try {
    if (later) sessionStorage.setItem(LATER_KEY, battle);
    else sessionStorage.removeItem(LATER_KEY);
  } catch {
    // Without storage the choice lasts until the next reload.
  }
}
