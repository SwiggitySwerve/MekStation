/** @spec openspec/specs/encounter-system/spec.md */
import type { NextRouter } from 'next/router';

import { useCallback, useRef } from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { SpectatorMode } from '@/stores/useGameplayStore';
import type { IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameSession } from '@/types/gameplay';
import type { IPilot } from '@/types/pilot';

import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { EncounterSessionRefused } from '@/services/encounter/EncounterLifecycle';
import {
  reviewedEncounterRules,
  type EncounterRulePreview,
} from '@/services/encounter/encounterRulePreview';
import { logger } from '@/utils/logger';

import {
  buildGameSessionRoute,
  createBattleLaunchCommit,
  type BattleMode,
  type IPreBattleLaunchLinkage,
} from './preBattleLaunchCommit';
import { resolveLaunchCampaign } from './preBattleLaunchLinkage';
import {
  prepareEncounterBattle,
  type EncounterBattleConfig,
} from './prepareEncounterBattle';
export {
  buildGameSessionRoute,
  publishAutoResolvedCampaignOutcome,
  type BattleMode,
  type IPreBattleLaunchLinkage,
} from './preBattleLaunchCommit';

export interface ILaunchRetry {
  readonly encounterId: string;
  readonly mode: BattleMode;
}
interface IUnfinishedLaunch extends ILaunchRetry {
  readonly key: string;
  readonly resume: () => Promise<void>;
}

interface UsePreBattleLaunchOptions {
  onRetryChange?: (value: ILaunchRetry | null) => void;
  playerForce: IForce | undefined;
  opponentForce: IForce | undefined;
  mapConfig: IMapConfiguration | undefined;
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
  showToast: (toast: { message: string; variant: 'success' | 'error' }) => void;
  /**
   * Debug `?seed=N` override parsed by the pre-battle page (design D5).
   * When present it replaces `Date.now()` as the engine's dice seed so a
   * launch is reproducible; absent/invalid values fall back to `Date.now()`
   * (unchanged pre-change behavior).
   */
  seedOverride?: number;
}

function getLaunchErrorMessage(mode: BattleMode): string {
  switch (mode) {
    case 'auto':
      return 'Failed to resolve battle';
    case 'interactive':
      return 'Failed to start interactive mode';
    case 'spectator':
      return 'Failed to start spectator mode';
    default:
      return 'Failed to launch battle';
  }
}

function getLaunchErrorLogLabel(mode: BattleMode): string {
  switch (mode) {
    case 'auto':
      return 'Auto-resolve failed:';
    case 'interactive':
      return 'Interactive mode failed:';
    case 'spectator':
      return 'Spectator mode failed:';
    default:
      return 'Battle launch failed:';
  }
}

export function usePreBattleLaunch({
  playerForce,
  opponentForce,
  mapConfig,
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
}: UsePreBattleLaunchOptions): (mode: BattleMode) => Promise<void> {
  const launchInFlightRef = useRef(false);
  const pending = useRef<IUnfinishedLaunch | null>(null);
  return useCallback(
    async (mode: BattleMode) => {
      if (launchInFlightRef.current) return;
      if (!playerForce || !opponentForce) {
        showToast({
          message: 'Encounter forces not configured',
          variant: 'error',
        });
        return;
      }

      launchInFlightRef.current = true;
      setIsResolving(true);
      try {
        const resolvedCampaign = resolveLaunchCampaign(
          linkage?.campaignId,
          playerForce,
          opponentForce,
        );
        if (resolvedCampaign.conflict)
          throw new Error(
            'The encounter forces belong to different campaigns.',
          );
        const campaignId = resolvedCampaign.campaignId;
        const sessionLinkage = campaignId
          ? { ...linkage, campaignId }
          : linkage;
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
          mapConfig,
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
        const engine = createLiveBattleEngine({
          seed: seedOverride,
          ...engineConfig,
        });

        const args = [
          playerAdapted,
          opponentAdapted,
          gameUnits,
          sessionLinkage,
        ] as const;
        const interactive =
          mode === 'auto'
            ? undefined
            : engine.createInteractiveSession(...args);
        const session = interactive
          ? interactive.getSession()
          : engine.runToCompletion(...args);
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
              buildGameSessionRoute(session.id, sessionLinkage),
            );
            if (navigated === false)
              throw new Error(getLaunchErrorMessage(mode));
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
        logger.error(getLaunchErrorLogLabel(mode), err);
        if (err instanceof EncounterSessionRefused) {
          pending.current = null;
          onRetryChange?.(null);
          if (reviewedRules) refreshReview?.();
        } else if (pending.current) {
          const { encounterId, mode: original } = pending.current;
          onRetryChange?.({ encounterId, mode: original });
        }
        showToast({
          message:
            err instanceof Error ? err.message : getLaunchErrorMessage(mode),
          variant: 'error',
        });
      } finally {
        launchInFlightRef.current = false;
        setIsResolving(false);
      }
    },
    [
      playerForce,
      opponentForce,
      mapConfig,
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
    ],
  );
}
