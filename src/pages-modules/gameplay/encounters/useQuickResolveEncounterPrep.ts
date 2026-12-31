import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { useToast } from '@/components/shared/Toast';
import {
  DEFAULT_RUN_COUNT,
  type IQuickResolveBattleConfig,
} from '@/simulation/QuickResolveService';
import { logger } from '@/utils/logger';

import {
  isSameForecastSelection,
  useEncounterForecast,
  type IPreparedEncounterForecast,
} from './encounterForecast';
import { battleFailureToast } from './openCampaignConflict';

export type QuickResolvePrepResult = {
  readonly battle: IQuickResolveBattleConfig | null;
  readonly closeQuickResolveModal: () => void;
  readonly isPreparingBattle: boolean;
  readonly openQuickResolveModal: () => Promise<void>;
  readonly runCount: number;
  readonly setRunCount: React.Dispatch<React.SetStateAction<number>>;
  readonly showQuickResolveModal: boolean;
};

/**
 * Prepares the encounter forecast from the same owners as the pre-battle
 * launch. A prepared forecast is dropped as soon as anything it was built
 * from changes, so the modal never simulates a stale selection.
 */
export function useQuickResolveEncounterPrep({
  encounter,
  playerForce,
  opponentForce,
  pilots,
  routeCampaignId,
  routeMissionId,
  showToast,
  onInvalidate,
}: {
  /** Required for a forecast; without it Quick Resolve refuses. */
  readonly encounter?: IEncounter | null;
  readonly playerForce: IForce | undefined;
  readonly opponentForce: IForce | undefined;
  readonly pilots: readonly IPilot[];
  readonly routeCampaignId?: string | null;
  readonly routeMissionId?: string | null;
  readonly showToast: ReturnType<typeof useToast>['showToast'];
  /** Called when a prepared forecast no longer matches the encounter. */
  readonly onInvalidate?: () => void;
}): QuickResolvePrepResult {
  const router = useRouter();
  const [showQuickResolveModal, setShowQuickResolveModal] = useState(false);
  const [runCount, setRunCount] = useState(DEFAULT_RUN_COUNT);
  const [prepared, setPrepared] = useState<IPreparedEncounterForecast | null>(
    null,
  );
  const { selection, prepare } = useEncounterForecast({
    encounter,
    playerForce,
    opponentForce,
    pilots,
    routeCampaignId,
    routeMissionId,
  });
  // A pending forecast belongs to a single press. Leaving drops its wait
  // immediately. Only that press may release its own wait when it settles.
  const [preparation, setPreparation] = useState<ReturnType<
    typeof prepare
  > | null>(null);
  useEffect(() => {
    setPreparation(null);
  }, [encounter?.id]);
  const isCurrent =
    prepared !== null && isSameForecastSelection(prepared.selection, selection);
  const invalidate = useRef(onInvalidate);
  invalidate.current = onInvalidate;

  useEffect(() => {
    if (prepared === null || isCurrent) return;
    setPrepared(null);
    setShowQuickResolveModal(false);
    invalidate.current?.();
  }, [prepared, isCurrent]);

  const openQuickResolveModal = useCallback(async () => {
    const requested = prepare();
    setPreparation(requested);
    setPrepared(null);
    setShowQuickResolveModal(false);
    try {
      const next = await requested;
      if (!next) return;
      setPrepared(next);
      setShowQuickResolveModal(true);
    } catch (err) {
      logger.error('Quick Resolve setup failed:', err);
      showToast(
        battleFailureToast(err, 'Failed to prepare Quick Resolve', router),
      );
    } finally {
      setPreparation((active) => (active === requested ? null : active));
    }
  }, [prepare, router, showToast]);

  const closeQuickResolveModal = useCallback(() => {
    setShowQuickResolveModal(false);
  }, []);

  return {
    battle: isCurrent ? prepared.battle : null,
    closeQuickResolveModal,
    isPreparingBattle: preparation !== null,
    openQuickResolveModal,
    runCount,
    setRunCount,
    showQuickResolveModal: isCurrent && showQuickResolveModal,
  };
}
