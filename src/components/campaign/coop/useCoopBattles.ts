import { useCallback, useEffect, useRef, useState } from 'react';

import type { ICoopSession } from '@/types/campaign/CoopSession';

import {
  coopBattlesSchema,
  type CoopBattle,
} from '@/lib/campaign/coop/coopBattles';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { readGuestCampaignAgain } from '@/stores/campaign/coopCampaignProjection';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/** How often the list is read again while a battle is on it. */
const REFRESH_MS = 10_000;
/** The same while the server settles one. */
const SETTLING_REFRESH_MS = 2_000;

/**
 * The session's launched battles that the campaign does not count yet. When
 * one leaves the list its result is on the saved campaign, so the campaign is
 * read again, unless this page holds unsaved changes. The first list does the
 * same, because a battle may have been counted while no page was looking.
 */
export function useCoopBattles(
  campaignId: string | undefined,
  session: ICoopSession | undefined,
): {
  readonly battles: readonly CoopBattle[];
  readonly refresh: () => Promise<void>;
} {
  const matchId = getCoopMatchId(session);
  const [battles, setBattles] = useState<readonly CoopBattle[]>([]);
  const seen = useRef<readonly CoopBattle[] | null>(null);

  // A failed read keeps the last list; the next one tries again.
  const refresh = useCallback(async (): Promise<void> => {
    const token = matchId ? readCoopCampaignToken(matchId) : null;
    if (!campaignId || !matchId || !token) return;
    try {
      const response = await fetch(
        `/api/multiplayer/matches/${encodeURIComponent(matchId)}/battles`,
        { headers: { Authorization: `Bearer ${token.wireToken}` } },
      );
      if (!response.ok) return;
      const parsed = coopBattlesSchema.safeParse(await response.json());
      if (!parsed.success) return;
      const next = parsed.data.battles;
      const counted =
        !seen.current ||
        seen.current.some(
          (battle) => !next.some(({ matchId: id }) => id === battle.matchId),
        );
      seen.current = next;
      setBattles(next);
      const { dirty } = useCampaignPersistenceStore.getState();
      if (counted && !dirty) await readGuestCampaignAgain(campaignId);
    } catch {
      return;
    }
  }, [campaignId, matchId]);

  useEffect(() => {
    seen.current = null;
    setBattles([]);
    void refresh();
  }, [refresh]);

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

  return { battles, refresh };
}
