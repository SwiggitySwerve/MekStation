/**
 * Phase 5 read-only delivery verification over offline copies. See
 * README.md in this folder.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-replication/spec.md
 */
export {
  inventoryAndVerifyDelivery,
  verifyCopiedDelivery,
} from './verifyCopiedDelivery';
export {
  COPIED_DELIVERY_FORMAT,
  DeliveryIssueCode,
  DeliveryIssueSeverity,
  severityOf,
} from './deliveryTypes';
export type {
  ICopiedDeliveryCounts,
  ICopiedDeliveryInput,
  ICopiedDeliveryVerification,
  IDeliveryIssue,
  IHostedDeliveryCounts,
} from './deliveryTypes';
