/**
 * Verifies the local player's seat in a hosted co-op mission before the
 * encounter page connects to it.
 *
 * The bearer is the one the co-op campaign entry already stored for the
 * campaign session; nothing new is minted, persisted or put in a URL. The
 * server's metadata for the public match id is the only source of seat
 * and side (`resolveCoopMissionEntry`).
 */
import { useCallback, useEffect, useState } from 'react';

import type { ICoopCampaignStoredToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';

import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  resolveCoopMissionEntry,
  type CoopMissionEntry,
} from '@/lib/campaign/coop/coopMissionEntry';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { decodeTokenFromWire } from '@/types/multiplayer/Player';

export interface ICoopMissionEntryPorts {
  /** The campaign's co-op session id, or null when it is not a co-op campaign. */
  readonly readSessionId: (
    campaignId: string,
    /** True once the player left; nothing is opened from then on. */
    hasLeft?: () => boolean,
  ) => Promise<string | null>;
  readonly readCredential: (
    sessionId: string,
  ) => ICoopCampaignStoredToken | null;
  readonly fetchImpl: typeof fetch;
  readonly now: () => number;
}

export interface ICoopMissionEntryInput {
  readonly gameSessionId: string | undefined;
  readonly encounterCampaignId: string | undefined;
  readonly routeCampaignId: string | null;
  readonly routeMissionId: string | null;
  readonly ports?: ICoopMissionEntryPorts;
}

export interface ICoopMissionCredential {
  readonly playerId: string;
  readonly wireToken: string;
  /** The campaign's co-op session the sign-in was stored under. */
  readonly sessionId: string;
}

export type CoopMissionEntryState =
  | { readonly kind: 'not-coop' }
  | { readonly kind: 'checking' }
  | (CoopMissionEntry & { readonly kind: 'tactical' } & {
      readonly credential: ICoopMissionCredential;
    })
  | Exclude<CoopMissionEntry, { readonly kind: 'tactical' }>;

async function readHeldCoopSessionId(
  campaignId: string,
  hasLeft: () => boolean = () => false,
): Promise<string | null> {
  // Loaded on demand: the campaign stores and the co-op runtime stay out of
  // the bundle of every encounter page that is not a hosted mission.
  const [
    { useCampaignStore: getCampaignStore },
    { stopOpeningAnother, useCampaignPersistenceStore },
    runtime,
  ] = await Promise.all([
    import('@/stores/campaign/useCampaignStore'),
    import('@/stores/campaign/useCampaignPersistenceStore'),
    import('@/lib/campaign/coop/coopRuntimeSession'),
  ]);
  if (hasLeft()) return null;
  const read = (): string | null | undefined => {
    const campaign = getCampaignStore().getState().campaign;
    if (campaign?.id !== campaignId) return undefined;
    return runtime.getCoopMatchId(campaign.coopSession) ?? null;
  };
  const held = read();
  if (held !== undefined) {
    stopOpeningAnother(campaignId);
    return held;
  }
  if (!(await useCampaignPersistenceStore.getState().loadCampaign(campaignId)))
    return null;
  return read() ?? null;
}

export const DEFAULT_COOP_MISSION_ENTRY_PORTS: ICoopMissionEntryPorts = {
  readSessionId: readHeldCoopSessionId,
  readCredential: readCoopCampaignToken,
  fetchImpl: (...args) => fetch(...args),
  now: () => Date.now(),
};

const refused = (
  reason: Extract<CoopMissionEntry, { kind: 'refused' }>['reason'],
): CoopMissionEntryState => ({ kind: 'refused', reason });

async function verifyCoopMissionEntry(
  matchId: string,
  campaignId: string,
  missionId: string,
  ports: ICoopMissionEntryPorts,
  hasLeft: () => boolean,
): Promise<CoopMissionEntryState> {
  const sessionId = await ports.readSessionId(campaignId, hasLeft);
  if (!sessionId) return refused('credential-required');
  const stored = ports.readCredential(sessionId);
  const token = stored ? decodeTokenFromWire(stored.wireToken) : null;
  if (!stored || !token || token.playerId !== stored.playerId)
    return refused('credential-required');
  const expiresAt = Date.parse(token.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= ports.now())
    return refused('credential-expired');

  let response: Response;
  try {
    response = await ports.fetchImpl(
      `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${stored.wireToken}` },
      },
    );
  } catch {
    return refused('unavailable');
  }
  if (response.status === 401) return refused('credential-refused');
  if (response.status === 404) return refused('not-a-participant');
  if (!response.ok) return refused('unavailable');
  const body = (await response.json().catch(() => null)) as {
    readonly meta?: unknown;
  } | null;
  const entry = resolveCoopMissionEntry(body?.meta, {
    matchId,
    campaignId,
    missionId,
    sessionId,
    playerId: stored.playerId,
  });
  return entry.kind === 'tactical'
    ? {
        ...entry,
        credential: {
          playerId: stored.playerId,
          wireToken: stored.wireToken,
          sessionId,
        },
      }
    : entry;
}

/** The page's verified entry into a hosted co-op mission; `retry` re-verifies. */
export function useCoopMissionEntry({
  gameSessionId,
  encounterCampaignId,
  routeCampaignId,
  routeMissionId,
  ports = DEFAULT_COOP_MISSION_ENTRY_PORTS,
}: ICoopMissionEntryInput): {
  readonly state: CoopMissionEntryState;
  readonly retry: () => void;
} {
  const isCoop = isCoopMissionMatchId(gameSessionId);
  const [state, setState] = useState<CoopMissionEntryState>(
    isCoop ? { kind: 'checking' } : { kind: 'not-coop' },
  );
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!isCoopMissionMatchId(gameSessionId)) {
      setState({ kind: 'not-coop' });
      return;
    }
    const campaignId = routeCampaignId ?? encounterCampaignId ?? null;
    if (
      !campaignId ||
      !routeMissionId ||
      (encounterCampaignId !== undefined && encounterCampaignId !== campaignId)
    ) {
      setState(refused('binding-mismatch'));
      return;
    }
    let cancelled = false;
    setState({ kind: 'checking' });
    void verifyCoopMissionEntry(
      gameSessionId,
      campaignId,
      routeMissionId,
      ports,
      () => cancelled,
    )
      .catch((): CoopMissionEntryState => refused('unavailable'))
      .then((next) => {
        if (!cancelled) setState(next);
      });
    return () => {
      cancelled = true;
    };
  }, [
    attempt,
    encounterCampaignId,
    gameSessionId,
    ports,
    routeCampaignId,
    routeMissionId,
  ]);

  return { state, retry };
}
