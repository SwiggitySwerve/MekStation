import { useCallback, useEffect, useState } from 'react';

import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  coopParticipantsSchema,
  type CoopParticipant,
  type CoopParticipants,
} from '@/lib/campaign/coop/coopParticipants';

/** How often the list is read again, so joins and drops show up. */
const REFRESH_MS = 10_000;

/**
 * What a player with no known name is called: 'Guest', or 'Guest 2' and so
 * on by place in `guestIds` when that holds more than one.
 */
export function guestName(
  participantId: string,
  guestIds: readonly string[],
): string {
  const at = guestIds.indexOf(participantId);
  return guestIds.length > 1 && at >= 0 ? `Guest ${at + 1}` : 'Guest';
}

export function coopMemberName(member: CoopParticipant): string {
  if (member.displayName) return member.displayName;
  return member.isGameMaster ? 'You' : 'Guest';
}

/** Number the unnamed guests by their place among all guests. */
function nameGuests(list: CoopParticipants): CoopParticipants {
  const guestIds = list.participants
    .filter((member) => !member.isGameMaster)
    .map((member) => member.participantId);
  return {
    ...list,
    participants: list.participants.map((member) =>
      member.isGameMaster || member.displayName
        ? member
        : {
            ...member,
            displayName: guestName(member.participantId, guestIds),
          },
    ),
  };
}

/** The host's list of who is in the session; null without a `matchId`. */
export function useCoopParticipants(matchId: string | undefined): {
  readonly list: CoopParticipants | null;
  readonly refresh: () => Promise<void>;
} {
  const [list, setList] = useState<CoopParticipants | null>(null);

  // A failed read keeps the last list; the next one tries again.
  const refresh = useCallback(async (): Promise<void> => {
    const token = matchId ? readCoopCampaignToken(matchId) : null;
    if (!matchId || !token) return;
    try {
      const response = await fetch(
        `/api/multiplayer/matches/${encodeURIComponent(matchId)}/participants`,
        { headers: { Authorization: `Bearer ${token.wireToken}` } },
      );
      if (!response.ok) return;
      const parsed = coopParticipantsSchema.safeParse(await response.json());
      if (parsed.success) setList(nameGuests(parsed.data));
    } catch {
      return;
    }
  }, [matchId]);

  useEffect(() => {
    setList(null);
    if (!matchId) return undefined;
    void refresh();
    const timer = setInterval(() => void refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [matchId, refresh]);

  return { list, refresh };
}
