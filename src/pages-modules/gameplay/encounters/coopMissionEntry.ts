/**
 * Decides what a launched co-op mission's encounter page may show.
 *
 * A hosted co-op mission is identified by its public match id. The page
 * learns its seat and side only from the server's metadata for that id,
 * read with the player's own co-op bearer; the route's campaign and
 * mission are expectations checked against it, never a source of role.
 *
 * @spec openspec/specs/coop-campaign-sync/spec.md
 */
import { z } from 'zod';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

export { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';

export interface ICoopMissionExpectation {
  readonly matchId: string;
  readonly campaignId: string;
  readonly missionId: string;
  /** The campaign's co-op session id the bearer was stored under. */
  readonly sessionId: string;
  /** The verified player id of the stored bearer. */
  readonly playerId: string;
}

export type CoopMissionRefusalReason =
  | 'credential-required'
  | 'credential-expired'
  | 'credential-refused'
  | 'not-a-participant'
  | 'binding-mismatch'
  | 'unavailable';

export type CoopMissionEntry =
  | {
      readonly kind: 'tactical';
      readonly matchId: string;
      readonly playerId: string;
      readonly hostPlayerId: string;
      readonly localSide: GameSide;
    }
  | { readonly kind: 'command-hq' }
  | { readonly kind: 'completed' }
  | { readonly kind: 'refused'; readonly reason: CoopMissionRefusalReason };

const coopMissionMetaSchema = z.object({
  matchId: z.string(),
  hostPlayerId: z.string().min(1),
  playerIds: z.array(z.string()),
  sideAssignments: z.array(
    z.object({
      playerId: z.string(),
      side: z.enum(['player', 'opponent']),
    }),
  ),
  status: z.enum(['lobby', 'active', 'completed']),
  coopMission: z
    .object({
      campaignId: z.string(),
      sessionId: z.string(),
      missionId: z.string(),
      deployingPlayerIds: z.array(z.string()).optional(),
    })
    .optional(),
});

const refused = (reason: CoopMissionRefusalReason): CoopMissionEntry => ({
  kind: 'refused',
  reason,
});

/** Resolve the page's entry from `GET /api/multiplayer/matches/:id` metadata. */
export function resolveCoopMissionEntry(
  rawMeta: unknown,
  expected: ICoopMissionExpectation,
): CoopMissionEntry {
  const parsed = coopMissionMetaSchema.safeParse(rawMeta);
  if (!parsed.success) return refused('binding-mismatch');
  const meta = parsed.data;
  const mission = meta.coopMission;
  if (
    meta.matchId !== expected.matchId ||
    !mission ||
    mission.campaignId !== expected.campaignId ||
    mission.missionId !== expected.missionId ||
    mission.sessionId !== expected.sessionId ||
    mission.deployingPlayerIds === undefined
  ) {
    return refused('binding-mismatch');
  }
  if (
    meta.hostPlayerId !== expected.playerId &&
    !meta.playerIds.includes(expected.playerId)
  ) {
    return refused('not-a-participant');
  }
  if (meta.status === 'completed') return { kind: 'completed' };
  if (meta.status !== 'active') return refused('unavailable');
  if (!mission.deployingPlayerIds.includes(expected.playerId)) {
    return { kind: 'command-hq' };
  }
  const assigned = meta.sideAssignments.find(
    (assignment) => assignment.playerId === expected.playerId,
  );
  if (!assigned) return refused('binding-mismatch');
  return {
    kind: 'tactical',
    matchId: meta.matchId,
    playerId: expected.playerId,
    hostPlayerId: meta.hostPlayerId,
    localSide: assigned.side === 'player' ? GameSide.Player : GameSide.Opponent,
  };
}
