/**
 * Consuming-device replica durable store (design D6, task 2.3).
 *
 * STRUCTURAL LAW: this facade writes only campaign-replica streams.
 * Source campaign appends and grant-store mutation live elsewhere.
 * @spec openspec/specs/campaign-replication/spec.md
 */

export { SQLiteCampaignReplicaStore } from './SQLiteCampaignReplicaStore';
export {
  CAMPAIGN_REPLICA_STREAM_TYPE,
  campaignReplicaStreamId,
  REPLICA_INVALID_INTENT_REASON,
  REPLICA_OFFLINE_REFUSAL_REASON,
} from '@/lib/campaign/replica/campaignReplicaTypes';
export type {
  CampaignReplicaChainVerifyResult,
  CampaignReplicaClock,
  CampaignReplicaConnectionStatus,
  CampaignReplicaFold,
  CampaignReplicaIngestFault,
  CampaignReplicaIngestResult,
  CampaignReplicaMutationResult,
  CampaignReplicaRulesRecordResult,
  ICampaignReplicaCommittedRules,
  ICampaignReplicaEnvelope,
  ICampaignReplicaMutationIntent,
  ICampaignReplicaReadResult,
  IDeliveryCursor,
} from '@/lib/campaign/replica/campaignReplicaTypes';
export { evaluateReplicaMutationIntent } from '@/lib/campaign/replica/campaignReplicaOffline';
export { planCampaignReplicaIngest } from '@/lib/campaign/replica/planCampaignReplicaIngest';
export { verifyCampaignReplicaStoredChain } from '@/lib/campaign/replica/verifyCampaignReplicaChain';
export {
  canonicalReplicaDeliveryIdentity,
  parseCampaignReplicaEnvelope,
  replicaEnvelopeToDeliveryItem,
} from '@/lib/campaign/replica/campaignReplicaEnvelope';
