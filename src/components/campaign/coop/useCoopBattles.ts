import { useEffect, useMemo, useRef, useState } from 'react';

import type { ICoopSession } from '@/types/campaign/CoopSession';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { campaignEventFromMessage } from '@/lib/campaign/coop/campaignSyncTransport';
import {
  coopBattlesSchema,
  type CoopBattle,
} from '@/lib/campaign/coop/coopBattles';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { readSavedCampaignAgain } from '@/stores/campaign/campaignWindowSync';
import { readGuestCampaignAgain } from '@/stores/campaign/coopCampaignProjection';
import { getCoopMatchId } from '@/types/campaign/CoopSession';
import { oneAtATime } from '@/utils/oneAtATime';

/** How often the list is read again while a battle is on it. */
const REFRESH_MS = 10_000;
/** The same while the server settles one. */
const SETTLING_REFRESH_MS = 2_000;
/** After a launch, the time the host's page gets to link the battle. */
const LINK_MS = 2_000;

/**
 * Whether a frame of the campaign's connection can change the list: a battle
 * was launched or counted, or the connection starts over from a baseline and
 * may have missed either.
 */
export function promptsBattlesRead(message: IServerMessage): boolean {
  const event = campaignEventFromMessage(message);
  return (
    event?.type === 'CampaignMissionLaunched' ||
    event?.type === 'BattleResultRecorded' ||
    (event?.type === 'CampaignSnapshotPublished' && event.sequence < 0)
  );
}

/**
 * The session's launched battles that the campaign does not count yet. When
 * one leaves the list its result is on the saved campaign, so the campaign is
 * read again, unless the host has made an unsaved change. The first list does the
 * same, because a battle may have been counted while no page was looking.
 */
export function useCoopBattles(
  campaignId: string | undefined,
  session: ICoopSession | undefined,
): {
  readonly battles: readonly CoopBattle[];
  /** The last read failed, so a battle may run that is not on the list. */
  readonly unchecked: boolean;
  readonly refresh: () => Promise<void>;
} {
  const matchId = getCoopMatchId(session);
  const guest = session?.mode === 'guest';
  const [battles, setBattles] = useState<readonly CoopBattle[]>([]);
  const [unchecked, setUnchecked] = useState(false);
  const seen = useRef<readonly CoopBattle[] | null>(null);
  const shownMatch = useRef<string | undefined>(undefined);

  // A failed read keeps the last list; the next one tries again. The answer
  // for a session the page has left, or for a closed page, is dropped.
  const refresh = useMemo(
    () =>
      oneAtATime(
        async (signal): Promise<void> => {
          const token = matchId ? readCoopCampaignToken(matchId) : null;
          if (!campaignId || !matchId || !token) return;
          const failed = (): void => {
            if (shownMatch.current === matchId) setUnchecked(true);
          };
          try {
            const response = await fetch(
              `/api/multiplayer/matches/${encodeURIComponent(matchId)}/battles`,
              {
                headers: { Authorization: `Bearer ${token.wireToken}` },
                signal,
              },
            );
            // Not an open session: no battle of it runs.
            if (response.status === 404) {
              if (shownMatch.current === matchId) setUnchecked(false);
              return;
            }
            if (!response.ok) return failed();
            const parsed = coopBattlesSchema.safeParse(await response.json());
            if (!parsed.success) return failed();
            if (shownMatch.current !== matchId) return;
            setUnchecked(false);
            const next = parsed.data.battles;
            const counted =
              !seen.current ||
              seen.current.some(
                (battle) =>
                  !next.some(({ matchId: id }) => id === battle.matchId),
              );
            seen.current = next;
            setBattles(next);
            if (!counted) return;
            await (
              guest
                ? readGuestCampaignAgain(campaignId)
                : readSavedCampaignAgain(campaignId)
            ).catch(() => undefined);
          } catch {
            failed();
          }
        },
        () => shownMatch.current === matchId,
      ),
    [campaignId, guest, matchId],
  );

  useEffect(() => {
    shownMatch.current = matchId;
    seen.current = null;
    setBattles([]);
    setUnchecked(false);
    void refresh();
    return () => {
      shownMatch.current = undefined;
    };
  }, [matchId, refresh]);

  const open = battles.some(({ state }) => state !== 'no-result');
  const settling = battles.some(
    ({ settlement }) => settlement?.state === 'running',
  );
  useEffect(() => {
    if (!open) return undefined;
    const timer = setInterval(
      () => void refresh(),
      settling ? SETTLING_REFRESH_MS : REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [open, refresh, settling]);

  const unlinked = battles.some(
    ({ state, encounterId }) => state === 'fighting' && !encounterId,
  );
  useEffect(() => {
    if (!unlinked) return undefined;
    const timer = setTimeout(() => void refresh(), LINK_MS);
    return () => clearTimeout(timer);
  }, [refresh, unlinked]);

  return { battles, unchecked, refresh };
}
