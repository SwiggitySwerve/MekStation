/**
 * Campaign and GM lifecycle postures in the shared vocabulary of
 * `packages/play/src/lib/lifecycle/lifecycleState.ts`, one owner for the guest
 * and the GM surfaces. `PROJECTION_REWOUND` is a reserved signal: nothing
 * emits it, and nothing live may reach its posture.
 */

import type {
  ICampaignSyncUxPosture,
  CampaignSyncUxState,
} from '@/lib/campaign/replica/campaignSyncUxState';
import type {
  LifecycleProjectionSignal,
  LifecycleState,
} from '@/lib/lifecycle/lifecycleState';

/**
 * Every refusal a campaign surface can be put into a posture by.
 *
 * `CAMPAIGN_NOT_CONVERGED` and `PROJECTION_REBUILDING` are produced live
 * today. `STALE_BRANCH` stands for the whole staleness family the
 * expected-head guard answers with - a superseded branch, a moved
 * revision and a bumped generation are three findings with ONE recovery,
 * and a surface offering three would invent a distinction the human
 * cannot act on. `PROJECTION_REWOUND` is emitted by nothing and is routed
 * anyway, so the day something emits it is a server change rather than
 * new UI.
 */
export type CampaignLifecycleRefusalCode =
  | 'CAMPAIGN_NOT_CONVERGED'
  | 'STALE_BRANCH'
  | LifecycleProjectionSignal;

/**
 * A refusal as RECEIVED: the code, plus the server's recovery instruction, null
 * when it named none (an empty string included). The wire `Error` frame and
 * the commands route can both carry one.
 */
export interface ICampaignCommandRefusal {
  readonly code: CampaignLifecycleRefusalCode;
  readonly recoveryAction: string | null;
}

/**
 * The guest posture. It EXTENDS the shipped sync posture rather than
 * replacing it: `state` and `commandsEnabled` keep meaning exactly what
 * their existing readers - an e2e spec among them - already rely on, and
 * `lifecycleState` adds the shared name on top.
 */
export interface ICampaignLifecyclePosture extends ICampaignSyncUxPosture {
  readonly lifecycleState: LifecycleState;
  /**
   * What the guest can do about a standing refusal, or null when nothing
   * is refusing them. Same shape the host reads: a refusal that told the
   * host to resync must not tell the guest something else.
   */
  readonly recovery: IGmRecoveryAction | null;
}

/** Campaign-side facts the replica's sync posture does not carry. */
export interface ICampaignLifecycleFacts {
  /** A proposal this guest raised is still awaiting the GM's decision. */
  readonly proposalAwaitingGm: boolean;
  /** The most recent resolved proposal committed a campaign event. */
  readonly lastProposalCommitted: boolean;
  /** A standing refusal, or null while nothing has been refused. */
  readonly refusal: ICampaignCommandRefusal | null;
}

/** A recovery the actor can take, named by the refusal. */
export interface IGmRecoveryAction {
  readonly code: CampaignLifecycleRefusalCode;
  readonly label: string;
  readonly description: string;
  /**
   * Whether the label names something to PRESS.
   *
   * False for a rebuild, and that is the whole point of the field: the
   * stream reopens on lease expiry, release, or activation, so a button
   * here would be a control whose only effect is to let the actor
   * discover the same refusal again. Waiting is the recovery, and a
   * surface that dressed it up as an action would be lying about who is
   * in control of it.
   */
  readonly actionable: boolean;
  /**
   * What the SERVER said to do, verbatim, or null when it said nothing.
   *
   * Deliberately not the `label`. Every actionable recovery on both
   * surfaces is wired to one handler, which clears a local hint so the
   * server answers again - it resyncs nothing and rebases nothing. The
   * server's own action strings are `resync-to-active-head` and
   * `rebase-onto-active-head`, so putting one on the button would have it
   * promise a movement the press cannot perform. The
   * instruction is still worth showing - it is the only real recovery
   * anyone has named - so it is carried here and rendered as information
   * beside the control rather than as the control's promise.
   */
  readonly serverAction: string | null;
}

/**
 * The postures the GM surface can reach. A campaign has no reveal phase
 * (`sealed`), the host is not a replica (`syncing` / `behind`) and never waits
 * for an away GM (`paused`), and nothing here reports a decision as
 * `finalized`.
 */
export type GmReachableState = Extract<
  LifecycleState,
  'pending' | 'blocked' | 'reconnecting' | 'rewound' | 'rebuilding' | 'live'
>;

/** The GM posture. */
export interface IGmLifecyclePosture {
  readonly state: GmReachableState;
  readonly message: string;
  /**
   * Whether the server would accept a PROGRESSION commit right now.
   * Deliberately narrower than a blanket `commandsEnabled`: the server
   * refuses `AdvanceDay` and the host's approval of an `AdvanceDay`
   * proposal, and nothing else. A blanket gate would strand a host with
   * a proposal queue they are perfectly entitled to clear, and would
   * teach them that the gate does not mean what it says.
   */
  readonly progressionEnabled: boolean;
  /**
   * Whether the server would accept ANY command right now.
   *
   * Separate from `progressionEnabled` because the two refusals are not
   * the same shape. `CAMPAIGN_NOT_CONVERGED` is checked against the
   * intent - only `AdvanceDay` is refused - so commands stay enabled and
   * progression alone is withheld. A rebuild or a stale branch is decided
   * BEFORE the intent is looked at (`executeCampaignCommand` returns
   * `blocked` from its admission arm), so every command is refused and
   * collapsing the two flags into one would either over-gate the first
   * case or under-gate the second.
   */
  readonly commandsEnabled: boolean;
  readonly recovery: IGmRecoveryAction | null;
  /** Set while the window does not hear the server, and says why. */
  readonly connectionGap?: GmConnectionGap;
}

/** Why the host's window does not hear the session's server right now. */
export type GmConnectionGap = 'signed-out' | 'reconnecting' | 'closed';

export interface IGmLifecycleInput {
  /** Absent while the window is connected. */
  readonly connectionGap?: GmConnectionGap;
  readonly refusal: ICampaignCommandRefusal | null;
  readonly pendingProposalCount: number;
}

const GUEST_MESSAGES: Readonly<Record<LifecycleState, string>> = {
  pending: 'Your proposal is awaiting the campaign GM.',
  sealed: 'Your proposal is sealed until the GM reveals it.',
  finalized: 'The campaign GM decided your latest proposal.',
  syncing: 'Loading the shared campaign…',
  reconnecting: 'Reconnecting to the host…',
  paused: 'The game master is away. Proposals wait until they are back.',
  behind: 'Catching up on recent campaign activity…',
  blocked:
    'This window is not connected to the session. Changes may be missing here.',
  rewound: 'The campaign projection was rewound to an authoritative branch.',
  rebuilding: 'Rebuilding the campaign projection from authoritative history…',
  live: 'Up to date with the host’s shared updates.',
};

/**
 * The same facts in a few words, for a title and the app header. No word is
 * longer than the header's room beside the menu. They stand where the host
 * reads "Saved", so `live` names the connection to the host. A guest has
 * no receipt for the host's save.
 */
const GUEST_LABELS: Readonly<Record<CampaignSyncUxState, string>> = {
  'access-ended': 'Access Ended',
  blocked: 'Not Connected',
  resyncing: 'Loading…',
  retrying: 'Connection Lost',
  paused: 'Host Away',
  'catching-up': 'Loading…',
  behind: 'Catching Up',
  unconfirmed: 'May Be Behind',
  live: 'Live with Host',
};

/**
 * The host's messages for the postures a refusal does NOT produce.
 *
 * Narrowed to exactly those, rather than total over `GmReachableState`,
 * because the refusal postures now speak through `REFUSAL_MESSAGES` and
 * a second copy of those three strings here would be three chances for
 * the two to drift apart silently. The compiler rejects the copy.
 */
const GM_MESSAGES: Readonly<
  Record<
    Exclude<GmReachableState, RefusalPostureState | 'reconnecting'>,
    string
  >
> = {
  pending: 'Guest proposals are awaiting your review.',
  // What arrives here, never whether it is saved or has reached a guest: the
  // save bar owns the first, and this window cannot know the second.
  live: 'This window receives guest proposals and shared updates.',
};

/** What the host reads while the window does not hear the server. */
const GM_GAP_MESSAGES: Readonly<Record<GmConnectionGap, string>> = {
  'signed-out':
    'Sign in as host to receive shared updates and answer proposals.',
  reconnecting:
    'The connection was lost and is being restored. Changes may be missing here.',
  closed:
    'This window is no longer connected to the session. Changes may be missing here.',
};

/**
 * What each refusal SAYS, as opposed to which posture it produces.
 *
 * Needed because `blocked` is reached by two different refusals and the
 * posture message is what both surfaces render as the reason on a
 * withheld control. "Progression is paused until every participant
 * catches up" is true of a convergence refusal and simply false of a
 * stale branch, and a wrong reason on a disabled button is worse than a
 * vague one - the actor goes and waits for a thing that already
 * happened. Shared by both surfaces so a refusal never reads as one
 * thing to a guest and another to the host.
 */
const REFUSAL_MESSAGES: Readonly<Record<CampaignLifecycleRefusalCode, string>> =
  {
    CAMPAIGN_NOT_CONVERGED:
      'Campaign progression is paused until every participant catches up.',
    STALE_BRANCH:
      'This view is on a superseded branch of campaign history, so the campaign will not take commands from it.',
    PROJECTION_REWOUND:
      'The campaign projection was rewound to an authoritative branch.',
    PROJECTION_REBUILDING:
      'Rebuilding the campaign projection from authoritative history…',
  };

const REFUSAL_LABELS: Readonly<Record<CampaignLifecycleRefusalCode, string>> = {
  CAMPAIGN_NOT_CONVERGED: 'Progress Paused',
  STALE_BRANCH: 'Out of Date',
  PROJECTION_REWOUND: 'History Changed',
  PROJECTION_REBUILDING: 'Rebuilding',
};

/**
 * Every actionable recovery runs the same local clear (`onClearRefusal`), so
 * they share this label and pressing it sends no command; a rebuild is only
 * waited out until its lease ends.
 */
const CLEAR_HINT_LABEL = 'Check again';

const RECOVERIES: Readonly<
  Record<CampaignLifecycleRefusalCode, IGmRecoveryAction>
> = {
  CAMPAIGN_NOT_CONVERGED: {
    code: 'CAMPAIGN_NOT_CONVERGED',
    label: CLEAR_HINT_LABEL,
    description:
      'Progression resumes once every participant has caught up. Checking again retries against the campaign server.',
    actionable: true,
    serverAction: null,
  },
  STALE_BRANCH: {
    code: 'STALE_BRANCH',
    label: CLEAR_HINT_LABEL,
    description:
      'This view is on a superseded branch of campaign history. Checking again asks the campaign server to judge the next command afresh; while the branch is superseded it will refuse again.',
    actionable: true,
    serverAction: null,
  },
  PROJECTION_REWOUND: {
    code: 'PROJECTION_REWOUND',
    label: CLEAR_HINT_LABEL,
    description:
      'The campaign projection was rewound to an authoritative branch. Checking again asks the campaign server to judge the next command afresh.',
    actionable: true,
    serverAction: null,
  },
  PROJECTION_REBUILDING: {
    code: 'PROJECTION_REBUILDING',
    label: 'Wait for rebuild',
    description:
      'The campaign projection is being rebuilt from authoritative history. It reopens on its own when the rebuild finishes.',
    actionable: false,
    serverAction: null,
  },
};

function resolveRecovery(refusal: ICampaignCommandRefusal): IGmRecoveryAction {
  const local = RECOVERIES[refusal.code];
  if (refusal.recoveryAction === null || refusal.recoveryAction === '') {
    return local;
  }
  return { ...local, serverAction: refusal.recoveryAction };
}

/**
 * The WIRE door, from a socket `ErrorCodeSchema` member to a refusal. The
 * tactical `STALE_BRANCH` is turned away, `CAMPAIGN_STALE_HEAD` becomes the
 * local `STALE_BRANCH`, and `PROJECTION_REWOUND` stays reserved.
 */
const WIRE_REFUSALS: Readonly<Record<string, CampaignLifecycleRefusalCode>> = {
  CAMPAIGN_NOT_CONVERGED: 'CAMPAIGN_NOT_CONVERGED',
  PROJECTION_REBUILDING: 'PROJECTION_REBUILDING',
  CAMPAIGN_STALE_HEAD: 'STALE_BRANCH',
};

/**
 * WHAT: map a wire error code to a campaign refusal, carrying the
 * server's named recovery when the frame supplied one.
 * WHY: dropping `CAMPAIGN_STALE_HEAD` left Approve live after a lost
 * head race, and hardcoding `recoveryAction` to null hid the resync.
 */
export function campaignRefusalFromServerErrorCode(
  code: string,
  recoveryAction: string | null = null,
): ICampaignCommandRefusal | null {
  const refusal = WIRE_REFUSALS[code];
  if (refusal === undefined) {
    return null;
  }
  return {
    code: refusal,
    recoveryAction:
      recoveryAction === null || recoveryAction === '' ? null : recoveryAction,
  };
}

/**
 * The three postures a refusal can produce. Declared rather than widened
 * to `LifecycleState` so the GM posture's narrowed `state` accepts this
 * directly - and so a new refusal code cannot quietly introduce a posture
 * neither surface was written to render.
 */
type RefusalPostureState = Extract<
  LifecycleState,
  'blocked' | 'rewound' | 'rebuilding'
>;

function refusalState(
  refusal: CampaignLifecycleRefusalCode,
): RefusalPostureState {
  switch (refusal) {
    case 'PROJECTION_REBUILDING':
      return 'rebuilding';
    case 'PROJECTION_REWOUND':
      return 'rewound';
    // A stale branch and an unconverged campaign are both "the server
    // will not take this command from you yet", which is what `blocked`
    // says. The recovery text is what distinguishes them for a human.
    case 'STALE_BRANCH':
    case 'CAMPAIGN_NOT_CONVERGED':
      return 'blocked';
    default:
      return assertNever(refusal);
  }
}

/** Maps the shipped sync vocabulary onto the shared one. */
function lifecycleFromSyncState(state: CampaignSyncUxState): LifecycleState {
  switch (state) {
    case 'access-ended':
    case 'blocked':
      return 'blocked';
    // `resyncing` (a rebaseline landed) and `catching-up` (a first load)
    // are both "the stream is being brought into line" - the shared
    // vocabulary calls that `syncing`. The distinction survives in the
    // unchanged `state`/`data-sync-state` for the readers that want it.
    case 'resyncing':
    case 'catching-up':
      return 'syncing';
    case 'retrying':
      return 'reconnecting';
    case 'paused':
      return 'paused';
    // Not `live`: that claims to know that nothing is missing.
    case 'behind':
    case 'unconfirmed':
      return 'behind';
    case 'live':
      return 'live';
    default:
      return assertNever(state);
  }
}

/**
 * Adds the shared lifecycle name to a guest's sync posture.
 *
 * `commandsEnabled` is the shipped rule plus refusals: a refusal is a
 * server statement that this actor's command will not be taken, so
 * offering the control anyway would be offering a button that cannot
 * work. It is never LOOSENED here - a posture that already withheld the
 * controls keeps withholding them.
 */
export function toCampaignLifecyclePosture(
  sync: ICampaignSyncUxPosture,
  facts: ICampaignLifecycleFacts,
): ICampaignLifecyclePosture {
  const lifecycleState = deriveGuestLifecycleState(sync.state, facts);
  // Nothing the server refused earlier matters, or can be retried, any more.
  if (sync.state === 'access-ended')
    return { ...sync, lifecycleState, recovery: null };
  return {
    ...sync,
    lifecycleState,
    commandsEnabled: sync.commandsEnabled && facts.refusal === null,
    message:
      facts.refusal === null
        ? sync.state === 'unconfirmed'
          ? sync.message
          : GUEST_MESSAGES[lifecycleState]
        : REFUSAL_MESSAGES[facts.refusal.code],
    recovery: facts.refusal === null ? null : resolveRecovery(facts.refusal),
  };
}

/**
 * How well this window follows the host, in a few words and with the shared
 * state for its color. A waiting or decided proposal does not change it; a
 * refusal does, because the view is then not to be trusted.
 */
export function guestConnectionStatus(posture: ICampaignLifecyclePosture): {
  readonly label: string;
  readonly state: LifecycleState;
} {
  return posture.recovery === null
    ? {
        label: GUEST_LABELS[posture.state],
        state: lifecycleFromSyncState(posture.state),
      }
    : {
        label: REFUSAL_LABELS[posture.recovery.code],
        state: posture.lifecycleState,
      };
}

function deriveGuestLifecycleState(
  syncState: CampaignSyncUxState,
  facts: ICampaignLifecycleFacts,
): LifecycleState {
  if (syncState === 'access-ended') return 'blocked';
  // A refusal outranks the transport posture: being connected to a
  // source that will not take your command is exactly the situation
  // where a hopeful "up to date" reads as permission.
  if (facts.refusal !== null) return refusalState(facts.refusal.code);
  const mapped = lifecycleFromSyncState(syncState);
  // The decided/undecided postures only mean anything on a converged
  // view. Reporting "awaiting the GM" while the replica is mid-backfill
  // would name the wrong reason for the wait.
  if (mapped !== 'live') return mapped;
  if (facts.proposalAwaitingGm) return 'pending';
  if (facts.lastProposalCommitted) return 'finalized';
  return 'live';
}

/**
 * The host's posture.
 *
 * `sealed` is absent by construction: a campaign has no
 * declare-then-reveal phase, so there is no honest way for this surface
 * to reach it. The tactical surface, which does have one, derives it
 * there.
 */
export function deriveGmLifecyclePosture(
  input: IGmLifecycleInput,
): IGmLifecyclePosture {
  // Outranks everything: without a connection nothing below is known. A
  // decision made while reconnecting is sent when the connection is back.
  if (input.connectionGap !== undefined) {
    const returns = input.connectionGap === 'reconnecting';
    return {
      state: returns ? 'reconnecting' : 'blocked',
      message: GM_GAP_MESSAGES[input.connectionGap],
      progressionEnabled: returns,
      commandsEnabled: returns,
      recovery: null,
      connectionGap: input.connectionGap,
    };
  }
  if (input.refusal !== null) {
    const state = refusalState(input.refusal.code);
    return {
      state,
      message: REFUSAL_MESSAGES[input.refusal.code],
      progressionEnabled: false,
      // Only the convergence refusal is decided against the intent, so
      // only it leaves the non-progression commands enabled. A rebuild
      // or a stale branch is refused before the intent is read.
      commandsEnabled: input.refusal.code === 'CAMPAIGN_NOT_CONVERGED',
      recovery: resolveRecovery(input.refusal),
    };
  }
  const state: LifecycleState =
    input.pendingProposalCount > 0 ? 'pending' : 'live';
  return {
    state,
    message: GM_MESSAGES[state],
    progressionEnabled: true,
    commandsEnabled: true,
    recovery: null,
  };
}

function assertNever(value: never): never {
  throw new Error(`Unexpected campaign lifecycle input: ${String(value)}`);
}
