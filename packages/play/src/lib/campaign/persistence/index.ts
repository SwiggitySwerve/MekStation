/**
 * Campaign persistence module barrel
 *
 * Serialization, schema migration, and envelope helpers for server-side
 * campaign persistence.
 */

export {
  buildSerializedCampaign,
  toCampaignSummary,
  withoutCampaignHouseRules,
} from './campaignEnvelope';
export {
  CAMPAIGN_LIST_OMISSIONS_HEADER,
  decodeCampaignListOmissions,
  encodeCampaignListOmissions,
  readCampaignListOmissionsFromResponse,
  type CampaignListOmissionReason,
  type ICampaignListOmission,
  type ICampaignListResult,
} from './campaignListOmissions';
export { migrateSerializedCampaign } from './campaignMigration';
export { getDeviceId } from './deviceId';
export {
  deserializeCampaignBody,
  serializeCampaign,
} from './serializeCampaign';
