/**
 * The save sent while the page closes. Its answer is never read, so this is
 * what the page knows of it instead. The states and their rules are in
 * campaignSaveState.RULES.md, "Closing save".
 */

/** What was sent: evidence to know its row again, not an acknowledgement. */
export interface IClosingSave {
  readonly campaignId: string;
  /** The compare-and-swap token it was sent against. */
  readonly baseVersion: number;
  /** Digest of the envelope fields the server stores verbatim. */
  readonly envelopeDigest: string;
  /** The campaign has not been left since. */
  readonly isOpen: () => boolean;
}

export type ClosingSaveState =
  | { readonly status: 'none' }
  /** It holds every edit, and its row was not looked for yet. */
  | { readonly status: 'sent'; readonly save: IClosingSave }
  /** Edited since. Its row still has to be known again. */
  | { readonly status: 'outdated'; readonly save: IClosingSave }
  /** Its evidence was used or is no longer needed; not edited since. */
  | { readonly status: 'spent'; readonly save: IClosingSave };

export type ClosingSaveEvent =
  | { readonly type: 'sent'; readonly save: IClosingSave }
  | { readonly type: 'edited' }
  /** Another answer decided it, or the page takes the evidence to look. */
  | { readonly type: 'settled' }
  | { readonly type: 'reset' };

export class ClosingSaveTransitionError extends Error {}

const NONE: ClosingSaveState = { status: 'none' };

/** The state after `event`. Refuses a second save of edits already sent. */
export function nextClosingSave(
  state: ClosingSaveState,
  event: ClosingSaveEvent,
): ClosingSaveState {
  switch (event.type) {
    case 'sent':
      if (state.status === 'sent' || state.status === 'spent')
        throw new ClosingSaveTransitionError(
          `Closing save cannot go from ${state.status} on ${event.type}.`,
        );
      return { status: 'sent', save: event.save };
    case 'edited':
      if (state.status === 'sent')
        return { status: 'outdated', save: state.save };
      return state.status === 'spent' ? NONE : state;
    case 'settled':
      if (state.status === 'sent') return { status: 'spent', save: state.save };
      return state.status === 'outdated' ? NONE : state;
    case 'reset':
      return NONE;
    default: {
      const unknown: never = event;
      throw new ClosingSaveTransitionError(
        `Closing save does not know ${JSON.stringify(unknown)}.`,
      );
    }
  }
}

let latest: ClosingSaveState = NONE;

/** A closing save of a campaign that was left counts as none. */
const current = (): ClosingSaveState =>
  latest.status === 'none' || latest.save.isOpen() ? latest : NONE;

export function noteClosingSave(event: ClosingSaveEvent): void {
  latest = nextClosingSave(current(), event);
}

/** Whether a closing save was sent and nothing was edited since. */
export const isClosingSaveSent = (): boolean => {
  const { status } = current();
  return status === 'sent' || status === 'spent';
};

/** The closing save whose row was not looked for yet, or `null`. */
export function unsettledClosingSave(): IClosingSave | null {
  const state = current();
  return state.status === 'sent' || state.status === 'outdated'
    ? state.save
    : null;
}
