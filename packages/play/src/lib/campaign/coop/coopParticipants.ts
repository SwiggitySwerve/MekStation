/**
 * The member list of a co-op session, as
 * `GET /api/multiplayer/matches/:id/participants` sends it to the members.
 */
import { z } from 'zod';

import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

export const coopParticipantsSchema = z.object({
  campaignId: z.string().min(1),
  participants: z.array(
    z.object({
      participantId: z.string().min(1),
      isGameMaster: z.boolean(),
      /** The member's local seat name; null when the server holds none. */
      displayName: z.string().nullable(),
      /** Whether this member has a live connection to the session now. */
      connected: z.boolean(),
    }),
  ),
});

export type CoopParticipants = z.infer<typeof coopParticipantsSchema>;
export type CoopParticipant = CoopParticipants['participants'][number];

/** Sent with the DELETE of a session that is to end only while it is unused. */
export const END_ONLY_UNUSED_HEADER = 'x-mekstation-end-only-unused';
/** The answer (409) when somebody or something uses it. */
export const COOP_ROOM_IN_USE =
  'The new co-op session is already in use, so it stays open. Open the campaign again to check it.';
/** Why a save or an adoption that puts an ended room on a campaign is refused. */
export const endedRoomRefusal = {
  kind: 'refused',
  code: 'COOP_SESSION_ENDED',
  reason: 'coop-session-ended',
  error: 'This co-op session has ended.',
} as const;

/** An old answer never changes a new room, or a guest view of the old one. */
export function sameHostedRoom(
  requested: ICoopSession | undefined,
  current: ICoopSession | undefined,
): string | undefined {
  if (requested?.mode !== 'host' || current?.mode !== 'host') return;
  const room = getCoopMatchId(requested);
  return room === getCoopMatchId(current) ? room : undefined;
}
