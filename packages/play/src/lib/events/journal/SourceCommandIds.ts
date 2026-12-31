/**
 * Command ids share one key across the streams in a journal. These prefixes,
 * including the colon, belong to the writers that build their own keys.
 * Existing receipts depend on the spelling of each prefix.
 */
export enum SourceCommandPrefix {
  HostBatch = 'campaign-cmd:',
  Intent = 'campaign-intent:',
  Launch = 'campaign-mission-launched:',
  Outcome = 'campaign-outcome:',
  Genesis = 'campaign-genesis:',
  Checkpoint = 'campaign-checkpoint:',
  Baseline = 'campaign-baseline:',
  Replica = 'campaign-replica:',
  ReplicaRules = 'campaign-replica-rules:',
  PilotPurchase = 'pilot-purchase:',
}
