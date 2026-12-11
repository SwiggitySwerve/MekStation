import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  checkStatefulProperties,
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';

import {
  INITIAL_CAMPAIGN_SAVE_STATE,
  isPendingWriteConflict,
  reduceCampaignSaveState,
  type CampaignSaveEvent,
  type CampaignSaveSnapshot,
} from '../campaignSaveState';

const CAMPAIGN = buildPopulatedCampaign();
const RECORD = buildSerializedCampaign(CAMPAIGN, 'model-check-device', 3);
const CONFLICT = {
  reason: 'base-state-unavailable',
  recoveryAction: 'resync-to-active-head',
  conflictingFields: [] as readonly string[],
  currentVersion: 3,
};
const REFUSAL = {
  code: 'HOST_TOKEN_REQUIRED',
  reason: 'missing-host-token',
  message: 'Sign in as host',
};
const LAUNCH_CONFLICT = {
  code: 'STALE_REVISION',
  reason: 'Moved',
  activeHead: { branchId: 'main', revision: 9, effectiveGeneration: 2 },
  resyncAction: 'resync-to-active-head',
};
const FLUSH_SKIP = {
  reason: 'envelope-over-keepalive-cap' as const,
  campaignId: CAMPAIGN.id,
  byteLength: 70_000,
  capBytes: 65_536,
};

interface IActionDescriptor {
  readonly label: string;
  readonly event: CampaignSaveEvent;
}

const ACTIONS: readonly IActionDescriptor[] = [
  {
    label: 'operation-started(save)',
    event: { type: 'operation-started', operation: 'save' },
  },
  {
    label: 'operation-started(load)',
    event: { type: 'operation-started', operation: 'load' },
  },
  {
    label: 'operation-started(adopt)',
    event: { type: 'operation-started', operation: 'adopt' },
  },
  {
    label: 'save-acknowledged(clean)',
    event: { type: 'save-acknowledged', record: RECORD, campaign: CAMPAIGN },
  },
  {
    label: 'save-acknowledged(seq=0)',
    event: {
      type: 'save-acknowledged',
      record: RECORD,
      campaign: CAMPAIGN,
      savedEditSeq: 0,
    },
  },
  {
    label: 'save-acknowledged(seq=1)',
    event: {
      type: 'save-acknowledged',
      record: RECORD,
      campaign: CAMPAIGN,
      savedEditSeq: 1,
    },
  },
  {
    label: 'older-save-acknowledged',
    event: { type: 'older-save-acknowledged' },
  },
  {
    label: 'save-conflicted(typed)',
    event: { type: 'save-conflicted', record: RECORD, conflict: CONFLICT },
  },
  {
    label: 'save-conflicted(bare)',
    event: { type: 'save-conflicted', record: RECORD, conflict: null },
  },
  {
    label: 'save-refused',
    event: { type: 'save-refused', refusal: REFUSAL },
  },
  {
    label: 'load-refused',
    event: { type: 'load-refused', refusal: REFUSAL },
  },
  {
    label: 'operation-failed(save)',
    event: { type: 'operation-failed', operation: 'save', message: 'net-err' },
  },
  {
    label: 'operation-failed(load)',
    event: { type: 'operation-failed', operation: 'load', message: 'net-err' },
  },
  {
    label: 'operation-failed(adopt)',
    event: { type: 'operation-failed', operation: 'adopt', message: 'net-err' },
  },
  {
    label: 'record-missing(adoptable=true)',
    event: { type: 'record-missing', adoptable: true },
  },
  {
    label: 'record-missing(adoptable=false)',
    event: { type: 'record-missing', adoptable: false },
  },
  {
    label: 'record-loaded',
    event: {
      type: 'record-loaded',
      campaignId: CAMPAIGN.id,
      record: RECORD,
      campaign: CAMPAIGN,
    },
  },
  {
    label: 'conflict-record-taken',
    event: {
      type: 'conflict-record-taken',
      record: RECORD,
      campaign: CAMPAIGN,
    },
  },
  {
    label: 'coop-rollback-record-installed',
    event: {
      type: 'coop-rollback-record-installed',
      record: RECORD,
      campaign: CAMPAIGN,
    },
  },
  {
    label: 'coop-rollback-settled',
    event: { type: 'coop-rollback-settled' },
  },
  {
    label: 'legacy-adopted',
    event: { type: 'legacy-adopted' },
  },
  {
    label: 'flush-skipped',
    event: { type: 'flush-skipped', diagnostic: FLUSH_SKIP },
  },
  {
    label: 'flush-acknowledgement-owed',
    event: { type: 'flush-acknowledgement-owed' },
  },
  {
    label: 'pending-write-adopted',
    event: {
      type: 'pending-write-adopted',
      campaignId: CAMPAIGN.id,
      editSeq: 1,
      record: RECORD,
      campaign: CAMPAIGN,
    },
  },
  {
    label: 'pending-write-conflicted',
    event: {
      type: 'pending-write-conflicted',
      record: RECORD,
      localBaseVersion: 2,
    },
  },
  {
    label: 'edited',
    event: { type: 'edited', liveCampaignId: CAMPAIGN.id },
  },
  {
    label: 'error-cleared',
    event: { type: 'error-cleared' },
  },
  {
    label: 'launch-conflict-reported',
    event: { type: 'launch-conflict-reported', conflict: LAUNCH_CONFLICT },
  },
  {
    label: 'launch-conflict-cleared',
    event: { type: 'launch-conflict-cleared' },
  },
  {
    label: 'created-campaign-initialized',
    event: { type: 'created-campaign-initialized', campaignId: CAMPAIGN.id },
  },
  {
    label: 'rollback-dirty-restored',
    event: { type: 'rollback-dirty-restored' },
  },
  {
    label: 'reset',
    event: { type: 'reset' },
  },
];

/**
 * Finite state abstraction: caps unbounded `editSeq` at 2 (sufficient to distinguish
 * 0, 1, and >=2 for `savedEditSeq` comparisons) while preserving every posture,
 * evidence presence, dirty flag, legacyUnadopted, and pending-write distinction.
 */
function abstractStateKey(s: CampaignSaveSnapshot): string {
  const seqBucket = Math.min(s.editSeq, 2);
  const conflictKind =
    s.saveConflict === null
      ? 'none'
      : isPendingWriteConflict(s)
        ? 'pending'
        : 'save';
  return [
    s.saveState,
    s.dirty ? 'D' : 'C',
    seqBucket,
    s.errorMessage !== null ? 'E' : '_',
    s.conflictServerRecord !== null ? 'R' : '_',
    conflictKind,
    s.saveRefusal !== null ? 'F' : '_',
    s.launchConflict !== null ? 'L' : '_',
    s.legacyUnadopted ? 'U' : '_',
    s.recoveredPendingWrite ? 'P' : '_',
    s.flushSkip !== null ? 'S' : '_',
  ].join('|');
}

const INVARIANTS = [
  {
    name: 'saved-implies-clean',
    check: (s: CampaignSaveSnapshot) => s.saveState !== 'saved' || !s.dirty,
    describeFailure: (s: CampaignSaveSnapshot) =>
      `saveState='saved' with dirty=${s.dirty}`,
  },
  {
    name: 'saved-clears-recovered-pending-write',
    check: (s: CampaignSaveSnapshot) =>
      s.saveState !== 'saved' || !s.recoveredPendingWrite,
    describeFailure: () => `saveState='saved' with recoveredPendingWrite=true`,
  },
  {
    name: 'error-iff-errorMessage',
    check: (s: CampaignSaveSnapshot) =>
      (s.saveState === 'error') === (s.errorMessage !== null),
    describeFailure: (s: CampaignSaveSnapshot) =>
      `saveState='${s.saveState}' with errorMessage=${JSON.stringify(s.errorMessage)}`,
  },
  {
    name: 'conflict-iff-conflictServerRecord',
    check: (s: CampaignSaveSnapshot) =>
      (s.saveState === 'conflict') === (s.conflictServerRecord !== null),
    describeFailure: (s: CampaignSaveSnapshot) =>
      `saveState='${s.saveState}' with conflictServerRecord=${s.conflictServerRecord !== null}`,
  },
  {
    name: 'saveConflict-only-in-conflict',
    check: (s: CampaignSaveSnapshot) =>
      s.saveState === 'conflict' || s.saveConflict === null,
    describeFailure: (s: CampaignSaveSnapshot) =>
      `saveState='${s.saveState}' leaked saveConflict=${s.saveConflict?.reason}`,
  },
  {
    name: 'saveRefusal-only-in-error',
    check: (s: CampaignSaveSnapshot) =>
      s.saveState === 'error' || s.saveRefusal === null,
    describeFailure: (s: CampaignSaveSnapshot) =>
      `saveState='${s.saveState}' leaked saveRefusal=${s.saveRefusal?.code}`,
  },
  {
    name: 'mutually-exclusive-conflict-and-refusal',
    check: (s: CampaignSaveSnapshot) =>
      !(
        (s.conflictServerRecord !== null || s.saveConflict !== null) &&
        s.saveRefusal !== null
      ),
    describeFailure: (s: CampaignSaveSnapshot) =>
      `coexisting conflict and refusal in saveState='${s.saveState}'`,
  },
  {
    name: 'pending-write-conflict-stays-dirty',
    check: (s: CampaignSaveSnapshot) => !isPendingWriteConflict(s) || s.dirty,
    describeFailure: () => `isPendingWriteConflict=true with dirty=false`,
  },
];

describe('campaignSaveState exhaustive BFS model check', () => {
  it('proves all state-posture invariants across 100% of reachable abstract states', () => {
    const result = verifyStateMachine<CampaignSaveSnapshot, IActionDescriptor>({
      initialState: INITIAL_CAMPAIGN_SAVE_STATE,
      actions: ACTIONS,
      step: (state, action) => {
        const next = reduceCampaignSaveState(state, action.event);
        // Clamp editSeq to <= 2 in the abstract transition system so BFS closes cleanly.
        return next.editSeq > 2 ? { ...next, editSeq: 2 } : next;
      },
      stateKey: abstractStateKey,
      invariants: INVARIANTS,
      transitionInvariants: [
        {
          name: 'editSeq-never-decreases-except-reset',
          check: (from, action, to) =>
            action.event.type === 'reset' || to.editSeq >= from.editSeq,
        },
        {
          name: 'error-cleared-noop-outside-error',
          check: (from, action, to) =>
            action.event.type !== 'error-cleared' ||
            from.saveState === 'error' ||
            to === from,
        },
        {
          name: 'operation-failed-clears-saveRefusal',
          check: (_from, action, to) =>
            action.event.type !== 'operation-failed' ||
            (to.saveState === 'error' && to.saveRefusal === null),
        },
      ],
      maxStates: 20_000,
      maxDepth: 32,
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, (a) => a.label));
    }
    expect(result.proved).toBe(true);
    expect(result.statesExplored).toBeGreaterThan(100);
  });

  it('holds all invariants under seeded shrinking stateful property runs with unbounded editSeq', () => {
    const result = checkStatefulProperties<
      CampaignSaveSnapshot,
      IActionDescriptor
    >({
      initialState: INITIAL_CAMPAIGN_SAVE_STATE,
      generateAction: (_s, rng) => rng.pick(ACTIONS),
      step: (state, action) => reduceCampaignSaveState(state, action.event),
      invariants: INVARIANTS,
      seed: 20261206,
      runs: 120,
      maxSteps: 60,
    });

    if (!result.proved) {
      const trace = result.counterexample.map((a) => a.label).join(' -> ');
      throw new Error(
        `Seeded property failure (${result.violationName}): ${result.message} | shrunk(${result.counterexample.length}): ${trace}`,
      );
    }
    expect(result.proved).toBe(true);
  });
});
