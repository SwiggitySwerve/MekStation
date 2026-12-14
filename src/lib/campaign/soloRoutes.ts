/** @spec openspec/specs/campaign-combat-loop/spec.md */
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
