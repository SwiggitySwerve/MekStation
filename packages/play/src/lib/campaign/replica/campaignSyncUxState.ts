/**
 * Synchronization state a guest can actually act on.
 *
 * A guest whose replica is catching up, retrying or refused is looking at a
 * view that may not match the campaign, so these states are persistent
 * rather than a toast: "can I act right now" has to be readable at any
 * moment.
 *
 * Strict precedence, because more than one can be true and only the most
 * severe is worth acting on:
 *
 *   access-ended > blocked > resyncing > retrying > paused > catching-up > behind > unconfirmed > live
 *
 * Commands are enabled in `live`, and in `unconfirmed`: an older server never
 * proves what arrived, and withholding there would shut its players out for
 * good. Anywhere else the code already knows that the local view is not
 * authoritative.
 */

/** The degraded postures plus the converged one. */
export type CampaignSyncUxState =
  | 'access-ended'
  | 'blocked'
  | 'resyncing'
  | 'retrying'
  | 'paused'
  | 'catching-up'
  | 'behind'
  | 'unconfirmed'
  | 'live';

export interface ICampaignSyncUxInput {
  /** The host removed this player or withdrew their access. */
  readonly accessEnded?: boolean;
  /** Transport posture reported by the replica dialler. */
  readonly connection: 'connecting' | 'connected' | 'disconnected';
  /** The game master is not connected, so the source takes no command. */
  readonly gmAway?: boolean;
  /**
   * A refusal the source returned for this grant - revoked access, a
   * delivery-identity fault, anything that will not fix itself by
   * waiting. Null while nothing has been refused.
   */
  readonly refusedReason: string | null;
  /** A rebaseline frame arrived and the fresh baseline is not yet applied. */
  readonly awaitingRebaseline: boolean;
  /** Highest sequence the source has delivered to this replica. */
  readonly deliveredSequence: number;
  /** Highest sequence this replica has actually applied. */
  readonly appliedSequence: number;
  /** False until the join handshake's first delivery frame lands. */
  readonly joinCompleted: boolean;
  /** The source still owes a view, or handed over one not installed yet. */
  readonly viewOwed?: boolean;
  /** The source asks for no receipts, so nothing shows that a view is lost. */
  readonly unconfirmed?: boolean;
}

export interface ICampaignSyncUxPosture {
  readonly state: CampaignSyncUxState;
  /**
   * Whether campaign command affordances may be offered - see the module
   * note.
   */
  readonly commandsEnabled: boolean;
  /** One sentence a player can act on, never a status code. */
  readonly message: string;
}

const MESSAGES: Readonly<Record<CampaignSyncUxState, string>> = {
  'access-ended':
    'The host ended your access to this campaign, so this page no longer follows it. To play on, ask the host to invite you again, then join from the campaign list with the new room code.',
  blocked:
    'This shared campaign is no longer syncing. Ask the campaign owner to re-share it.',
  resyncing:
    'The campaign owner changed what is shared with you. Reloading the shared view…',
  retrying: 'Reconnecting to the campaign owner…',
  paused: 'The game master is away. Proposals wait until they are back.',
  'catching-up': 'Loading the shared campaign…',
  behind: 'Catching up on recent campaign activity…',
  unconfirmed:
    'Connected to the session. The latest changes may be missing here.',
  live: 'Up to date with the campaign owner.',
};

/**
 * Derives the posture. Deliberately total and pure: the same inputs give
 * the same answer, so a surface can render it during a transition
 * without a stale flag deciding whether a button is live.
 */
export function deriveCampaignSyncUxPosture(
  input: ICampaignSyncUxInput,
): ICampaignSyncUxPosture {
  const state = deriveState(input);
  return {
    state,
    // The single place command availability is decided. A caller cannot
    // enable commands by reading a state name it happens to like.
    commandsEnabled: state === 'live' || state === 'unconfirmed',
    message: MESSAGES[state],
  };
}

function deriveState(input: ICampaignSyncUxInput): CampaignSyncUxState {
  if (input.accessEnded) return 'access-ended';
  // Any other refusal next, unconditionally. A refusal outranks a live socket:
  // being connected to a source that will not serve you is exactly the
  // situation where a hopeful "connected" reads as permission.
  if (input.refusedReason !== null) return 'blocked';
  // A rebaseline means the numbering the replica holds no longer applies.
  // Until the new baseline lands, the local view describes a share that
  // has changed underneath it.
  if (input.awaitingRebaseline) return 'resyncing';
  // A DROPPED connection is a reconnect; a first one is a load. The
  // product already distinguishes them,
  // and a player reads them differently: "reconnecting" says something
  // was working a moment ago.
  if (input.connection === 'disconnected') return 'retrying';
  // Known only while connected. Ahead of loading: a source without its game
  // master may send no first view, and that wait has this reason.
  if (input.gmAway) return 'paused';
  if (input.connection === 'connecting') return 'catching-up';
  if (!input.joinCompleted) return 'catching-up';
  // Connected and joined, but the replica has not applied everything it
  // was sent. Acting here proposes against a view known to be short.
  if (input.viewOwed || input.appliedSequence < input.deliveredSequence)
    return 'behind';
  if (input.unconfirmed) return 'unconfirmed';
  return 'live';
}

/**
 * Bridges the co-op guest mirror's status to a posture.
 *
 * `behind` comes from the connection, which knows that a view is owed. The
 * mirror carries no delivered position to compare its applied one with.
 *
 * `missing-token` is `blocked` rather than a retry posture on purpose:
 * no amount of waiting produces a credential, and telling a player
 * "reconnecting..." while nothing can reconnect is the kind of hopeful
 * status that makes people sit and wait for a thing that will not happen.
 * `closed`, a connection that has given up, is `blocked` for the same reason.
 */
export function campaignSyncPostureFromMirrorStatus(
  status:
    | 'connecting'
    | 'behind'
    | 'unconfirmed'
    | 'synced'
    | 'missing-token'
    | 'closed'
    | 'reconnecting'
    | 'paused'
    | 'access-ended',
): ICampaignSyncUxPosture {
  const joined =
    status === 'synced' || status === 'behind' || status === 'unconfirmed';
  return deriveCampaignSyncUxPosture({
    accessEnded: status === 'access-ended',
    connection: joined
      ? 'connected'
      : status === 'reconnecting'
        ? 'disconnected'
        : 'connecting',
    gmAway: status === 'paused',
    refusedReason:
      status === 'missing-token'
        ? 'missing-grant-token'
        : status === 'closed'
          ? 'connection-closed'
          : null,
    awaitingRebaseline: false,
    deliveredSequence: 0,
    appliedSequence: 0,
    joinCompleted: joined,
    viewOwed: status === 'behind',
    unconfirmed: status === 'unconfirmed',
  });
}
