/**
 * How a second window of the host's browser gets the host's co-op sign-in.
 *
 * The sign-in lives in one window's session storage and is never written to
 * disk. A window that this browser remembers as the host's but that holds no
 * sign-in asks the browser's other windows for it; one that holds it answers.
 * Both sides are pages of this site in the same browser profile.
 */

import {
  clearCoopCampaignToken,
  readCoopCampaignToken,
  readHostedCoopMatch,
  storeCoopCampaignToken,
  type ICoopCampaignStoredToken,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

import { rememberCoopCredential } from './localSeatCredentialStore';

const CHANNEL_NAME = 'mekstation-host-session';

/** How long a window waits for another window's answer before going on. */
export const HOST_SESSION_ANSWER_MS = 500;

type HandoverMessage =
  | { readonly ask: string }
  | { readonly answer: ICoopCampaignStoredToken };

let channel: BroadcastChannel | null = null;
/** The matches this window waits for, each with what ends the wait. */
const waiting = new Map<string, () => void>();
const asked = new Map<string, Promise<void>>();

/** This window's unexpired sign-in as the remembered host of `matchId`. */
function heldHostSession(matchId: string): ICoopCampaignStoredToken | null {
  const token = readCoopCampaignToken(matchId);
  return token && isLiveHostSession(token) ? token : null;
}

function isLiveHostSession(token: ICoopCampaignStoredToken): boolean {
  const expiresAt = decodeTokenFromWire(token.wireToken)?.expiresAt;
  return (
    token.playerId === readHostedCoopMatch(token.matchId) &&
    Date.parse(expiresAt ?? '') > Date.now()
  );
}

/** Keeps another window's answer, if this window asked and still has none. */
function takeAnswer(token: ICoopCampaignStoredToken): void {
  const done = waiting.get(token.matchId);
  if (!done || !isLiveHostSession(token)) return;
  if (readCoopCampaignToken(token.matchId) === null) {
    storeCoopCampaignToken(token);
    try {
      // Only the browser's primary identity can host.
      rememberCoopCredential(token.matchId, 'primary', token.playerId);
    } catch {
      clearCoopCampaignToken(token.matchId);
    }
  }
  done();
}

/** Opens this window's channel once; from then on it answers the others. */
export function answerHostSessionRequests(): void {
  if (channel !== null || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event: MessageEvent<HandoverMessage>) => {
    if ('answer' in event.data) {
      takeAnswer(event.data.answer);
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
