/**
 * The stable public identity of one hosted mission. Readiness and gameplay
 * settings are bound by the server's separate request fingerprint.
 */
import { sha256Sync } from '@/utils/events/hashUtils';

const prefix = 'coop-';
const digest = /^[0-9a-f]{64}$/;

export function coopMissionMatchId(
  campaignId: string,
  sessionId: string,
  missionId: string,
  /** Battles the contract already counts: each one is a match of its own. */
  battlesFought = 0,
  /** Matches of this battle that were closed without a result or lost. */
  closedMatches = 0,
): string {
  return (
    prefix +
    sha256Sync(
      JSON.stringify([
        campaignId,
        sessionId,
        missionId,
        ...(battlesFought > 0 || closedMatches > 0 ? [battlesFought] : []),
        ...(closedMatches > 0 ? [closedMatches] : []),
      ]),
    )
  );
}

/** One battle of one mission in one session. */
export interface ICoopMissionBattle {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly missionId: string;
  readonly battlesFought?: number;
  /** The campaign's `lostBattleIds`; their number is fought for again. */
  readonly lostBattles?: readonly string[];
}

/**
 * The match in which a mission's battle is fought: the one started for it, or
 * the id its next one gets (`match` is null). A match closed without a result
 * decided nothing, and a lost one counts for nothing, so the battle moves on to
 * the next id; `closed` names those.
 */
export async function currentCoopMissionMatch<T>(
  battle: ICoopMissionBattle,
  read: (matchId: string) => Promise<T | null>,
  closedWithoutResult: (match: T) => boolean | Promise<boolean>,
): Promise<{
  readonly matchId: string;
  readonly match: T | null;
  readonly closed: readonly string[];
}> {
  const closed: string[] = [];
  for (;;) {
    const matchId = coopMissionMatchId(
      battle.campaignId,
      battle.sessionId,
      battle.missionId,
      battle.battlesFought,
      closed.length,
    );
    if (!battle.lostBattles?.includes(matchId)) {
      const match = await read(matchId);
      if (!match || !(await closedWithoutResult(match)))
        return { matchId, match, closed };
    }
    closed.push(matchId);
  }
}

export function isCoopMissionMatchId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(prefix) &&
    digest.test(value.slice(prefix.length))
  );
}
