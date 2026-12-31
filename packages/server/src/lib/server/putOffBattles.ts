/**
 * Who waits for the running battles the start put off (`readMatchServerWork`).
 * Whatever this file does not know waits for all of them, as every request did
 * when the server listened only after recovery.
 *
 * Recovering such a battle checks its signed record, brings its journal up to
 * date and may close it to its players. For a co-op mission it also opens the
 * campaign's session, and until then a save would pass for one of a campaign
 * nobody plays. So a request that names the battle, the campaign or a session of
 * the campaign waits for that battle.
 */
import {
  matchHostRegistrySlot,
  type IPutOffBattle,
} from '@/lib/multiplayer/server/matchHostRegistrySlot';

/** A path without any spelling that Next could read in another way. */
const PLAIN_PATH = /^(?:\/[\w-]+)+\/?$/;

/** A route about one match, co-op session or campaign, and its name. */
const ABOUT_ONE =
  /^\/api\/(?:matches|multiplayer\/matches|campaigns(?!\/redeem\/?$))\/([\w-]+)(?:\/|$)/;

/**
 * Reads whose answer recovery cannot change. The list of battles is one: a
 * battle with a seat that recovery would release is never put off. The
 * campaign list is one, because recovery saves no campaign. An invitation
 * names a match by its stored row, which recovery leaves alone. The games
 * joined on a friend's computer go on with it, but that never touches a match
 * led here (`MatchRecordExchange.adopt`).
 */
const UNAFFECTED_READS =
  /^\/api\/(?:catalog|chassis|database-version|encounters|equipment|forces|health|pilots|replay-library|units|vault|multiplayer\/invites)(?:\/|$)|^\/api\/(?:campaigns|multiplayer\/(?:away-games|history|home-door|lobbies))\/?$/;

/** Signing in, which comes before opening a battle. */
const SIGN_IN =
  /^\/api\/(?:multiplayer\/auth\/token|vault\/identity\/unlock)\/?$/;

/** The battles not recovered yet, oldest first. */
function waiting(): readonly (readonly [string, IPutOffBattle])[] {
  return Array.from(matchHostRegistrySlot().putOff).filter(
    ([, battle]) => !battle.settled,
  );
}

/** Every battle that is not recovered yet. */
export const battlesPutOff = (): readonly string[] =>
  waiting().map(([matchId]) => matchId);

/** The battles that are, or are fought for, what `name` names. */
export const battlesNamed = (name: string): readonly string[] =>
  waiting()
    .filter(([, { names }]) => names.includes(name))
    .map(([matchId]) => matchId);

/** The battles an API request has to wait for. */
export function battlesBeforeApiRequest(
  method: string | undefined,
  pathname: string,
): readonly string[] {
  if (!PLAIN_PATH.test(pathname)) return battlesPutOff();
  const name = ABOUT_ONE.exec(pathname)?.[1];
  if (name !== undefined) return battlesNamed(name);
  const free = method === 'GET' ? UNAFFECTED_READS : SIGN_IN;
  return free.test(pathname) ? [] : battlesPutOff();
}
