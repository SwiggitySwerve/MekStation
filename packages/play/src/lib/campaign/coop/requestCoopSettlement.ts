import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';

/**
 * Asks the server to fight a launched co-op battle to its end without anyone
 * playing it. Resolves once the battle is under way; the session's battle list
 * says how far it is. Rejects with what the player should read.
 */
export async function requestCoopSettlement(
  sessionId: string,
  missionMatchId: string,
): Promise<void> {
  const token = readCoopCampaignToken(sessionId);
  if (!token) throw new Error('Your co-op sign-in is missing or has expired.');
  const response = await fetch(
    `/api/multiplayer/matches/${encodeURIComponent(missionMatchId)}/settle`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token.wireToken}` },
    },
  );
  if (response.ok) return;
  const { error } = (await response.json().catch(() => ({}))) as {
    readonly error?: string;
  };
  throw new Error(
    error ?? `The server did not settle the battle (${response.status}).`,
  );
}
