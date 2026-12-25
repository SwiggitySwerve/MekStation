/** How large one campaign may be when it is sent to the server. */
const CAMPAIGN_SAVE_MIB = 16;

/** For the route that saves a campaign, `/api/campaigns/[id]`. */
export const CAMPAIGN_SAVE_BODY_LIMIT = `${CAMPAIGN_SAVE_MIB}mb` as const;
/** The same in bytes; a campaign's JSON is close to one byte a character. */
export const CAMPAIGN_SAVE_MAX_BYTES = CAMPAIGN_SAVE_MIB * 1024 * 1024;
