/**
 * The lifecycle vocabulary shared by the tactical, campaign and GM surfaces,
 * so a test, a screen reader and a player read the same names on each.
 * The union is deliberately total across the surfaces: one that cannot reach
 * a posture never derives it. `live` is the converged case, named so that a
 * banner also has a word for nothing being wrong.
 */
export type LifecycleState =
  | 'pending'
  | 'sealed'
  | 'finalized'
  | 'syncing'
  | 'reconnecting'
  | 'paused'
  | 'behind'
  | 'blocked'
  | 'rewound'
  | 'rebuilding'
  | 'live';

/**
 * Typed signals owned by `add-authoritative-history-branches`. No
 * surface emits either one today. They are declared here so the branch
 * work can route its signal into an existing derivation instead of
 * inventing a posture and a locator at the same time - and so a test can
 * prove that no LIVE signal reaches them in the meantime.
 */
export type LifecycleProjectionSignal =
  | 'PROJECTION_REWOUND'
  | 'PROJECTION_REBUILDING';

/**
 * Tone per posture, using palette classes already used by sibling
 * surfaces. Keyed by the shared state so a posture cannot pick up a
 * colour that contradicts what another surface shows for the same word.
 */
export const LIFECYCLE_TONE: Readonly<Record<LifecycleState, string>> = {
  pending: 'border-amber-700 bg-amber-900/30 text-amber-200',
  sealed: 'border-violet-700 bg-violet-950/30 text-violet-200',
  finalized: 'border-emerald-700 bg-emerald-950/30 text-emerald-200',
  syncing: 'border-amber-700 bg-amber-900/30 text-amber-200',
  reconnecting: 'border-amber-700 bg-amber-900/30 text-amber-200',
  paused: 'border-amber-700 bg-amber-900/30 text-amber-200',
  behind: 'border-sky-700 bg-sky-900/30 text-sky-200',
  blocked: 'border-red-700 bg-red-950/40 text-red-200',
  rewound: 'border-sky-700 bg-sky-900/30 text-sky-200',
  rebuilding: 'border-sky-700 bg-sky-900/30 text-sky-200',
  live: 'border-emerald-700 bg-emerald-950/30 text-emerald-200',
};

const WAITING = {
  icon: 'clock',
  color: 'text-amber-400',
  edge: 'border-amber-400',
} as const;
const CHANGING = {
  icon: 'clock',
  color: 'text-sky-400',
  edge: 'border-sky-400',
} as const;
/** Without a hue: green, where the host reads "Saved", reads as saved. */
const IN_TOUCH = {
  icon: 'network',
  color: 'text-text-theme-secondary',
  edge: 'border-edge-box',
} as const;

/** The icon of each posture where it stands without a box, and its edge. */
export const LIFECYCLE_MARK: Readonly<
  Record<
    LifecycleState,
    {
      readonly icon: 'network' | 'clock' | 'warning';
      readonly color: string;
      readonly edge: string;
    }
  >
> = {
  pending: WAITING,
  sealed: {
    icon: 'clock',
    color: 'text-violet-400',
    edge: 'border-violet-400',
  },
  finalized: IN_TOUCH,
  syncing: WAITING,
  reconnecting: WAITING,
  paused: WAITING,
  behind: CHANGING,
  blocked: {
    icon: 'warning',
    color: 'text-red-400',
    edge: 'border-red-500',
  },
  rewound: CHANGING,
  rebuilding: CHANGING,
  live: IN_TOUCH,
};
