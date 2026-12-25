/**
 * What a guest may learn of a private act of the game master: that there was
 * one, and nothing about it. The live notice and the Activity Log both ask here.
 */

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

/** All a guest is told, live and in the log. */
export const PRIVATE_ACT_MESSAGE = 'The game master made a private change';

/**
 * Names the private act `event` is part of, or `null` when it is part of none.
 * Facts with the same author and time are one act, so the number of facts
 * behind it stays private. A `CampaignSnapshotPublished` records a state and
 * is not an act.
 */
export function privateActKey(event: ICampaignEvent): string | null {
  return event.scope === 'gm' && event.type !== 'CampaignSnapshotPublished'
    ? `${event.authorPlayerId}\0${event.ts}`
    : null;
}
