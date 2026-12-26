/**
 * Disarm the campaign E2E override for a test row, then restore its caller's
 * environment. The adjacent guard test pins all runtime MEKSTATION_E2E_ names
 * so a new arm cannot silently bypass this named-key isolation.
 */
export function useCampaignE2eEnvironment(): void {
  let campaignArm: string | undefined;

  beforeEach(() => {
    campaignArm = process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY;
    delete process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY;
  });

  afterEach(() => {
    if (campaignArm === undefined) {
      delete process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY;
    } else {
      process.env.MEKSTATION_E2E_CAMPAIGN_JOURNAL_AUTHORITY = campaignArm;
    }
  });
}
