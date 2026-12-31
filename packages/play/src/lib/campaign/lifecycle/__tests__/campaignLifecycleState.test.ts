/**
 * Campaign and GM lifecycle derivation (umbrella 19.1 / 19.2). The guard rows
 * sweep every wire code, sync state and fact combination to show nothing live
 * reaches a reserved posture, and one row shows the typed signal does.
 */

import type {
  CampaignLifecycleRefusalCode,
  ICampaignCommandRefusal,
  ICampaignLifecycleFacts,
} from '@/lib/campaign/lifecycle/campaignLifecycleState';
import type { CampaignSyncUxState } from '@/lib/campaign/replica/campaignSyncUxState';

import { CAMPAIGN_CONFLICT_REBASE_ACTION } from '@/lib/campaign/authority/campaignConflictDecision';
import {
  campaignRefusalFromServerErrorCode,
  deriveGmLifecyclePosture,
  guestConnectionStatus,
  toCampaignLifecyclePosture,
} from '@/lib/campaign/lifecycle/campaignLifecycleState';
import { deriveCampaignSyncUxPosture } from '@/lib/campaign/replica/campaignSyncUxState';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { ErrorCodeSchema } from '@/types/multiplayer/Protocol';

/** Builds each shipped sync posture from its real inputs, not a literal. */
const SYNC_INPUTS: Readonly<
  Record<CampaignSyncUxState, Parameters<typeof deriveCampaignSyncUxPosture>[0]>
> = {
  'access-ended': {
    accessEnded: true,
    connection: 'connected',
    refusedReason: null,
    awaitingRebaseline: false,
    deliveredSequence: 3,
    appliedSequence: 3,
    joinCompleted: true,
  },
  blocked: {
    connection: 'connected',
    refusedReason: 'revoked',
    awaitingRebaseline: false,
    deliveredSequence: 3,
    appliedSequence: 3,
    joinCompleted: true,
  },
  resyncing: {
    connection: 'connected',
    refusedReason: null,
    awaitingRebaseline: true,
    deliveredSequence: 3,
    appliedSequence: 3,
    joinCompleted: true,
  },
  retrying: {
    connection: 'disconnected',
    refusedReason: null,
    awaitingRebaseline: false,
    deliveredSequence: 3,
    appliedSequence: 3,
    joinCompleted: true,
  },
  paused: {
    connection: 'connected',
    gmAway: true,
    refusedReason: null,
    awaitingRebaseline: false,
    deliveredSequence: 3,
    appliedSequence: 3,
    joinCompleted: false,
  },
  'catching-up': {
    connection: 'connecting',
    refusedReason: null,
    awaitingRebaseline: false,
    deliveredSequence: 3,
    appliedSequence: 3,
    joinCompleted: false,
  },
  behind: {
    connection: 'connected',
    refusedReason: null,
    awaitingRebaseline: false,
    deliveredSequence: 7,
    appliedSequence: 3,
    joinCompleted: true,
  },
  unconfirmed: {
    connection: 'connected',
    refusedReason: null,
    awaitingRebaseline: false,
    deliveredSequence: 3,
    appliedSequence: 3,
    joinCompleted: true,
    unconfirmed: true,
  },
  live: {
    connection: 'connected',
    refusedReason: null,
    awaitingRebaseline: false,
    deliveredSequence: 3,
    appliedSequence: 3,
    joinCompleted: true,
  },
};

const SYNC_STATES = Object.keys(SYNC_INPUTS) as readonly CampaignSyncUxState[];

function sync(state: CampaignSyncUxState) {
  return deriveCampaignSyncUxPosture(SYNC_INPUTS[state]);
}

function facts(
  overrides: Partial<ICampaignLifecycleFacts> = {},
): ICampaignLifecycleFacts {
  return {
    proposalAwaitingGm: false,
    lastProposalCommitted: false,
    refusal: null,
    ...overrides,
  };
}

/** A refusal as received, with no server-named action unless one is given. */
function refusal(
  code: CampaignLifecycleRefusalCode,
  recoveryAction: string | null = null,
): ICampaignCommandRefusal {
  return { code, recoveryAction };
}

/** Every code the wire can carry, READ FROM THE SCHEMA. */
const LIVE_WIRE_CODES: readonly string[] = ErrorCodeSchema.options;

/** Inputs that are no campaign refusal on the wire; the door rejects each. */
const NON_CAMPAIGN_CODES = [
  'STALE_BRANCH',
  'STALE_REVISION',
  'STALE_GENERATION',
  'STALE_OWNERSHIP',
  'PROJECTION_REWOUND',
] as const;

/**
 * Postures no live signal reaches. A campaign has no `sealed` phase, which the
 * narrowed host state type already excludes. `rewound` has only its typed
 * signal; `rebuilding` is reached by the live `PROJECTION_REBUILDING` refusal.
 */
const RESERVED_STATES = ['rewound', 'sealed'] as const;

const LIVE_REFUSALS: readonly CampaignLifecycleRefusalCode[] = [
  'CAMPAIGN_NOT_CONVERGED',
  'STALE_BRANCH',
  'PROJECTION_REWOUND',
  'PROJECTION_REBUILDING',
];

describe('guest lifecycle derivation', () => {
  it('renames each shipped sync posture into the shared vocabulary', () => {
    const named = SYNC_STATES.map(
      (state) =>
        toCampaignLifecyclePosture(sync(state), facts()).lifecycleState,
    );

    expect(named).toEqual([
      'blocked',
      'blocked',
      'syncing',
      'reconnecting',
      'paused',
      'syncing',
      'behind',
      'behind',
      'live',
    ]);
  });

  it('keeps the shipped sync name and gate untouched underneath', () => {
    // The e2e spec and the shipped component tests read `state` and
    // `commandsEnabled`. Renaming on top must not move either.
    for (const state of SYNC_STATES) {
      const posture = toCampaignLifecyclePosture(sync(state), facts());
      expect(posture.state).toBe(state);
      expect(posture.commandsEnabled).toBe(
        state === 'live' || state === 'unconfirmed',
      );
    }
  });

  it('reports a proposal awaiting the GM as pending', () => {
    const posture = toCampaignLifecyclePosture(
      sync('live'),
      facts({ proposalAwaitingGm: true }),
    );

    expect(posture.lifecycleState).toBe('pending');
    // Other actions are still legitimate - the per-action pending flag
    // is what withholds the one already in flight. Blanket-disabling
    // here would be a regression on shipped behaviour.
    expect(posture.commandsEnabled).toBe(true);
  });

  it('reports a decided proposal as finalized', () => {
    expect(
      toCampaignLifecyclePosture(
        sync('live'),
        facts({ lastProposalCommitted: true }),
      ).lifecycleState,
    ).toBe('finalized');
  });

  it('never names a decision posture on a view that is not converged', () => {
    // "Awaiting the GM" while the replica is mid-backfill would name the
    // wrong reason for the wait.
    for (const state of SYNC_STATES.filter((row) => row !== 'live')) {
      expect(
        toCampaignLifecyclePosture(
          sync(state),
          facts({ proposalAwaitingGm: true, lastProposalCommitted: true }),
        ).lifecycleState,
      ).not.toBe('pending');
    }
  });

  it('withholds the controls while a refusal stands', () => {
    const posture = toCampaignLifecyclePosture(
      sync('live'),
      facts({ refusal: refusal('CAMPAIGN_NOT_CONVERGED') }),
    );

    expect(posture.lifecycleState).toBe('blocked');
    expect(posture.commandsEnabled).toBe(false);
  });

  it('announces nothing with a digit in it', () => {
    // A spoken "twelve events behind" rebuilds the same inference
    // channel the scoped-projection proofs closed for the printed one.
    for (const state of SYNC_STATES) {
      for (const fact of [
        facts(),
        facts({ proposalAwaitingGm: true }),
        facts({ lastProposalCommitted: true }),
        facts({ refusal: refusal('CAMPAIGN_NOT_CONVERGED') }),
      ]) {
        expect(
          toCampaignLifecyclePosture(sync(state), fact).message,
        ).not.toMatch(/\d/);
      }
    }
  });
});

describe('the guest’s connection in a few words', () => {
  const status = (
    state: CampaignSyncUxState,
    overrides?: Partial<ICampaignLifecycleFacts>,
  ) =>
    guestConnectionStatus(
      toCampaignLifecyclePosture(sync(state), facts(overrides)),
    );

  it('names every sync posture, and only the applied view up to date', () => {
    expect(SYNC_STATES.map((state) => [state, status(state)])).toEqual([
      ['access-ended', { label: 'Access Ended', state: 'blocked' }],
      ['blocked', { label: 'Not Connected', state: 'blocked' }],
      ['resyncing', { label: 'Loading…', state: 'syncing' }],
      ['retrying', { label: 'Connection Lost', state: 'reconnecting' }],
      ['paused', { label: 'Host Away', state: 'paused' }],
      ['catching-up', { label: 'Loading…', state: 'syncing' }],
      ['behind', { label: 'Catching Up', state: 'behind' }],
      ['unconfirmed', { label: 'May Be Behind', state: 'behind' }],
      ['live', { label: 'Up to Date', state: 'live' }],
    ]);
  });

  it('stays with the connection while a proposal waits or was decided', () => {
    for (const overrides of [
      { proposalAwaitingGm: true },
      { lastProposalCommitted: true },
    ])
      expect(status('live', overrides)).toEqual(status('live'));
  });

  it('never calls a refused view up to date', () => {
    expect(
      LIVE_REFUSALS.map((code) => status('live', { refusal: refusal(code) })),
    ).toEqual([
      { label: 'Progress Paused', state: 'blocked' },
      { label: 'Out of Date', state: 'blocked' },
      { label: 'History Changed', state: 'rewound' },
      { label: 'Rebuilding', state: 'rebuilding' },
    ]);
    // Nothing the server refused earlier matters once access ended.
    expect(
      status('access-ended', { refusal: refusal('STALE_BRANCH') }).label,
    ).toBe('Access Ended');
  });
});

describe('GM lifecycle derivation', () => {
  it('is live and unrestricted with an empty queue', () => {
    const posture = deriveGmLifecyclePosture({
      refusal: null,
      pendingProposalCount: 0,
    });

    expect(posture.state).toBe('live');
    expect(posture.progressionEnabled).toBe(true);
    expect(posture.recovery).toBeNull();
  });

  it('is pending while proposals await review, without restricting anything', () => {
    const posture = deriveGmLifecyclePosture({
      refusal: null,
      pendingProposalCount: 2,
    });

    expect(posture.state).toBe('pending');
    // A queue is not a refusal. Gating here would stop the host from
    // clearing the very queue that produced the posture.
    expect(posture.progressionEnabled).toBe(true);
  });

  it('blocks progression and names a recovery when the campaign has not converged', () => {
    const posture = deriveGmLifecyclePosture({
      refusal: refusal('CAMPAIGN_NOT_CONVERGED'),
      pendingProposalCount: 1,
    });

    expect(posture.state).toBe('blocked');
    expect(posture.progressionEnabled).toBe(false);
    expect(posture.recovery?.code).toBe('CAMPAIGN_NOT_CONVERGED');
  });

  it('announces nothing with a digit in it', () => {
    for (const code of [null, ...LIVE_REFUSALS]) {
      expect(
        deriveGmLifecyclePosture({
          refusal: code === null ? null : refusal(code),
          pendingProposalCount: 4,
        }).message,
      ).not.toMatch(/\d/);
    }
  });

  it('withholds every command on a rebuild, and only progression when unconverged', () => {
    // The two refusals differ in REACH, and the posture is where that
    // difference has to survive - the surface reads these two flags and
    // cannot recover the distinction if they are collapsed here.
    const rebuilding = deriveGmLifecyclePosture({
      refusal: refusal('PROJECTION_REBUILDING'),
      pendingProposalCount: 1,
    });
    expect(rebuilding.commandsEnabled).toBe(false);
    expect(rebuilding.progressionEnabled).toBe(false);

    const unconverged = deriveGmLifecyclePosture({
      refusal: refusal('CAMPAIGN_NOT_CONVERGED'),
      pendingProposalCount: 1,
    });
    expect(unconverged.commandsEnabled).toBe(true);
    expect(unconverged.progressionEnabled).toBe(false);
  });
});

describe('the wire refusal door', () => {
  it('admits exactly the wire codes that are campaign lifecycle refusals', () => {
    const admitted = LIVE_WIRE_CODES.filter(
      (code) => campaignRefusalFromServerErrorCode(code) !== null,
    );

    expect(admitted).toStrictEqual([
      'CAMPAIGN_NOT_CONVERGED',
      'PROJECTION_REBUILDING',
      'CAMPAIGN_STALE_HEAD',
    ]);
  });

  it('admits CAMPAIGN_STALE_HEAD as the blocked posture instead of dropping it', () => {
    const mapped = campaignRefusalFromServerErrorCode('CAMPAIGN_STALE_HEAD');
    expect(mapped).not.toBeNull();
    expect(
      deriveGmLifecyclePosture({
        refusal: mapped,
        pendingProposalCount: 0,
      }).state,
    ).toBe('blocked');
  });

  it('fills serverAction from the wire frame recoveryAction verbatim', () => {
    const mapped = campaignRefusalFromServerErrorCode(
      'CAMPAIGN_STALE_HEAD',
      EXPECTED_HEAD_RESYNC_ACTION,
    );
    expect(
      deriveGmLifecyclePosture({
        refusal: mapped,
        pendingProposalCount: 0,
      }).recovery?.serverAction,
    ).toBe(EXPECTED_HEAD_RESYNC_ACTION);
  });

  it('still resolves an already-admitted wire code exactly as before', () => {
    expect(
      campaignRefusalFromServerErrorCode('CAMPAIGN_NOT_CONVERGED'),
    ).toStrictEqual({
      code: 'CAMPAIGN_NOT_CONVERGED',
      recoveryAction: null,
    });
    expect(
      campaignRefusalFromServerErrorCode('PROJECTION_REBUILDING'),
    ).toStrictEqual({
      code: 'PROJECTION_REBUILDING',
      recoveryAction: null,
    });
  });

  it('turns away codes that are no campaign refusal', () => {
    for (const code of NON_CAMPAIGN_CODES) {
      expect(campaignRefusalFromServerErrorCode(code)).toBeNull();
    }
  });

  it("carries the server's action verbatim WITHOUT putting it on the button", () => {
    const local = deriveGmLifecyclePosture({
      refusal: refusal('STALE_BRANCH'),
      pendingProposalCount: 0,
    });
    const named = deriveGmLifecyclePosture({
      refusal: refusal('STALE_BRANCH', EXPECTED_HEAD_RESYNC_ACTION),
      pendingProposalCount: 0,
    });

    // The server's instruction is carried VERBATIM - but as its own
    // field, not as the button's label. The button says what pressing it
    // does; `serverAction` says what the authority told the client to do.
    // Those are two different sentences, and cut A had them as one.
    expect(named.recovery?.serverAction).toBe(EXPECTED_HEAD_RESYNC_ACTION);
    expect(local.recovery?.serverAction).toBeNull();
    // The label does NOT move when the server names an action, because
    // the handler does not move either.
    expect(local.recovery?.label).toBe('Check again');
    expect(named.recovery?.label).toBe('Check again');
    expect(named.recovery?.description).toBe(local.recovery?.description);
    expect(named.recovery?.actionable).toBe(true);
  });

  it('offers no action to press while a rebuild is running', () => {
    expect(
      deriveGmLifecyclePosture({
        refusal: refusal('PROJECTION_REBUILDING'),
        pendingProposalCount: 0,
      }).recovery,
    ).toStrictEqual({
      code: 'PROJECTION_REBUILDING',
      label: 'Wait for rebuild',
      description:
        'The campaign projection is being rebuilt from authoritative history. It reopens on its own when the rebuild finishes.',
      actionable: false,
      // The rebuild refusal DOES carry a server action in production
      // (`retry-after-rebuild`); this row is the no-action-supplied case,
      // so the field is null rather than absent. `toStrictEqual` is what
      // makes a silently-dropped field fail here.
      serverAction: null,
    });
  });
});

/**
 * Finding #93. Every actionable recovery on both surfaces is wired to the
 * SAME handler - `onClearRefusal`, which clears a local hint so the server
 * answers again. It resyncs nothing, rebases nothing, and commits nothing.
 * So a label promising a resync is a promise the button cannot keep, and
 * the person who trusts it goes and waits for a state change that never
 * happens.
 *
 * These rows derive from the recovery table THROUGH the real derivation
 * rather than reading a literal, so a future entry whose handler clears a
 * hint cannot quietly claim a resync.
 */
describe('a recovery label says what pressing it does', () => {
  /** What the one shared handler actually does, in the user's words. */
  const CLEAR_HINT_LABEL = 'Check again';

  /** Words that promise the client will move itself to another head. */
  const MOVEMENT_PROMISE = /resync|rebase/i;

  it('gives every pressable recovery the one label its handler earns', () => {
    for (const code of LIVE_REFUSALS) {
      const recovery = deriveGmLifecyclePosture({
        refusal: refusal(code),
        pendingProposalCount: 0,
      }).recovery;
      if (recovery?.actionable !== true) continue;
      expect(recovery.label).toBe(CLEAR_HINT_LABEL);
    }
  });

  it('never promises movement on a control that only clears a hint', () => {
    // The sweep that closes the second door. The table is one source of a
    // label; a server-supplied `recoveryAction` is the other, and it is
    // literally `resync-to-active-head` / `rebase-onto-active-head`. A row
    // that checked only the table would stay green while production put
    // the server's instruction on the button.
    const serverActions = [
      null,
      EXPECTED_HEAD_RESYNC_ACTION,
      CAMPAIGN_CONFLICT_REBASE_ACTION,
    ];
    for (const code of LIVE_REFUSALS) {
      for (const serverAction of serverActions) {
        const recovery = deriveGmLifecyclePosture({
          refusal: refusal(code, serverAction),
          pendingProposalCount: 0,
        }).recovery;
        if (recovery?.actionable !== true) continue;
        expect(recovery.label).not.toMatch(MOVEMENT_PROMISE);
      }
    }
  });

  it('does not let the description keep the promise the label gave up', () => {
    // Moving the lie from the button to the sentence under it would be no
    // fix at all.
    for (const code of LIVE_REFUSALS) {
      const recovery = deriveGmLifecyclePosture({
        refusal: refusal(code),
        pendingProposalCount: 0,
      }).recovery;
      if (recovery?.actionable !== true) continue;
      expect(recovery.description).not.toMatch(MOVEMENT_PROMISE);
    }
  });
});

describe('rewound is still reachable from nothing', () => {
  it('is reached by NO live signal through the wire door', () => {
    // The sweep, not a sample. Every code the wire can carry, crossed with
    // every sync state and every fact combination.
    //
    // `rebuilding` deliberately left this guard in 19.2 seam 3 - it is a
    // real refusal now, and the row above proves the door admits it. What
    // is left is the posture nothing emits.
    const doorProducts = [
      ...LIVE_WIRE_CODES.map((code) =>
        campaignRefusalFromServerErrorCode(code),
      ),
      ...NON_CAMPAIGN_CODES.map((code) =>
        campaignRefusalFromServerErrorCode(code),
      ),
    ];

    for (const produced of doorProducts) {
      for (const state of SYNC_STATES) {
        for (const proposalAwaitingGm of [false, true]) {
          for (const lastProposalCommitted of [false, true]) {
            const guest = toCampaignLifecyclePosture(
              sync(state),
              facts({
                proposalAwaitingGm,
                lastProposalCommitted,
                refusal: produced,
              }),
            );
            expect(RESERVED_STATES).not.toContain(guest.lifecycleState);
          }
        }
      }
      for (const pendingProposalCount of [0, 1, 5]) {
        const host = deriveGmLifecyclePosture({
          refusal: produced,
          pendingProposalCount,
        });
        expect(RESERVED_STATES).not.toContain(host.state);
      }
    }
  });

  it('is reached the moment something injects the typed signal', () => {
    // A guard nothing can satisfy is as useless as one everything can.
    // This is the one call the branch work makes to light the posture
    // without touching a banner or a locator.
    expect(
      deriveGmLifecyclePosture({
        refusal: refusal('PROJECTION_REWOUND'),
        pendingProposalCount: 0,
      }).state,
    ).toBe('rewound');
    expect(
      toCampaignLifecyclePosture(
        sync('live'),
        facts({ refusal: refusal('PROJECTION_REWOUND') }),
      ).lifecycleState,
    ).toBe('rewound');
  });

  it('lights rebuilding from a signal that is real today', () => {
    // The counterpart. This one is NOT reserved any more, and the row
    // says so through the door rather than by handing the posture in.
    expect(
      toCampaignLifecyclePosture(
        sync('live'),
        facts({
          refusal: campaignRefusalFromServerErrorCode('PROJECTION_REBUILDING'),
        }),
      ).lifecycleState,
    ).toBe('rebuilding');
  });
});
