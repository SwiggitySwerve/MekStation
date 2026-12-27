/**
 * What a GM reads about a rewind preview, and whether they may act on it.
 *
 * The server's `detail` text is written for an operator and is never shown:
 * only the closed `reason` is phrased. `GM_REWIND_REFUSAL_PHRASING` is a total
 * record over the refusals, so each one needs its own sentence.
 */

import type {
  GmCombatRewindCommitRefusal,
  GmCombatRewindCommitResult,
} from '@/lib/multiplayer/server/history/GmCombatRewindResult';
import type { GmCombatRewindPreviewResult } from '@/lib/multiplayer/server/history/GmCombatRewindResult';

import { plural } from '@/utils/formatting/plural';

/**
 * A preview the surface could not get an answer to at all: the request
 * threw, or the route replied with a transport error carrying no `kind`.
 * Deliberately carries NO message - what threw is a network fact about a
 * server, and putting it in the type is how it reaches a GM by accident.
 */
export interface IGmRewindPreviewUnavailable {
  readonly kind: 'unavailable';
}

export type GmRewindPreviewOutcome =
  | GmCombatRewindPreviewResult
  | IGmRewindPreviewUnavailable;

type PreviewOk = Extract<GmCombatRewindPreviewResult, { kind: 'preview' }>;
type CommitOk = Extract<GmCombatRewindCommitResult, { kind: 'committed' }>;
type AnyRewindRefused = {
  readonly kind: 'refused';
  readonly reason: GmCombatRewindCommitRefusal;
  readonly detail: string;
};

/**
 * One GM-facing sentence per refusal. Total over the commit union by type,
 * so a commit-only member cannot ship without a sentence of its own.
 */
const GM_REWIND_REFUSAL_PHRASING: Readonly<
  Record<GmCombatRewindCommitRefusal, string>
> = Object.freeze({
  'gm-role-required':
    'Only the game master for this match can preview a rewind.',
  'actor-mismatch':
    'This request was signed by a different account than the one holding game master authority here.',
  'state-not-owned': 'This match is not under your game master authority.',
  'replacement-events-unsupported':
    'A rewind can only take history back. It cannot put different events in place of the ones it removes.',
  PROJECTION_REBUILDING:
    'Another correction is rebuilding this match history. Ask again once it settles.',
  'campaign-receipt-delivered':
    'A campaign has already taken delivery of this combat outcome, so a combat-only rewind cannot unmake what was spent on it.',
  'match-completed':
    'This match has ended. Its history can no longer be rewound.',
  STALE_BRANCH:
    'Your view names a different branch than the one this match is on. Catch up before rewinding.',
  STALE_REVISION:
    'This match has moved on since your view was built. Catch up before rewinding.',
  STALE_GENERATION:
    'This match history has been corrected since your view was built. Catch up before rewinding.',
  'rewind-target-above-head':
    'There is no earlier point this battle can go back to yet.',
  'rewind-target-below-branch-base':
    'This battle was already rewound, and it cannot go back further than that point.',
  'rewind-target-inside-order':
    'That point lies in the middle of an order. Choose a point between two orders.',
  // The two members below are answered by the preview ROUTE, not the
  // module: a match with no authoritative history yet, and a match with
  // hidden information whose host plays on a side of it. They arrived with
  // the route and the compiler refused this map until each had its sentence,
  // which is exactly the tripwire the total record exists to be.
  'no-authoritative-history':
    'This match has no authoritative history to rewind yet. Play a turn first, then ask again.',
  'fog-preview-unsupported':
    'This battle has hidden information. Only a game master who holds no side can take it back, because the preview shows what the sides hide from each other.',
  // Commit-only: preview cannot produce these because it writes nothing.
  'candidate-verification-failed':
    'The proposed rewind did not match this match history. Nothing was changed.',
  'generation-exhausted':
    'This match has no more corrections left to spend. Nothing was changed.',
  'correction-lease-held':
    'Another correction is already holding this match history. Ask again once it finishes.',
});

/**
 * Every refusal the GM can be shown, derived from the phrasing record. The
 * record's totality is the type-level pin; this is its runtime shadow, so
 * a sweep cannot fall behind the union by being written out by hand.
 */
export const GM_REWIND_REFUSAL_REASONS: readonly GmCombatRewindCommitRefusal[] =
  Object.freeze(
    Object.keys(GM_REWIND_REFUSAL_PHRASING) as GmCombatRewindCommitRefusal[],
  );

/** Shown when the server could not be asked, or did not answer in kind. */
export const PREVIEW_UNAVAILABLE_PHRASING =
  'The match server could not answer the preview request. Nothing was changed; you can ask again.';

/**
 * Shown when a rewind was sent and no readable answer came back. The server
 * saves a rewind before it answers, so it may stand.
 */
export const COMMIT_UNKNOWN_PHRASING =
  'The match server did not answer the rewind, so it may or may not have happened. Close this and check the board and the battle log before rewinding again.';

/** The refusal sentence for this reason. The server `detail` is dropped. */
export function describeRewindRefusal(refusal: AnyRewindRefused): string {
  return GM_REWIND_REFUSAL_PHRASING[refusal.reason];
}

/**
 * What a GM reads after a rewind lands; the count is how many saved records
 * the activation marked out of date.
 */
export function describeRewindCommitted(result: CommitOk): string {
  const count = result.invalidations.length;
  return count === 0
    ? 'The battle was taken back.'
    : `The battle was taken back. ${plural(count, 'saved record')} of it ${count === 1 ? 'is' : 'are'} now out of date.`;
}

/**
 * The blast radius, from BOTH halves of the preview. The affected
 * artifacts and the changed viewer projections are different costs - one
 * is saved work that goes stale, the other is what a player would see
 * change under them - and a summary that mentioned only one would let the
 * GM approve the other unseen.
 */
export function describeRewindBlastRadius(
  preview: PreviewOk,
  /** The turn and phase the battle goes back to, for example "Turn 2, Movement". */
  place: string,
): string {
  const artifactCount = preview.entries.length;
  const viewerCount = preview.changedViewerIds.length;

  const artifactClause =
    artifactCount === 0
      ? 'No saved record of this battle is affected.'
      : `${plural(artifactCount, 'saved record')} of this battle will be out of date.`;
  const viewerClause =
    viewerCount === 0
      ? 'Nobody will see a difference.'
      : viewerCount === 1
        ? '1 person will see the battle change.'
        : `${viewerCount} people will see the battle change.`;

  return (
    `The battle goes back to ${place}, and every later order is taken ` +
    `back. ${viewerClause} ${artifactClause}`
  );
}

export interface IGmRewindArm {
  readonly enabled: boolean;
  /** Why not, when not. Rendered - a reason nothing renders reaches nobody. */
  readonly disabledReason: string | null;
}

const ARMED: IGmRewindArm = Object.freeze({
  enabled: true,
  disabledReason: null,
});

export const PREVIEW_UNBUILT_REASON =
  'Going back is not possible in this battle yet.';
export const CONFIRM_UNBUILT_REASON =
  'This build can show the effect of a rewind but cannot apply one yet.';
export const CONFIRM_NEEDS_PREVIEW_REASON =
  'There is nothing to apply until a preview comes back.';

/**
 * Whether the GM may ask for a preview: not on a page that passes no request,
 * nor while the battle is paused.
 */
export function rewindPreviewArm(
  hasProducer: boolean,
  paused: boolean,
): IGmRewindArm {
  if (hasProducer && !paused) return ARMED;
  return Object.freeze({
    enabled: false,
    disabledReason: paused ? 'The battle is paused.' : PREVIEW_UNBUILT_REASON,
  });
}

/**
 * Whether the GM may apply the rewind on screen: only a preview answer can be
 * applied, and only where the page passes a commit request.
 */
export function rewindConfirmArm(
  outcome: GmRewindPreviewOutcome | null,
  hasProducer: boolean,
): IGmRewindArm {
  if (outcome === null || outcome.kind !== 'preview') {
    return Object.freeze({
      enabled: false,
      disabledReason: CONFIRM_NEEDS_PREVIEW_REASON,
    });
  }
  return hasProducer
    ? ARMED
    : Object.freeze({ enabled: false, disabledReason: CONFIRM_UNBUILT_REASON });
}
