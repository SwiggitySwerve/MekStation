/** The campaign route refuses a Solo campaign with this code. */
export const SOLO_CAMPAIGN_CODE = 'SOLO_CAMPAIGN';

export function soloOperationsPath(
  campaignId: string,
  matchId?: string,
): string {
  const path =
    '/gameplay/campaigns/' + encodeURIComponent(campaignId) + '/operations';
  return matchId ? path + '?matchId=' + encodeURIComponent(matchId) : path;
}

/** The cookie path must match the fetch URL exactly, including encoded IDs. */
export function soloApiPath(campaignId: string, matchId?: string): string {
  const path = '/api/campaigns/' + encodeURIComponent(campaignId) + '/solo';
  return matchId ? path + '?matchId=' + encodeURIComponent(matchId) : path;
}
