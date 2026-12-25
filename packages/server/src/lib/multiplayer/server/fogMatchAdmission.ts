import type {
  IMatchConfig,
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';

import { nowIso } from '@/types/multiplayer/Protocol';

/** Fixed, secret-free refusal reason for a record that hides something. */
export const FOG_REFUSAL = 'fog-projection-unavailable';

/**
 * Whether the record of a match holds what its members may not all read. An
 * unknown configuration counts as hiding. A config without the flag does not.
 */
export function hidesInformation(config: IMatchConfig | undefined): boolean {
  return config === undefined || config.fogOfWar === true;
}

/**
 * Whether the full record stays closed to everybody but the server. A match
 * with hidden information is told to its members as frames (`fogFrames.ts`)
 * while it runs; the record opens once it is over.
 */
export function recordIsClosed(
  meta: Pick<IMatchMeta, 'config' | 'status'> | undefined,
): boolean {
  if (!hidesInformation(meta?.config)) return false;
  return meta?.config === undefined || meta.status !== 'completed';
}

/** Fixed, secret-free reason when fog configuration cannot be read. */
export const FOG_CONFIG_UNAVAILABLE = 'match configuration unavailable';

/** Unknown config (WS 1008) or unreadable config (WS 1011). */
export type FogRefusal = 'policy' | 'unavailable';

async function readConfig(
  store: Pick<IMatchStore, 'getMatchMeta'>,
  matchId: string,
): Promise<{ readonly config: IMatchConfig | undefined } | null> {
  try {
    return { config: (await store.getMatchMeta(matchId)).config };
  } catch {
    return null;
  }
}

/**
 * Why a socket may not be served, or `false`. Without its configuration
 * nobody knows what the match hides, so nothing is sent.
 */
export async function socketRefusal(
  store: Pick<IMatchStore, 'getMatchMeta'>,
  matchId: string,
): Promise<false | FogRefusal> {
  const read = await readConfig(store, matchId);
  if (read === null) return 'unavailable';
  return read.config === undefined ? 'policy' : false;
}

/** The same for the channel between two devices, which has no frames. */
export async function peerChannelRefusal(
  store: Pick<IMatchStore, 'getMatchMeta'>,
  matchId: string,
): Promise<false | FogRefusal> {
  const read = await readConfig(store, matchId);
  if (read === null) return 'unavailable';
  return hidesInformation(read.config) ? 'policy' : false;
}

/**
 * Terminal refusal for one socket. Call only after membership; never
 * interpolate configuration or payloads. Policy is final: a typed Close
 * (the client stops reconnecting) then WS 1008. An unreadable config is
 * transient: a typed Error, which the client does not treat as terminal,
 * then WS 1011, so it reconnects and resumes from its delivery cursor.
 * Nothing was numbered for the withheld frame, so the resume replays it.
 */
export function refuseFogSocket(
  socket: IMatchSocket,
  matchId: string,
  refusal: FogRefusal = 'policy',
): void {
  const policy = refusal === 'policy';
  const reason = policy ? FOG_REFUSAL : FOG_CONFIG_UNAVAILABLE;
  try {
    socket.send(
      JSON.stringify(
        policy
          ? {
              kind: 'Close',
              matchId,
              ts: nowIso(),
              code: 'AUTH_REJECTED',
              reason,
            }
          : {
              kind: 'Error',
              matchId,
              ts: nowIso(),
              code: 'INTERNAL_ERROR',
              reason,
            },
      ),
    );
  } catch {
    // Closing/detaching still applies when the transport cannot accept a frame.
  }
  try {
    socket.close(policy ? 1008 : 1011, reason);
  } catch {
    // Caller still detaches server-side bookkeeping.
  }
}
