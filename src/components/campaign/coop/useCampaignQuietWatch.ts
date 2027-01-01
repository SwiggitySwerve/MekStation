/**
 * Quiet-window watch on a campaign transport bound to the mounted campaign:
 * a binding that hears no campaign frame within QUIET_WINDOW_MS closes the
 * transport and rejoins. Rejoins are bounded per mounted campaign seat
 * (CF-H7).
 */

import { useCallback, useRef, useState } from 'react';

import {
  campaignEventFromMessage,
  campaignOpeningRefusal,
  type ICampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { hasCoopAccessEnded } from '@/lib/campaign/coop/coopSessionEnded';
import {
  HEARTBEAT_TIMEOUT_MS,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

/** How long a bound view waits for its first campaign frame. */
export const QUIET_WINDOW_MS = HEARTBEAT_TIMEOUT_MS;

export interface ICampaignQuietWatchBinding {
  readonly transport: ICampaignSyncTransport;
  readonly campaignId: string;
  /** The page lacks frames this transport had: wait for one in any case. */
  readonly behind?: boolean;
}

export interface ICampaignQuietWatch {
  /** Hears one frame off the stream; a campaign event ends the window. */
  readonly consume: (message: IServerMessage) => void;
  /** Ends the binding: it rejoins no more. */
  readonly dispose: () => void;
}

/**
 * CF-G3: the transport cursor each transport stood at when a binding last
 * heard one of its campaign frames. A rebind arms no new window while the
 * transport is still there: every frame it dispatched reached a binding. A
 * first frame, or one that arrives while nothing is bound, leaves no
 * matching mark, so that rebind keeps its window.
 */
const heardAt = new WeakMap<ICampaignSyncTransport, number>();

/** Automatic quiet-window rejoins per mounted seat episode (CF-H7/CF-G4). */
const QUIET_RETRIES = 2;
const SYNC_EXHAUSTED =
  'Campaign sync could not connect. Reload this campaign to try again.';

function bindCampaignQuietWatch(
  { transport, campaignId, behind }: ICampaignQuietWatchBinding,
  /** A quiet window elapsed and the transport is closed. */
  onQuiet: () => void,
  onRefused: (reason: string) => void,
): ICampaignQuietWatch {
  const active = transport.campaignId === campaignId;
  const quiet =
    active &&
    !transport.hasGuestView?.() &&
    (behind || heardAt.get(transport) !== transport.lastSeq())
      ? setTimeout(() => {
          transport.close();
          onQuiet();
        }, QUIET_WINDOW_MS)
      : undefined;
  const stop = (): void => clearTimeout(quiet);

  return {
    consume: (message) => {
      const refusal = campaignOpeningRefusal(message);
      if (refusal && active) {
        stop();
        onRefused(refusal);
        return;
      }
      // A server waiting for its game master may send no campaign yet, and one
      // that ended this player's access sends none any more.
      if (
        !active ||
        (message.kind !== 'MatchPaused' &&
          !hasCoopAccessEnded(transport.matchId) &&
          !(message.kind === 'CampaignForcesChanged' && message.viewId) &&
          !campaignEventFromMessage(message))
      )
        return;
      heardAt.set(transport, transport.lastSeq());
      stop();
    },
    dispose: stop,
  };
}

/**
 * Binds each connected transport; `rejoins` changes so the effects reconnect.
 * One recovery episode per mounted seat (campaign, match, player) spans its
 * replacement transports. It is hook-local: a remount, reloading the
 * campaign, is the explicit retry and starts a fresh episode.
 */
export function useCampaignQuietWatch(
  campaignId: string | undefined,
  matchId: string | undefined,
): {
  readonly rejoins: number;
  readonly recoveryError: string | null;
  readonly bind: (binding: ICampaignQuietWatchBinding) => ICampaignQuietWatch;
} {
  const [rejoins, setRejoins] = useState(0);
  const [failure, setFailure] = useState<{
    campaignId: string;
    matchId: string;
    reason: string;
  } | null>(null);
  const episode = useRef({ key: '', retries: 0 });
  const bind = useCallback((binding: ICampaignQuietWatchBinding) => {
    const { matchId, playerId } = binding.transport;
    const key = JSON.stringify([binding.campaignId, matchId, playerId]);
    if (episode.current.key !== key) {
      episode.current = { key, retries: 0 };
      setFailure(null);
    }
    const report = (reason: string) => {
      if (episode.current.key === key)
        setFailure({ campaignId: binding.campaignId, matchId, reason });
    };
    return bindCampaignQuietWatch(
      binding,
      () => {
        // An exhausted episode closes the unproductive socket and stops here.
        if (episode.current.key !== key) return;
        if (episode.current.retries >= QUIET_RETRIES) {
          report(SYNC_EXHAUSTED);
          return;
        }
        episode.current.retries += 1;
        setRejoins((count) => count + 1);
      },
      report,
    );
  }, []);
  const recoveryError =
    failure && failure.campaignId === campaignId && failure.matchId === matchId
      ? failure.reason
      : null;
  return { rejoins, recoveryError, bind };
}
