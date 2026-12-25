/**
 * The member list of a co-op session, as
 * `GET /api/multiplayer/matches/:id/participants` sends it to the members.
 */
import { z } from 'zod';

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
