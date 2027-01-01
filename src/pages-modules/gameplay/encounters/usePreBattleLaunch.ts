import type { NextRouter } from 'next/router';

import { useCallback, useRef } from 'react';

import type { ToastConfig } from '@/components/shared/Toast';
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { SpectatorMode } from '@/stores/useGameplayStore';
import type { IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameCreatedPayload, IGameSession } from '@/types/gameplay';
import type { IPilot } from '@/types/pilot';

import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import { withDesignNames } from '@/lib/battle-session/preBattleSessionBuilder';
import { resolveLaunchCampaign } from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import { playBattleInWorker } from '@/lib/encounters/playRunsInWorker';
import { noStartReason } from '@/lib/gameplay/noStartReason';
import { EncounterSessionRefused } from '@/services/encounter/EncounterLifecycle';
import {
  reviewedEncounterRules,
  type EncounterRulePreview,
} from '@/services/encounter/encounterRulePreview';
import { whyResultHasNoPlace } from '@/stores/campaign/campaignResultKeeping';
import { logger } from '@/utils/logger';

import {
  buildGameSessionRoute,
  type IPreBattleLaunchLinkage,
} from './gameSessionRoute';
import { battleFailureToast } from './openCampaignConflict';
import {
  createBattleLaunchCommit,
  type BattleMode,
} from './preBattleLaunchCommit';
import {
  prepareEncounterBattle,
  type EncounterBattleConfig,
} from './prepareEncounterBattle';

export interface ILaunchRetry {
  readonly encounterId: string;
  readonly mode: BattleMode;
}
interface IUnfinishedLaunch extends ILaunchRetry {
  readonly key: string;
  readonly resume: () => Promise<void>;
}

/** The launch that started and has not finished opening, for a retry. */
export interface IPendingLaunch {
  current: IUnfinishedLaunch | null;
}

export interface IPreBattleLaunchOptions {
  onRetryChange?: (value: ILaunchRetry | null) => void;
  playerForce: IForce | undefined;
  opponentForce: IForce | undefined;
  mapConfig: IMapConfiguration | undefined;
  /**
   * The page offers the map, so a battle in which a unit has no place to start
   * is refused. Elsewhere the player could not change it.
   */
  choosesMap?: boolean;
  gameConfig?: EncounterBattleConfig;
  linkage?: IPreBattleLaunchLinkage;
  reviewedRules?: EncounterRulePreview;
  refreshReview?: () => void;
  pilots: readonly IPilot[];
  router: NextRouter;
  setSession: (session: IGameSession) => void;
  setInteractiveSession: (session: InteractiveSession) => void;
  setSpectatorMode: (session: InteractiveSession, mode: SpectatorMode) => void;
  setIsResolving: (isResolving: boolean) => void;
  showToast: (toast: {
    message: string;
    variant: 'success' | 'error';
    duration?: number;
    action?: ToastConfig['action'];
  }) => void;
  /** Dice seed: the debug `?seed=N` from the page, or else the clock. */
  seedOverride?: number;
}

const LAUNCH_ERROR_MESSAGES: Record<BattleMode, string> = {
  auto: 'Failed to resolve battle',
  interactive: 'Failed to start interactive mode',
  spectator: 'Failed to start spectator mode',
};

/**
 * Prepares, fights or opens, saves and publishes one battle. Failures are
 * reported through `showToast`, never thrown. Aborting `left` gives up an
 * automatic battle that is still being played; once it is over it is saved.
 */
export async function launchPreBattle(
  mode: BattleMode,
  {
    playerForce,
    opponentForce,
    mapConfig,
    choosesMap,
    gameConfig,
    linkage,
    reviewedRules,
    refreshReview,
    onRetryChange,
    pilots,
    router,
    setSession,
    setInteractiveSession,
    setSpectatorMode,
    setIsResolving,
    showToast,
    seedOverride,
  }: IPreBattleLaunchOptions,
  pending: IPendingLaunch,
  left: AbortSignal,
): Promise<void> {
  if (!playerForce || !opponentForce) {
    showToast({
      message: 'Encounter forces not configured',
      variant: 'error',
    });
    return;
  }

  setIsResolving(true);
  try {
    const resolvedCampaign = resolveLaunchCampaign(
      linkage?.campaignId,
      playerForce,
      opponentForce,
    );
    if (resolvedCampaign.conflict)
      throw new Error('The encounter forces belong to different campaigns.');
    const campaignId = resolvedCampaign.campaignId;
    const sessionLinkage = campaignId ? { ...linkage, campaignId } : linkage;
    const key = JSON.stringify([
      campaignId,
      linkage?.encounterId,
      linkage?.contractId,
      linkage?.scenarioId,
      linkage?.missionId,
    ]);
    const finish = async (resume: () => Promise<void>) => {
      await resume();
      pending.current = null;
      onRetryChange?.(null);
    };
    if (pending.current?.key === key) {
      if (pending.current.mode !== mode)
        throw new Error(
          'Retry the original launch before starting another battle.',
        );
      await finish(pending.current.resume);
      return;
    }
    pending.current = null;
    const { prepared, engineConfig } = await prepareEncounterBattle({
      playerForce,
      opponentForce,
      pilots,
      resolved: resolvedCampaign,
      encounterId: linkage?.encounterId,
      mapConfig,
      fights: mode === 'interactive',
      gameConfig,
      reviewedRules: (id) =>
        reviewedEncounterRules(reviewedRules, id, linkage?.encounterId),
    });
    const {
      playerAdapted,
      opponentAdapted,
      gameUnits,
      unitManifest,
      assignedCatalogUnits,
    } = prepared;
    const battle = {
      engineConfig: { seed: seedOverride, ...engineConfig },
      playerUnits: playerAdapted,
      opponentUnits: opponentAdapted,
      gameUnits,
      linkage: sessionLinkage,
    };
    const interactive =
      mode === 'auto'
        ? undefined
        : createLiveBattleEngine(battle.engineConfig).createInteractiveSession(
            playerAdapted,
            opponentAdapted,
            gameUnits,
            sessionLinkage,
          );
    const session = interactive
      ? interactive.getSession()
      : await playBattleInWorker(battle, left);
    if (!session) return;
    const noStart =
      choosesMap &&
      noStartReason(
        await withDesignNames(
          session.events[0]!.payload as IGameCreatedPayload,
        ),
      );
    if (noStart) throw new Error(noStart);
    const resume = createBattleLaunchCommit(
      session,
      mode,
      sessionLinkage,
      { unitManifest, assignedCatalogUnits },
      (outcomePublished) => {
        if (!interactive) {
          setSession(session);
          logger.info('Auto-resolve complete', {
            sessionId: session.id,
            turns: session.currentState.turn,
            result: session.currentState.result,
            campaignId,
            contractId: linkage?.contractId ?? null,
            scenarioId: linkage?.scenarioId ?? null,
            outcomePublished,
          });
        } else if (mode === 'interactive') {
          setInteractiveSession(interactive);
          logger.info('Interactive session created', {
            sessionId: session.id,
          });
        } else {
          setSpectatorMode(interactive, {
            enabled: true,
            playing: true,
            speed: 1,
          });
          logger.info('Spectator session created', {
            sessionId: session.id,
          });
        }
        showToast({
          message:
            mode === 'auto'
              ? 'Battle resolved! Reviewing results...'
              : mode === 'interactive'
                ? 'Launching interactive battle...'
                : 'Launching spectator mode...',
          variant: 'success',
        });
      },
      async () => {
        const navigated = await router.push(
          buildGameSessionRoute(
            session.id,
            sessionLinkage,
            mode === 'spectator',
          ),
        );
        if (navigated === false) throw new Error(LAUNCH_ERROR_MESSAGES[mode]);
      },
    );
    if (campaignId && linkage?.encounterId)
      pending.current = {
        key,
        mode,
        encounterId: linkage.encounterId,
        resume,
      };
    await finish(resume);
  } catch (err) {
    logger.error(`Launch failed (${mode}):`, err);
    if (err instanceof EncounterSessionRefused) {
      pending.current = null;
      onRetryChange?.(null);
      if (reviewedRules) refreshReview?.();
    } else if (pending.current) {
      const { encounterId, mode: original } = pending.current;
      onRetryChange?.({ encounterId, mode: original });
    }
    showToast(battleFailureToast(err, LAUNCH_ERROR_MESSAGES[mode], router));
  } finally {
    setIsResolving(false);
  }
}

export function usePreBattleLaunch(
  options: IPreBattleLaunchOptions,
): (mode: BattleMode) => Promise<void> {
  const launchInFlightRef = useRef(false);
  const pending = useRef<IUnfinishedLaunch | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const untilLeft = useLeaveSignal(options.linkage?.encounterId);
  return useCallback(
    async (mode: BattleMode) => {
      if (launchInFlightRef.current) return;
      launchInFlightRef.current = true;
      const left = untilLeft();
      try {
        // A battle that already started is finished, never refused.
        let refusal: string | null = null;
        const { linkage } = latest.current;
        const started =
          pending.current !== null &&
          pending.current.encounterId === linkage?.encounterId;
        if (linkage?.campaignId && !started) {
          // It may have to save the campaign first.
          latest.current.setIsResolving(true);
          try {
            refusal = await whyResultHasNoPlace();
          } finally {
            latest.current.setIsResolving(false);
          }
          // The page may be gone, or show another encounter by now.
          if (left.aborted) return;
        }
        if (refusal) {
          latest.current.showToast({
            message: refusal,
            variant: 'error',
            duration: 0,
          });
          return;
        }
        await launchPreBattle(mode, latest.current, pending, left);
      } finally {
        launchInFlightRef.current = false;
      }
    },
    [untilLeft],
  );
}
