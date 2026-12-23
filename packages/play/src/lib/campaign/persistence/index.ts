/**
 * Campaign persistence module barrel
 *
 * Serialization, schema migration, and envelope helpers for server-side
 * campaign persistence.
 *
 * @spec openspec/changes/add-campaign-persistence/specs/campaign-persistence/spec.md
 */

export {
  CAMPAIGN_DATE_FIELDS,
  CAMPAIGN_MAP_FIELDS,
  type CampaignDateField,
  type CampaignDateKeys,
  type CampaignMapField,
  type CampaignMapKeys,
  type KeysOfType,
} from './campaignFieldMap';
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
export {
  CURRENT_CAMPAIGN_SCHEMA_VERSION,
  migrateSerializedCampaign,
} from './campaignMigration';
export { getDeviceId } from '@/lib/campaign/persistence/deviceId';
export {
  deserializeCampaignBody,
  serializeCampaign,
} from './serializeCampaign';
