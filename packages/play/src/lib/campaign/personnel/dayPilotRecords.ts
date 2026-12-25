/**
 * The awards and battle records a campaign day gave its pilots, as the save of
 * that day carries them. The server writes them in the transaction that stores
 * the campaign, so they are there exactly when the day is.
 */
import { z } from 'zod';

import type { IPilot } from '@/types/pilot';

export type PilotRecords = Pick<IPilot, 'awards' | 'battleRecords'>;

export interface IDayPilotRecords extends PilotRecords {
  readonly pilotId: string;
}

/** Checks what the merge below reads; the rest is the page's own record. */
export const dayPilotRecordsSchema = z
  .array(
    z.object({
      pilotId: z.string().trim().min(1),
      awards: z
        .array(
          z.looseObject({
            awardId: z.string().min(1),
            earnedAt: z.string(),
            context: z.looseObject({}),
            timesEarned: z.number().int().positive(),
          }),
        )
        .optional(),
      battleRecords: z
        .array(
          z.looseObject({
            matchId: z.string().min(1),
            campaignId: z.string().min(1),
          }),
        )
        .optional(),
    }),
  )
  .max(1000);

/**
 * The pilot with the awards and battle records of `kept` they lack. Nothing is
 * taken from them, and adding the same records again changes nothing.
 */
export function withPilotRecords(pilot: IPilot, kept: PilotRecords): IPilot {
  const awards = [...(pilot.awards ?? [])];
  for (const award of kept.awards ?? []) {
    const at = awards.findIndex((one) => one.awardId === award.awardId);
    const owned = awards[at];
    if (!owned) awards.push(award);
    else if (owned.timesEarned < award.timesEarned) awards[at] = award;
  }
  const held = new Set(pilot.battleRecords?.map((record) => record.matchId));
  const battleRecords = [
    ...(pilot.battleRecords ?? []),
    ...(kept.battleRecords ?? []).filter((record) => !held.has(record.matchId)),
  ];
  return { ...pilot, awards, battleRecords };
}
