import { useEffect } from 'react';

import { toast } from '@/components/shared/Toast';
import { logger } from '@/utils/logger';

/** The server closes the match just after its last event reaches the page. */
export const ENDED_MATCH_DELAYS_MS = [0, 1_000, 2_000, 4_000, 8_000];

async function recordWithRetries(
  campaignId: string,
  battle: { readonly missionId: string; readonly matchId: string },
  fetchImpl: typeof fetch,
  isCancelled: () => boolean,
): Promise<void> {
  // Loaded on demand, like the campaign stores in `useCoopMissionEntry`.
  const { recordCoopBattle } =
    await import('@/stores/campaign/coopMissionOutcomes');
  let failure: unknown = null;
  for (const delay of ENDED_MATCH_DELAYS_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (isCancelled()) return;
    try {
      const result = await recordCoopBattle(campaignId, battle, fetchImpl);
      if (result !== 'not-finished') return;
      failure = null;
    } catch (error) {
      failure = error;
    }
  }
  if (failure === null || isCancelled()) return;
  logger.error('Co-op battle result was not recorded', failure);
  toast({
    message: `The battle's result is not on the campaign yet: ${
      failure instanceof Error ? failure.message : String(failure)
    } Reload this page to try again.`,
    variant: 'error',
    duration: 10_000,
  });
}

/**
 * On the campaign host's page, puts a finished hosted battle on the campaign:
 * damage, spent ammunition, pilots, contract. Does nothing for a guest.
 */
export function useRecordCoopMissionOutcome({
  finished,
  campaignId,
  missionId,
  matchId,
  fetchImpl,
}: {
  readonly finished: boolean;
  readonly campaignId: string | null;
  readonly missionId: string | null;
  readonly matchId: string | null | undefined;
  readonly fetchImpl: typeof fetch;
}): void {
  useEffect(() => {
    if (!finished || !campaignId || !missionId || !matchId) return;
    let cancelled = false;
    void recordWithRetries(
      campaignId,
      { missionId, matchId },
      fetchImpl,
      () => cancelled,
    );
    return () => {
      cancelled = true;
    };
  }, [finished, campaignId, missionId, matchId, fetchImpl]);
}
