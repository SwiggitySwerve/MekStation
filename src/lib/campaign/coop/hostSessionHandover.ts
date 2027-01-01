/**
 * How a second window of the host's browser gets the host's co-op sign-in.
 *
 * The sign-in lives in one window's session storage and is never written to
 * disk. A window that this browser remembers as the host's but that holds no
 * sign-in asks the browser's other windows for it; one that holds it answers.
 * A window that renews it sends it to the others, which keep it if it is newer.
 * All are pages of this site in the same browser profile.
 */

import {
  clearCoopCampaignToken,
  readCoopCampaignToken,
  readHostedCoopMatch,
  storeCoopCampaignToken,
  type ICoopCampaignStoredToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

import {
  onCoopCredentialReplaced,
  rememberCoopCredential,
} from './localSeatCredentialStore';

const CHANNEL_NAME = 'mekstation-host-session';

/** How long a window waits for another window's answer before going on. */
export const HOST_SESSION_ANSWER_MS = 500;

type HandoverMessage =
  | { readonly ask: string }
  | { readonly answer: ICoopCampaignStoredToken }
  | { readonly renewed: ICoopCampaignStoredToken };

let channel: BroadcastChannel | null = null;
/** The matches this window waits for, each with what ends the wait. */
const waiting = new Map<string, () => void>();
const asked = new Map<string, Promise<void>>();

/** This window's unexpired sign-in as the remembered host of `matchId`. */
export function heldHostSession(
  matchId: string,
): ICoopCampaignStoredToken | null {
  const token = readCoopCampaignToken(matchId);
  return token && isLiveHostSession(token) ? token : null;
}

/** When the sign-in runs out, in epoch ms; NaN when it does not say. */
function expiryOf(token: ICoopCampaignStoredToken): number {
  return Date.parse(decodeTokenFromWire(token.wireToken)?.expiresAt ?? '');
}

function isLiveHostSession(token: ICoopCampaignStoredToken): boolean {
  return (
    token.playerId === readHostedCoopMatch(token.matchId) &&
    expiryOf(token) > Date.now()
  );
}

/** Stores another window's sign-in, with the binding that lets this one renew it. */
function keepHostSession(token: ICoopCampaignStoredToken): void {
  storeCoopCampaignToken(token);
  try {
    // Only the browser's primary identity can host.
    rememberCoopCredential(token.matchId, 'primary', token.playerId);
  } catch {
    clearCoopCampaignToken(token.matchId);
  }
}

/** Keeps another window's answer, if this window asked and still has none. */
function takeAnswer(token: ICoopCampaignStoredToken): void {
  const done = waiting.get(token.matchId);
  if (!done || !isLiveHostSession(token)) return;
  if (readCoopCampaignToken(token.matchId) === null) keepHostSession(token);
  done();
}

/**
 * Keeps a sign-in another window renewed, when this browser hosts the match as
 * that player and this window holds none, or an older one of the same player.
 */
function takeRenewed(token: ICoopCampaignStoredToken): void {
  if (!isLiveHostSession(token)) return;
  const own = readCoopCampaignToken(token.matchId);
  // A guest seat in this window is another player's, and stays.
  if (
    own &&
    !(own.playerId === token.playerId && expiryOf(token) > expiryOf(own))
  )
    return;
  keepHostSession(token);
}

/**
 * Sends the other windows the sign-in this one has just stored for `matchId`,
 * if it is the host's. A window that takes it does not send it on.
 */
export function shareRenewedHostSession(matchId: string): void {
  answerHostSessionRequests();
  const held = heldHostSession(matchId);
  if (held) channel?.postMessage({ renewed: held });
}

/** Opens this window's channel once; from then on it answers the others. */
export function answerHostSessionRequests(): void {
  if (channel !== null || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(CHANNEL_NAME);
  onCoopCredentialReplaced(shareRenewedHostSession);
  channel.onmessage = (event: MessageEvent<HandoverMessage>) => {
    if ('answer' in event.data) {
      takeAnswer(event.data.answer);
      return;
    }
    if ('renewed' in event.data) {
      takeRenewed(event.data.renewed);
      return;
    }
    const held = heldHostSession(event.data.ask);
    if (held) channel?.postMessage({ answer: held });
  };
}

/** Whether this window should ask: the host's and not signed in. */
export function lacksHostSession(matchId: string): boolean {
  return (
    readHostedCoopMatch(matchId) !== null &&
    readCoopCampaignToken(matchId) === null
  );
}

/**
 * Asks the other windows, once per match and page load, for the host's
 * sign-in. Resolves when it is stored here or nobody answered in time.
 */
export function requestHostSession(matchId: string): Promise<void> {
  const earlier = asked.get(matchId);
  if (earlier) return earlier;
  const request = new Promise<void>((resolve) => {
    answerHostSessionRequests();
    if (!channel) {
      resolve();
      return;
    }
    const timer = setTimeout(done, HOST_SESSION_ANSWER_MS);
    function done(): void {
      clearTimeout(timer);
      waiting.delete(matchId);
      resolve();
    }
    waiting.set(matchId, done);
    channel.postMessage({ ask: matchId });
  });
  asked.set(matchId, request);
  return request;
}
