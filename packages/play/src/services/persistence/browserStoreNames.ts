/**
 * The localStorage names and versions of the persisted browser stores. The
 * stores write under them, and the browser-store inventory reads them back
 * without loading a store.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
export const AWARD_STORE_PERSIST_NAME = 'mekstation-awards';
export const AWARD_STORE_PERSIST_VERSION = 2;

export const CAMPAIGN_ROSTER_STORE_NAME = 'campaign-roster-store';
export const CAMPAIGN_ROSTER_STORE_VERSION = 3;
