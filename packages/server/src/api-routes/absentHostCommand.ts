/**
 * Who may send a command over HTTP to a shared campaign that no host in memory
 * holds. Its session is open and waits for its game master (nobody has been
 * connected for a while, or the server started again), or it has ended. The
 * seats stay on record either way: only the match says that a session ended.
 */

import type { ICampaignSessionMembership } from '@/lib/events/storeCapabilityPorts';

import { getDefaultMatchStore } from '@/lib/multiplayer/server/getDefaultMatchStore';
import { findMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { listCampaignSeats } from '@/services/campaignPersistence/CampaignSessionParticipantStore';

/** `unknown`: the match store holds no such match. */
type SessionState = 'open' | 'ended' | 'unknown';

type AbsentHostRefusal =
  | { readonly kind: 'not-seated' }
  | { readonly kind: 'blocked'; readonly reason: string };

const NOT_SEATED: AbsentHostRefusal = { kind: 'not-seated' };
const GM_ABSENT: AbsentHostRefusal = {
  kind: 'blocked',
  reason: 'campaign-paused-gm-absent',
};

/** What the match store says of a session. A failed read throws. */
async function sessionState(sessionId: string): Promise<SessionState> {
  const meta = await findMatchMeta(getDefaultMatchStore(), sessionId);
  if (!meta) return 'unknown';
  return meta.coopSessionEndedAt ? 'ended' : 'open';
}

/**
 * Judges every seat `actor` holds now. `stateOf` answers for the sessions that
 * were read; one that was not counts as open.
 */
function judge(
  seats: readonly ICampaignSessionMembership[],
  actor: string,
  stateOf: (sessionId: string) => SessionState,
): AbsentHostRefusal | undefined {
  const own = seats.filter(
    (seat) => seat.participantId === actor && seat.revokedAt === null,
  );
  const running = own.filter((seat) => stateOf(seat.sessionId) !== 'ended');
  if (running.some((seat) => seat.seat === 'gm')) return undefined;

  // A player waits for the game master, whether or not they review orders.
  const isLed = ({ sessionId }: ICampaignSessionMembership): boolean =>
    stateOf(sessionId) === 'open' ||
    seats.some((seat) => seat.sessionId === sessionId && seat.seat === 'gm');
  if (running.some(isLed)) return GM_ABSENT;

  // Left are the game master of an ended session, and a player of a session
  // that neither a game master nor a match is known of.
  const openElsewhere = seats.some(
    (seat) => seat.seat === 'gm' && stateOf(seat.sessionId) === 'open',
  );
  const mayCommand =
    running.length > 0 || own.some((seat) => seat.seat === 'gm');
  return mayCommand && !openElsewhere ? undefined : NOT_SEATED;
}

/**
 * Why `actor` may not command the campaign while nobody hosts it; undefined
 * when they may. Asked in the campaign's turn (`CampaignHostRegistry.inTurn`),
 * so no host opens during the reads. The seats are judged after the last of
 * them. `isRepeated` as in `runThroughLiveHost`: such a command writes
 * nothing, so a player need not wait for the game master with it.
 */
export async function refusalWithoutHost(
  campaignId: string,
  actor: string,
  isRepeated: () => Promise<boolean>,
): Promise<AbsentHostRefusal | undefined> {
  const seats = listCampaignSeats(campaignId);
  const leaders = seats.filter((seat) => seat.seat === 'gm');
  // The only game master a campaign had commands it, ended or not.
  const ledAlone =
    leaders.length > 0 && leaders.every((seat) => seat.participantId === actor);
  const toRead = ledAlone
    ? []
    : [
        ...leaders,
        ...seats.filter(
          (seat) => seat.participantId === actor && seat.revokedAt === null,
        ),
      ];
  const states = new Map(
    await Promise.all(
      Array.from(
        new Set(toRead.map((seat) => seat.sessionId)),
        async (id) => [id, await sessionState(id)] as const,
      ),
    ),
  );
  const repeated = await isRepeated();
  const refusal = judge(
    listCampaignSeats(campaignId),
    actor,
    (sessionId) => states.get(sessionId) ?? 'open',
  );
  return refusal === GM_ABSENT && repeated ? undefined : refusal;
}
