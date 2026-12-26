import { useCallback, useEffect, useState } from 'react';

import type { IResolvedLaunchCampaign } from '@/lib/campaign/encounter/preBattleLaunchLinkage';

import { BattleRulesSummary } from '@/components/gameplay/campaignRules/BattleRulesSummary';
import { Button, LoadingState, Notice } from '@/components/ui';
import {
  fetchEncounterPreview,
  type EncounterRulePreview,
} from '@/services/encounter/encounterRulePreview';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

interface IPreviewResult {
  readonly key: string;
  readonly review?: EncounterRulePreview;
  readonly error?: string;
}

interface IBattleRulesStatus extends Omit<IPreviewResult, 'key'> {
  readonly ready: boolean;
  readonly refresh: () => void;
}

export function useEncounterBattleRules(
  encounterId: string | undefined,
  { campaignId, conflict }: IResolvedLaunchCampaign,
): IBattleRulesStatus {
  const [generation, renew] = useState(0);
  const refresh = useCallback(() => renew((value) => value + 1), []);
  const [held, setHeld] = useState<IPreviewResult>();
  const key = JSON.stringify([encounterId, campaignId, generation, conflict]);
  useEffect(() => {
    if (!encounterId || !campaignId || conflict) return;
    const abort = new AbortController();
    void fetchEncounterPreview(encounterId, campaignId, abort.signal)
      .then((review) => {
        if (!abort.signal.aborted) setHeld({ key, review });
      })
      .catch((error: unknown) => {
        if (!abort.signal.aborted)
          setHeld({
            key,
            error:
              error instanceof Error
                ? error.message
                : 'Cannot verify the battle rules.',
          });
      });
    return () => abort.abort();
  }, [key, campaignId, encounterId, conflict]);
  const current = key === held?.key ? held : undefined;
  const error = conflict
    ? 'The selected forces belong to different campaigns. Check their assignments.'
    : current?.error;
  return {
    ready: !conflict && (!campaignId || !!current?.review),
    review: current?.review,
    error,
    refresh,
  };
}

export function EncounterBattleRules({
  ready,
  review,
  error,
  refresh,
  chosen,
}: IBattleRulesStatus & {
  /** The encounter's own rules, as they are set now. */
  readonly chosen: readonly string[];
}): React.JSX.Element {
  if (error)
    return (
      <Notice
        className="mb-4"
        action={
          <Button type="button" size="sm" onClick={refresh}>
            Refresh Battle Rules
          </Button>
        }
      >
        {error}
      </Notice>
    );
  if (!ready) return <LoadingState message="Loading battle rules…" />;
  return (
    <div className="mb-6">
      <BattleRulesSummary
        heading="h2"
        chosen={chosen}
        rules={
          review
            ? reviewHouseRules(review.selection).recorded
            : STANDALONE_HOUSE_RULES
        }
      />
      {review && (
        <button
          type="button"
          className="mt-2 text-sm underline pointer-coarse:min-h-11"
          onClick={refresh}
        >
          Refresh Battle Rules
        </button>
      )}
    </div>
  );
}
