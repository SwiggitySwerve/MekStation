/** Creating a co-op campaign from the list: its states, and what may follow what. */

interface ICreationProblem {
  readonly message: string;
  /** The player has no vault identity yet: Settings helps. */
  readonly needsIdentity: boolean;
}

export type CoopCreation = {
  /** The dialog. It cannot be closed while something runs. */
  readonly open: boolean;
} & (
  | { readonly step: 'idle'; readonly problem?: ICreationProblem }
  | { readonly step: 'creating' }
  /** A failed attempt left its campaign on the server. Nothing else may start. */
  | {
      readonly step: 'cleanup-owed' | 'cleaning';
      /** Why the attempt failed, kept until its campaign is gone. */
      readonly problem: ICreationProblem;
      readonly cleanup: () => Promise<void>;
    }
  /** The room exists, but its campaign could not be opened. */
  | {
      readonly step: 'created';
      readonly problem: ICreationProblem;
      readonly campaignId: string;
    }
);

export type CoopCreationEvent =
  | { readonly type: 'open' | 'close' | 'submit' | 'settled' }
  | {
      readonly type: 'failed';
      readonly problem: ICreationProblem;
      /** What the attempt left behind, if anything. */
      readonly cleanup?: () => Promise<void>;
      readonly campaignId?: string;
    };

export const NO_COOP_CREATION: CoopCreation = { step: 'idle', open: false };

/** The next state, or the same object when the event is not allowed in this one. */
export function nextCoopCreation(
  state: CoopCreation,
  event: CoopCreationEvent,
): CoopCreation {
  const { open } = state;
  const running = state.step === 'creating' || state.step === 'cleaning';
  switch (event.type) {
    case 'open':
      return state.step === 'idle' && !open
        ? { step: 'idle', open: true }
        : state;
    case 'close':
      if (running || !open) return state;
      // What still needs the player stays on the page; an ordinary error goes.
      return state.step === 'idle'
        ? NO_COOP_CREATION
        : { ...state, open: false };
    case 'submit':
      if (state.step === 'cleanup-owed') return { ...state, step: 'cleaning' };
      return state.step === 'idle' && open ? { step: 'creating', open } : state;
    case 'settled':
      if (!running) return state;
      // The form is back, with the reason to change something in it.
      return state.step === 'cleaning' && open
        ? { step: 'idle', open, problem: state.problem }
        : { step: 'idle', open };
    case 'failed': {
      if (!running) return state;
      const { problem, cleanup, campaignId } = event;
      // A retry that failed still owes the same cleanup.
      if (state.step === 'cleaning') return { ...state, step: 'cleanup-owed' };
      if (campaignId) return { step: 'created', open, problem, campaignId };
      if (cleanup) return { step: 'cleanup-owed', open, problem, cleanup };
      return { step: 'idle', open, problem };
    }
    default: {
      const unhandled: never = event;
      return unhandled;
    }
  }
}
