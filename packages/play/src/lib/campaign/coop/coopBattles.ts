/**
 * The hosted battles of a co-op session that the campaign does not count yet,
 * as `GET /api/multiplayer/matches/:id/battles` sends them to its members.
 */
import { z } from 'zod';

export const coopBattlesSchema = z.object({
  battles: z.array(
    z.object({
      matchId: z.string().min(1),
      missionId: z.string().min(1),
      /** The contract battle being fought, or the mission's scenario. */
      scenarioId: z.string().min(1).optional(),
      /** Absent until the host's launch has linked the encounter. */
      encounterId: z.string().min(1).optional(),
      state: z.enum([
        /** Still being fought. */
        'fighting',
        /** Over, with a result that is not on the campaign. */
        'result-pending',
        /** Closed without an ending: there is no result to record. */
        'no-result',
      ]),
      /**
       * Settling a battle still being fought without playing it. Absent once
       * somebody has given an order in it: then it is played to its end.
       */
      settlement: z
        .discriminatedUnion('state', [
          /** Nobody has given an order yet. */
          z.object({ state: z.literal('open') }),
          /** The server stopped while it was storing the settled battle. */
          z.object({ state: z.literal('interrupted') }),
          z.object({ state: z.literal('failed'), message: z.string() }),
          z.object({
            state: z.literal('running'),
            step: z.enum(['fighting', 'saving']),
            turn: z.number(),
            turnLimit: z.number(),
          }),
        ])
        .optional(),
    }),
  ),
});

export type CoopBattle = z.infer<typeof coopBattlesSchema>['battles'][number];
