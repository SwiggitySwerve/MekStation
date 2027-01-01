/**
 * The life of one guest proposal in the GM arbiter. The phases, who causes
 * each event and what stays refused: `campaignProposalLifecycle.RULES.md`.
 */

/**
 * - `checking`: the id is reserved, the mechanical check runs
 * - `queued`: waits for the GM, the only phase with a payload and a timer
 * - `committing`: off the queue, the log has not answered yet
 * - `settled`: the arbiter has a result for it
 * - `unconfirmed`: the commit threw and the log could not be read, so whether
 *   it was saved is unknown; waits for the log, or for the GM like `queued`
 */
export type ProposalPhase =
  | 'checking'
  | 'queued'
  | 'committing'
  | 'settled'
  | 'unconfirmed';

export type ProposalEvent =
  | 'refuse'
  | 'queue'
  | 'commit'
  | 'approve'
  | 'veto'
  | 'timeout'
  | 'close'
  | 'answered'
  | 'unread';

/** Every move there is. An event a phase does not list changes nothing. */
export const PROPOSAL_TRANSITIONS: Readonly<
  Record<ProposalPhase, Readonly<Partial<Record<ProposalEvent, ProposalPhase>>>>
> = {
  checking: { refuse: 'settled', queue: 'queued', commit: 'committing' },
  queued: {
    approve: 'committing',
    veto: 'settled',
    timeout: 'settled',
    close: 'settled',
  },
  committing: { answered: 'settled', unread: 'unconfirmed' },
  settled: {},
  // The log is asked first, whatever the GM says.
  unconfirmed: {
    approve: 'committing',
    veto: 'committing',
    answered: 'settled',
    unread: 'unconfirmed',
    close: 'settled',
  },
};

type ProposalTimer = ReturnType<typeof setTimeout>;

interface IProposalRecord<Waiting> {
  readonly phase: ProposalPhase;
  /** Set in `queued` and `unconfirmed` only. */
  readonly waiting?: Waiting;
  readonly timer?: ProposalTimer;
}

/** One record per proposal id. An id is never removed, so it is used once. */
export class CampaignProposalLifecycles<Waiting> {
  private readonly records = new Map<string, IProposalRecord<Waiting>>();

  has(proposalId: string): boolean {
    return this.records.has(proposalId);
  }

  phaseOf(proposalId: string): ProposalPhase | undefined {
    return this.records.get(proposalId)?.phase;
  }

  /** Takes the id for a new proposal; false when it was used before. */
  reserve(proposalId: string): boolean {
    if (this.records.has(proposalId)) return false;
    this.records.set(proposalId, { phase: 'checking' });
    return true;
  }

  /**
   * Applies one event. Returns the record as it was before, or null when the
   * phase does not accept the event, and then nothing has changed. The timer
   * of the phase that was left is stopped.
   */
  move(
    proposalId: string,
    event: ProposalEvent,
    queued: Pick<IProposalRecord<Waiting>, 'waiting' | 'timer'> = {},
  ): IProposalRecord<Waiting> | null {
    const before = this.records.get(proposalId);
    const phase = before && PROPOSAL_TRANSITIONS[before.phase][event];
    if (before === undefined || phase === undefined) return null;
    clearTimeout(before.timer);
    this.records.set(proposalId, { ...queued, phase });
    return before;
  }

  /** What waits for the GM, in the order the ids were reserved. */
  waiting(): Waiting[] {
    return Array.from(this.records.values()).flatMap((record) =>
      record.waiting === undefined ? [] : [record.waiting],
    );
  }
}
