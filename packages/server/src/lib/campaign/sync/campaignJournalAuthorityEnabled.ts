import { CAMPAIGN_JOURNAL_AUTHORITY_ENABLED } from './JournalCampaignEventStore';

/**
 * Whether a create or adoption writes the journal genesis and the
 * journal-native marker, and co-op creation runs its genesis-branch step:
 * the production constant, with no override.
 */
export function isCampaignJournalAuthorityEnabled(): boolean {
  return CAMPAIGN_JOURNAL_AUTHORITY_ENABLED;
}
