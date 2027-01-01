/**
 * The saved order that the live battle has not taken over yet.
 *
 *   clear -- hold(id) --> held(id)    saved, but the journal copy or the check
 *                                     of the resulting state failed
 *   held(id) -- hold(id) --> held(id) the next attempt failed as well
 *   held(id) -- release(id) --> clear the battle took over this very order
 *   clear -- release(id) --> clear    an order that was never held back
 *   any -- leaveBranch --> clear      a rewind took the battle to another branch
 *
 * One order at a time: while one is held, nothing may be decided on the older
 * state, or it would be saved over the held one. A different id is therefore a
 * fault of the caller. It throws and changes nothing, so the held order stays
 * to be sent. The message goes to the server log and names no order: an id can
 * belong to a private vote.
 */
export class HeldOrder {
  private held?: string;

  get commandId(): string | undefined {
    return this.held;
  }

  hold(commandId: string): void {
    this.requireSame('hold', commandId);
    this.held = commandId;
  }

  release(commandId: string): void {
    this.requireSame('release', commandId);
    this.held = undefined;
  }

  leaveBranch(): void {
    this.held = undefined;
  }

  private requireSame(event: 'hold' | 'release', commandId: string): void {
    if (this.held !== undefined && this.held !== commandId)
      throw new HeldOrderTransitionError(event);
  }
}

export class HeldOrderTransitionError extends Error {
  constructor(event: 'hold' | 'release') {
    super(`HeldOrder: ${event} of another order while one is held`);
    this.name = 'HeldOrderTransitionError';
  }
}
