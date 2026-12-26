/**
 * Pending Outcomes Banner
 *
 * Surfaced on the campaign dashboard whenever the campaign store carries one or
 * more entries in `pendingBattleOutcomes`. Each row links to the corresponding
 * `/gameplay/games/[matchId]/review` page so the player can re-inspect the
 * outcome before advancing the day.
 *
 * When any outcome has a recorded apply error, the banner switches to a
 * critical-tone variant showing "N outcome(s) failed to apply — see details"
 * with per-match links that include the recorded error message in the link's
 * title attr.
 *
 * Pure presentational — the dashboard wires the live store to it. This
 * keeps the banner trivially testable with synthetic outcomes.
 */

import Link from 'next/link';

import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { Notice } from '@/components/ui';
import { buttonClasses } from '@/components/ui/Button';
import { plural } from '@/utils/formatting/plural';

export interface PendingOutcomesBannerProps {
  /** Live snapshot from `useCampaignStore.getPendingOutcomes()`. */
  readonly outcomes: readonly ICombatOutcome[];
  readonly recoveredIds?: readonly string[];
  readonly readOnly?: boolean;
  readonly guest?: boolean;
  /**
   * Optional matchId → error message map from
   * `useCampaignStore.getOutcomeApplyErrors()`. When non-empty, the
   * banner shows a "failed to apply" sub-line and styles affected
   * outcome links in red.
   */
  readonly applyErrors?: Readonly<Record<string, string>>;
}

export function hasRecoveredResults(
  outcomes: readonly ICombatOutcome[],
  recoveredIds?: readonly string[],
): boolean {
  return (
    outcomes.length > 0 &&
    outcomes.every(({ matchId }) => recoveredIds?.includes(matchId))
  );
}

/**
 * Render the pending-outcomes banner. Returns null when the queue is
 * empty: the dashboard re-evaluates props on every store mutation, so the
 * banner goes away once the post-battle processor drains the queue.
 */
export function PendingOutcomesBanner({
  outcomes,
  applyErrors = {},
  recoveredIds,
  readOnly,
  guest,
}: PendingOutcomesBannerProps): React.ReactElement | null {
  if (outcomes.length === 0) return null;

  const errorCount = Object.keys(applyErrors).length;
  const recovered = hasRecoveredResults(outcomes, recoveredIds);

  return (
    <Notice
      tone={errorCount > 0 ? 'error' : 'warning'}
      className={
        recovered && !readOnly && !guest
          ? 'max-w-2xl [&>svg]:mt-1 [&>svg]:self-start'
          : 'mb-6'
      }
      data-testid="pending-outcomes-banner"
    >
      <p className="font-semibold" data-testid="pending-outcomes-count">
        {plural(
          outcomes.length,
          recovered ? 'Recovered Battle Result' : 'Pending Battle Result',
        )}
        {recovered && ' Pending'}
      </p>
      {errorCount > 0 && (
        <p
          className="mt-1 text-sm font-medium text-red-300"
          data-testid="pending-outcomes-error-count"
        >
          {errorCount} outcome{errorCount === 1 ? '' : 's'} failed to apply —
          see details
        </p>
      )}
      <p className="text-text-theme-secondary mt-1 text-sm">
        {readOnly ? (
          'You can review results here. Damage, salvage and pay require a playable campaign.'
        ) : guest ? (
          'The host advances the day to apply damage, salvage and pay.'
        ) : recovered ? (
          <>
            Advance a day to apply damage,{' '}
            <span className="whitespace-nowrap">salvage and pay.</span>
          </>
        ) : (
          'Review the results or advance a day to apply damage, salvage and pay.'
        )}
      </p>
      <ul
        className={`mt-3 flex flex-wrap gap-2 ${recovered ? 'justify-end' : ''}`}
      >
        {outcomes.map((outcome, index) => {
          const error = applyErrors[outcome.matchId];
          const isError = Boolean(error);
          return (
            <li key={outcome.matchId}>
              <Link
                prefetch={false}
                href={`/gameplay/games/${outcome.matchId}/review`}
                className={buttonClasses(isError ? 'danger' : 'secondary')}
                data-testid={`pending-outcome-link-${outcome.matchId}`}
                title={error ?? undefined}
              >
                Review Result{outcomes.length > 1 ? ` ${index + 1}` : ''}
                {isError ? ' — failed' : ''}
              </Link>
            </li>
          );
        })}
      </ul>
    </Notice>
  );
}
