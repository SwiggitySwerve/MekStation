/**
 * What a guest of a co-op campaign may ask through the home door, besides what
 * every guest may (homeDoorPolicy.ts): the campaign's own pages, the data
 * those pages read, and the battles launched from this campaign's session.
 *
 * Lists of what else the host has saved (campaigns, forces, pilots, designs)
 * are not here, and the encounter routes answer a door guest only for this
 * campaign's own. A co-op match checks the bearer against its own players.
 */

import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';

/** The campaign the door is open for. */
export interface IDoorCampaign {
  /** The co-op session's match id. */
  readonly matchId: string;
  readonly roomCode: string;
  readonly campaignId: string;
}

/**
 * Set by the door on a guest's request to the campaign the door is open for,
 * empty for a battle; whatever the guest sent is dropped.
 */
export const DOOR_GUEST_HEADER = 'x-mekstation-door-guest';

/** The campaign pages the guest's own navigation leads to. */
const PAGES =
  /^(personnel|forces|missions|starmap|mech-bay|repair-bay|medical-bay|salvage|hiring|finances|contract-market|standing|unit-market|acquisitions|prestige-morale|options|log|missions\/[\w.-]+\/launch)$/;
const BATTLE_PAGE = /^\/gameplay\/encounters\/[\w-]+(\/pre-battle)?$/;
/** Names Next gives a meaning of its own. */
const NEXT_QUERY = /[?&](_|nxt)/i;

/** The query as pairs, or null when a name is given twice. */
function pairsOf(query: string): ReadonlyMap<string, string> | null {
  const pairs = Array.from(new URLSearchParams(query));
  const names = new Map(pairs);
  return names.size === pairs.length ? names : null;
}

const only = (
  query: ReadonlyMap<string, string>,
  expected: Readonly<Record<string, string>>,
): boolean =>
  query.size === Object.keys(expected).length &&
  Object.entries(expected).every(([name, value]) => query.get(name) === value);

/** A page of this campaign, or of a battle; the page asks for its data itself. */
export function isCampaignPage(
  path: string,
  query: string,
  campaign: IDoorCampaign,
): boolean {
  if (NEXT_QUERY.test(query)) return false;
  const home = `/gameplay/campaigns/${campaign.campaignId}`;
  return (
    path === home ||
    (path.startsWith(`${home}/`) && PAGES.test(path.slice(home.length + 1))) ||
    BATTLE_PAGE.test(path)
  );
}

/** Data the campaign's pages read for this guest. */
export function isCampaignRequest(
  method: string | undefined,
  path: string,
  query: string,
  campaign: IDoorCampaign,
  playerId: string,
): boolean {
  const asked = pairsOf(query);
  if (!asked) return false;
  const own = `/api/campaigns/${campaign.campaignId}`;
  if (method === 'POST')
    return (
      path === `${own}/battle-rules` &&
      only(asked, { sessionId: campaign.matchId })
    );
  if (method !== 'GET') return false;
  if (path === `/api/multiplayer/invites/${campaign.roomCode}`)
    return only(asked, { campaignIdentity: '1' });
  if (path === `${own}/activity`)
    return only(asked, {
      sessionId: campaign.matchId,
      participantId: playerId,
    });
  // The route itself takes only a design this campaign's roster names.
  if (path === `${own}/assigned-design`) return true;
  if (path === '/api/encounters') return asked.size === 0;
  if (path === '/api/units')
    return asked.size === 0 || only(asked, { includeBV: 'true' });
  const encounter =
    /^\/api\/encounters\/(?!seed-samples$)[\w-]+(\/validate|\/battle-rules)?$/;
  const [, part] = encounter.exec(path) ?? [];
  if (part === '/battle-rules')
    return only(asked, { campaignId: campaign.campaignId });
  if (asked.size > 0) return false;
  const match = /^\/api\/multiplayer\/matches\/([\w-]+)$/.exec(path)?.[1];
  return (
    path === own ||
    path === `${own}/head` ||
    // Who is in the session, so the guest reads who picked which force.
    path === `/api/multiplayer/matches/${campaign.matchId}/participants` ||
    // The battles running now; the route itself asks whether they are a member.
    path === `/api/multiplayer/matches/${campaign.matchId}/battles` ||
    path === '/api/units/custom/combat-catalog' ||
    encounter.test(path) ||
    (match !== undefined && isCoopMissionMatchId(match))
  );
}
