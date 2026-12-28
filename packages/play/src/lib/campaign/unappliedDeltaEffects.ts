/**
 * What a battle's unattributed player deltas (R3) add to the campaign: one
 * payload flag each, and one pending quarantine record each carrying the
 * delta itself (review N3). Pure: no store, no persistence, no clock. The
 * pure post-battle core plans these; the browser wrapper writes the records
 * to the device-local store at its commit point (quarantineUnappliedDeltas).
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type {
  ILegacyCombatStateFlag,
  IUnappliedDeltaQuarantineRecord,
} from '@/types/campaign/LegacyCombatStateMigration';

import {
  legacyCombatStateFlagKey,
  pendingQuarantineKey,
} from '@/types/campaign/LegacyCombatStateMigration';
import { itemAt } from '@/utils/indexed';

import type {
  IOutcomeUnitWritePlan,
  IUnappliedLegacyDelta,
} from './battleUnitManifest';

/** The payload flags for a battle's unapplied deltas. */
function unappliedDeltaFlags(
  unapplied: readonly IUnappliedLegacyDelta[],
  matchId: string,
): ILegacyCombatStateFlag[] {
  return unapplied.map(({ delta, reason, candidates }) => ({
    kind: 'unapplied-delta',
    sessionUnitId: delta.unitId,
    reason,
    candidateRosterUnitIds: [...candidates],
    matchIds: [matchId],
  }));
}

/** `existing` plus each added item whose key is not already present. */
function withNewByKey<T>(
  existing: readonly T[] | undefined,
  added: readonly T[],
  keyOf: (item: T) => string,
): readonly T[] {
  const known = new Set((existing ?? []).map(keyOf));
  return [
    ...(existing ?? []),
    ...added.filter((item) => !known.has(keyOf(item))),
  ];
}

/** The quarantine records (each carrying its delta) for a battle's unapplied deltas. */
function unappliedDeltaRecords(
  campaignId: string,
  matchId: string,
  unapplied: readonly IUnappliedLegacyDelta[],
  flags: readonly ILegacyCombatStateFlag[],
): IUnappliedDeltaQuarantineRecord[] {
  return unapplied.map(({ delta }, index) => ({
    source: 'unapplied-delta',
    campaignId,
    sessionUnitId: delta.unitId,
    matchId,
    delta,
    flag: itemAt(flags, index),
  }));
}

/**
 * What applying a battle's unapplied deltas adds to the campaign: their
 * flags and their pending quarantine records (each carrying its delta).
 */
export function unappliedDeltaEffects(
  campaign: Pick<
    ICampaign,
    'id' | 'legacyCombatStateFlags' | 'pendingQuarantineRecords'
  >,
  matchId: string,
  plan: Pick<IOutcomeUnitWritePlan, 'unapplied'>,
): {
  readonly records: readonly IUnappliedDeltaQuarantineRecord[];
  readonly campaignFields: Partial<
    Pick<ICampaign, 'legacyCombatStateFlags' | 'pendingQuarantineRecords'>
  >;
} {
  if (plan.unapplied.length === 0) return { records: [], campaignFields: {} };
  const flags = unappliedDeltaFlags(plan.unapplied, matchId);
  const records = unappliedDeltaRecords(
    campaign.id,
    matchId,
    plan.unapplied,
    flags,
  );
  return {
    records,
    campaignFields: {
      legacyCombatStateFlags: withNewByKey(
        campaign.legacyCombatStateFlags,
        flags,
        legacyCombatStateFlagKey,
      ),
      pendingQuarantineRecords: withNewByKey(
        campaign.pendingQuarantineRecords,
        records,
        pendingQuarantineKey,
      ),
    },
  };
}
