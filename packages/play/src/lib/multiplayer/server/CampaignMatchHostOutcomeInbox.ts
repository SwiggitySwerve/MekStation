import type { UnsequencedCampaignEvent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type { ICoopBattleConsequences } from '@/types/campaign/CoopBattleConsequences';

import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import {
  CampaignEventSequenceCollisionError,
  CampaignProjectionDivergenceError,
  type ICampaignEventStore,
  type ICampaignOutcomeVersionConflict,
} from '@/lib/campaign/sync/ICampaignEventStore';
import { SourceCommandPrefix } from '@/lib/events/journal/SourceCommandIds';
import { validateCampaignIntent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import { nowIso } from '@/types/multiplayer/Protocol';

import type { ICampaignBatchCommitHost } from './campaignHostBatchCommit';

export type CampaignOutcomeConsequenceResult =
  | { readonly kind: 'committed'; readonly events: readonly ICampaignEvent[] }
  | { readonly kind: 'duplicate'; readonly events: readonly ICampaignEvent[] }
  | ICampaignOutcomeVersionConflict
  | { readonly kind: 'rejected'; readonly reason: string };

type OutcomeInboxHost = ICampaignBatchCommitHost & {
  readonly hostPlayerId: string;
  readonly eventStore: ICampaignEventStore;
  readonly isClosed: () => boolean;
};

export async function commitCampaignOutcomeConsequences(
  host: OutcomeInboxHost,
  consequences: ICoopBattleConsequences,
  refused?: () => boolean,
): Promise<CampaignOutcomeConsequenceResult> {
  const appendCombatOutcomeBatch = host.eventStore.appendCombatOutcomeBatch;
  if (!appendCombatOutcomeBatch) {
    return { kind: 'rejected', reason: 'outcome-inbox-unavailable' };
  }
  if (consequences.campaignId !== host.campaignId) {
    return { kind: 'rejected', reason: 'campaign-mismatch' };
  }

  const outcomeVersion = consequences.outcomeVersion ?? 1;
  const commandId = `${SourceCommandPrefix.Outcome}${host.campaignId}:${consequences.matchId}:${outcomeVersion}`;
  // A redelivery is answered from the log: its debit is already in the
  // balance, so judging it again could refuse it as unaffordable.
  const accepted = await host.eventStore.getCommandReceipt?.(
    host.campaignId,
    commandId,
  );
  if (accepted) {
    await host.catchUp(accepted);
    return { kind: 'duplicate', events: [] };
  }
  await host.catchUp();
  // Closing the session prevents a new debit. An existing receipt still
  // answers a retry, including one that waited for the previous result.
  if (host.isClosed()) return { kind: 'rejected', reason: 'session-closed' };
  if (refused?.()) return { kind: 'rejected', reason: 'refused-in-turn' };

  const derived = deriveCombatOutcomeConsequences(host, consequences);
  if (derived.kind === 'rejected') return derived;
  if (derived.events.length === 0) {
    return { kind: 'rejected', reason: 'empty-outcome-consequences' };
  }

  const base = host.stateSequence();
  const sequenced = derived.events.map((unsequenced, index) =>
    freezeCampaignEvent({
      ...unsequenced,
      sequence: base + index,
    } as ICampaignEvent),
  );
  const expected = applyAll(host.readState(), sequenced);
  const expectedDigest = computeCampaignStateDigest(expected);
  const appended = await appendCombatOutcomeBatch(host.campaignId, {
    outcomeId: consequences.matchId,
    outcomeVersion,
    commandId,
    events: sequenced,
    expectedPostStateDigest: expectedDigest,
  });
  if (appended.kind === 'duplicate') {
    await host.catchUp(appended.receipt);
    return { kind: 'duplicate', events: [] };
  }
  if (appended.kind === 'outcome-version-conflict') return appended;
  if (appended.kind !== 'committed') {
    await host.catchUp().catch(() => undefined);
    throw new CampaignEventSequenceCollisionError(host.campaignId, base);
  }

  const applied = applyAll(host.readState(), sequenced);
  const appliedDigest = computeCampaignStateDigest(applied);
  if (appliedDigest !== expectedDigest) {
    host.markDivergence();
    host.writeState(await host.rebuildState(), base + sequenced.length);
    throw new CampaignProjectionDivergenceError(
      host.campaignId,
      expectedDigest,
      appliedDigest,
    );
  }
  host.writeState(applied, base + sequenced.length);
  sequenced.forEach(host.publish);
  return { kind: 'committed', events: sequenced };
}

function applyAll(
  state: ICampaignAuthoritativeState,
  events: readonly ICampaignEvent[],
): ICampaignAuthoritativeState {
  return events.reduce(
    (current, event) => applyCampaignEvent(current, event),
    state,
  );
}

/**
 * The unsequenced campaign events of one combat outcome, validated against
 * the host's current state: a SpendFunds debit when fundsDelta is negative,
 * a SalvageAllocated credit of the salvage plus any positive fundsDelta,
 * and one RosterUnitChanged 'repaired' per roster change carrying the unit
 * as the ledger holds it with its status after the battle (destroyed
 * included), or as sent when the ledger lacks it. A refused debit rejects
 * the whole outcome.
 */
export function deriveCombatOutcomeConsequences(
  host: Pick<OutcomeInboxHost, 'campaignId' | 'hostPlayerId' | 'readState'>,
  consequences: ICoopBattleConsequences,
):
  | {
      readonly kind: 'accepted';
      readonly events: readonly UnsequencedCampaignEvent[];
    }
  | { readonly kind: 'rejected'; readonly reason: string } {
  const events: UnsequencedCampaignEvent[] = [];
  const state = host.readState();
  const ts = nowIso();
  if (consequences.fundsDelta < 0) {
    const result = validateCampaignIntent(
      {
        kind: 'SpendFunds',
        campaignId: host.campaignId,
        intentId: `campaign-outcome:${consequences.matchId}`,
        payload: {
          amount: Math.abs(consequences.fundsDelta),
          reason: consequences.fundsReason,
        },
      },
      state,
      host.hostPlayerId,
      ts,
    );
    if (!result.ok) return { kind: 'rejected', reason: result.reason };
    events.push(...result.events);
  }
  const salvageCredit =
    consequences.salvageValue + Math.max(0, consequences.fundsDelta);
  if (salvageCredit > 0) {
    events.push({
      type: 'SalvageAllocated',
      campaignId: host.campaignId,
      authorPlayerId: host.hostPlayerId,
      ts,
      scope: 'campaign',
      payload: {
        value: salvageCredit,
        poolRemaining: state.salvagePool + salvageCredit,
      },
    });
  }
  for (const change of consequences.rosterChanges) {
    const current = state.rosterUnits[change.unitId];
    events.push({
      type: 'RosterUnitChanged',
      campaignId: host.campaignId,
      authorPlayerId: host.hostPlayerId,
      ts,
      scope: 'campaign',
      payload: {
        // Every roster change of a battle is a status change: a destroyed
        // unit stays on the roster with status destroyed, available for
        // salvage or repair decisions, and is never removed.
        change: 'repaired',
        // The unit after the change: a unit the ledger holds keeps its own
        // fields (catalog ref, source, designation) and takes the new
        // status, so the reducer's replace does not drop what a record
        // checkpoint re-projects; an unknown unit is described as sent.
        unit:
          current === undefined
            ? {
                unitId: change.unitId,
                designation: change.designation,
                status: change.status,
              }
            : { ...current, status: change.status },
      },
    });
  }
  return { kind: 'accepted', events };
}
