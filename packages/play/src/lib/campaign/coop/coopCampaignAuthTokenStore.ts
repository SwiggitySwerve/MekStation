export interface ICoopCampaignStoredToken {
  readonly matchId: string;
  readonly playerId: string;
  readonly wireToken: string;
  readonly displayName: string;
}

const STORAGE_PREFIX = 'mekstation.coopCampaign.token.';

function storageKey(matchId: string): string {
  return `${STORAGE_PREFIX}${matchId}`;
}

function getSessionStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  return window.sessionStorage ?? null;
}

export function storeCoopCampaignToken(token: ICoopCampaignStoredToken): void {
  const storage = getSessionStorage();
  if (!storage) return;
  storage.setItem(storageKey(token.matchId), JSON.stringify(token));
}

export function readCoopCampaignToken(
  matchId: string | null | undefined,
): ICoopCampaignStoredToken | null {
  if (!matchId) return null;
  const storage = getSessionStorage();
  if (!storage) return null;
  const raw = storage.getItem(storageKey(matchId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ICoopCampaignStoredToken>;
    if (
      parsed.matchId === matchId &&
      typeof parsed.playerId === 'string' &&
      typeof parsed.wireToken === 'string' &&
      typeof parsed.displayName === 'string'
    ) {
      return {
        matchId,
        playerId: parsed.playerId,
        wireToken: parsed.wireToken,
        displayName: parsed.displayName,
      };
    }
  } catch {
    // ignore malformed session storage
  }
  storage.removeItem(storageKey(matchId));
  return null;
}

export function clearCoopCampaignToken(matchId: string): void {
  getSessionStorage()?.removeItem(storageKey(matchId));
}

/** localStorage key prefix of the remembered host; scenario packs seed it. */
export const HOSTED_COOP_MATCH_KEY_PREFIX = 'mekstation.coopCampaign.host.';

/**
 * Remember, across tabs and browser restarts, that `playerId` hosts
 * `matchId` from this browser. Holds no credential: it only decides which
 * controls are drawn, and the server checks every request behind them.
 */
export function rememberHostedCoopMatch(
  matchId: string,
  playerId: string,
): void {
  if (typeof window === 'undefined') return;
  window.localStorage?.setItem(
    `${HOSTED_COOP_MATCH_KEY_PREFIX}${matchId}`,
    playerId,
  );
}

/** The player this browser is remembered to host `matchId` as, or null. */
export function readHostedCoopMatch(matchId: string): string | null {
  if (typeof window === 'undefined') return null;
  return (
    window.localStorage?.getItem(`${HOSTED_COOP_MATCH_KEY_PREFIX}${matchId}`) ??
    null
  );
}
