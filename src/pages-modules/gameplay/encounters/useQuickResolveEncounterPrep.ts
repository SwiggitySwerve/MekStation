/** @spec openspec/specs/simulation-system/spec.md */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { IQuickResolveBattleConfig } from '@/simulation/QuickResolveService';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { useToast } from '@/components/shared/Toast';
import { logger } from '@/utils/logger';

import {
  isSameForecastSelection,
  useEncounterForecast,
  type IPreparedEncounterForecast,
} from './encounterForecast';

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
  const [showQuickResolveModal, setShowQuickResolveModal] = useState(false);
  const [runCount, setRunCount] = useState(100);
  const [prepared, setPrepared] = useState<IPreparedEncounterForecast | null>(
    null,
  );
  const [isPreparingBattle, setIsPreparingBattle] = useState(false);
  const { selection, prepare } = useEncounterForecast({
    encounter,
    playerForce,
    opponentForce,
    pilots,
    routeCampaignId,
    routeMissionId,
  });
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
    setIsPreparingBattle(true);
    setPrepared(null);
    setShowQuickResolveModal(false);
    try {
      setPrepared(await prepare());
      setShowQuickResolveModal(true);
    } catch (err) {
      logger.error('Quick Resolve setup failed:', err);
      showToast({
        message:
          err instanceof Error
            ? err.message
            : 'Failed to prepare Quick Resolve',
        variant: 'error',
      });
    } finally {
      setIsPreparingBattle(false);
    }
  }, [prepare, showToast]);

  const closeQuickResolveModal = useCallback(() => {
    setShowQuickResolveModal(false);
  }, []);

  return {
    battle: isCurrent ? prepared.battle : null,
    closeQuickResolveModal,
    isPreparingBattle,
    openQuickResolveModal,
    runCount,
    setRunCount,
    showQuickResolveModal: isCurrent && showQuickResolveModal,
  };
}
