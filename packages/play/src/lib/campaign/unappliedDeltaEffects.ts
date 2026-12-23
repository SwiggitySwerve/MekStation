/**
 * What a battle's unattributed player deltas (R3) add to the campaign: one
 * payload flag each, and one pending quarantine record each carrying the
 * delta itself (review N3). Pure: no store, no persistence, no clock. The
 * pure post-battle core plans these; the browser wrapper writes the records
 * to the device-local store at its commit point (quarantineUnappliedDeltas).
 * @spec openspec/specs/campaign-combat-loop/spec.md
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

import type {
  IOutcomeUnitWritePlan,
  IUnappliedLegacyDelta,
} from './battleUnitManifest';

/** The payload flags for a battle's unapplied deltas. */
export function unappliedDeltaFlags(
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

/** `existing` plus each added flag not already present. */
export function withLegacyCombatStateFlags(
  existing: readonly ILegacyCombatStateFlag[] | undefined,
  added: readonly ILegacyCombatStateFlag[],
): readonly ILegacyCombatStateFlag[] {
  const known = new Set((existing ?? []).map(legacyCombatStateFlagKey));
  return [
    ...(existing ?? []),
    ...added.filter((flag) => !known.has(legacyCombatStateFlagKey(flag))),
  ];
}

/** The quarantine records (each carrying its delta) for a battle's unapplied deltas. */
export function unappliedDeltaRecords(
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
    flag: flags[index],
  }));
}

/** `existing` plus each added record not already pending. */
export function withPendingQuarantineRecords(
  existing: readonly IUnappliedDeltaQuarantineRecord[] | undefined,
  added: readonly IUnappliedDeltaQuarantineRecord[],
): readonly IUnappliedDeltaQuarantineRecord[] {
  const known = new Set((existing ?? []).map(pendingQuarantineKey));
  return [
    ...(existing ?? []),
    ...added.filter((record) => !known.has(pendingQuarantineKey(record))),
  ];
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
      legacyCombatStateFlags: withLegacyCombatStateFlags(
        campaign.legacyCombatStateFlags,
        flags,
      ),
      pendingQuarantineRecords: withPendingQuarantineRecords(
        campaign.pendingQuarantineRecords,
        records,
      ),
    },
  };
}
