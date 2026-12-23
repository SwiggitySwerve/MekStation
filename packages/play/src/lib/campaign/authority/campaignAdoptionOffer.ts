/**
 * Whether a browser's campaign copy may be adopted by a server that has
 * never heard of it. Only a copy the browser REHYDRATED from storage is a
 * legacy copy. A campaign created this session that has simply not been
 * saved yet is new, and belongs on the ordinary create path.
 *
 * @spec openspec/changes/design-campaign-authority-and-sync/design.md (D8, D10)
 */

/**
 * What the client should do with a browser copy whose server lookup just
 * came back. The rehydration mark is the browser's own honest report of
 * where the copy came from; it is never a claim about the server.
 */
export type CampaignAdoptionOffer =
  | { readonly kind: 'adoptable' }
  | { readonly kind: 'already-adopted' }
  | { readonly kind: 'no-legacy-copy' };

export interface ICampaignAdoptionOfferInput {
  /** The campaign the browser currently holds, if any. */
  readonly browserCampaignId: string | null;
  /** Id the campaign store marked as storage-rehydrated, if any. */
  readonly rehydratedCampaignId: string | null;
  /** What the server said about this id. */
  readonly serverLookup: 'found' | 'absent';
  /** The id being resolved (the route's campaign). */
  readonly campaignId: string;
}

/**
 * Decide whether a legacy adoption should be offered. Adoption is offered
 * only when all three hold: the browser is holding THIS campaign, that
 * copy arrived by storage rehydration, and the server does not have it.
 */
export function evaluateCampaignAdoptionOffer(
  input: ICampaignAdoptionOfferInput,
): CampaignAdoptionOffer {
  if (input.serverLookup === 'found') {
    return { kind: 'already-adopted' };
  }
  if (input.browserCampaignId !== input.campaignId) {
    return { kind: 'no-legacy-copy' };
  }
  // An in-session creation is new, not legacy: it has no prior history to
  // import and belongs on the create path's journal-native genesis.
  if (input.rehydratedCampaignId !== input.campaignId) {
    return { kind: 'no-legacy-copy' };
  }
  return { kind: 'adoptable' };
}
