import type { NextRouter } from 'next/router';

import { useCallback, useRef } from 'react';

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
import { deliverKeptBattles } from '@/stores/campaign/campaignKeptBattles';
import { whyResultHasNoPlace } from '@/stores/campaign/campaignResultKeeping';
import { logger } from '@/utils/logger';

import {
  buildGameSessionRoute,
  type IPreBattleLaunchLinkage,
} from './gameSessionRoute';
import { launchBeingStored, storeLaunch } from './launchesBeingStored';
import { battleFailureToast, type IBattleToast } from './openCampaignConflict';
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
  readonly resume: ReturnType<typeof createBattleLaunchCommit>;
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
  showToast: (toast: IBattleToast) => void;
  /** Dice seed: the debug `?seed=N` from the page, or else the clock. */
  seedOverride?: number;
}

const LAUNCH_ERROR_MESSAGES: Record<BattleMode, string> = {
  auto: 'Failed to resolve battle',
  interactive: 'Failed to start interactive mode',
  spectator: 'Failed to start spectator mode',
};

/**
 * Opens the battle already fought in a campaign's encounter instead of a second
 * one: finishes one kept for the campaign, or joins one still being stored.
 * False when there is none.
 */
export async function openFoughtBattle(
  linkage: IPreBattleLaunchLinkage | undefined,
  {
    router,
    setSession,
    showToast,
  }: Pick<IPreBattleLaunchOptions, 'router' | 'setSession' | 'showToast'>,
  left: AbortSignal,
): Promise<boolean> {
  if (!linkage?.campaignId || !linkage.encounterId) return false;
  const [session] = await deliverKeptBattles(
    linkage.campaignId,
    linkage.encounterId,
  );
  if (!session) {
    const resume = launchBeingStored(linkage);
    if (!resume) return false;
    await resume(left);
    return true;
  }
  if (left.aborted) return true;
  setSession(session);
  showToast({
    message: 'Battle resolved! Reviewing results...',
    variant: 'success',
  });
  await router.push(buildGameSessionRoute(session.id, linkage));
  return true;
}

/**
 * Prepares, fights or opens, saves and publishes one battle. Failures are
 * reported through `showToast`, never thrown.
 *
 * Aborting `left` ends the visit the launch was asked in. A battle that is not
 * yet being stored is given up. One that is gets stored to the end, but is not
 * shown, opened or reported: another battle or page may have taken its place.
 * `pending` then keeps it, so a retry on a later visit opens the same battle.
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

  // The page offers a retry for exactly the launch that is kept.
  const offerRetry = () =>
    onRetryChange?.(
      pending.current && {
        encounterId: pending.current.encounterId,
        mode: pending.current.mode,
      },
    );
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
    const finish = async (
      resume: IUnfinishedLaunch['resume'],
      launch: IUnfinishedLaunch | null,
    ) => {
      const opened =
        mode === 'auto' && sessionLinkage
          ? await storeLaunch(sessionLinkage, resume, left)
          : await resume(left);
      pending.current = opened ? null : launch;
      offerRetry();
    };
    if (pending.current?.key === key) {
      if (pending.current.mode !== mode)
        throw new Error(
          'Retry the original launch before starting another battle.',
        );
      await finish(pending.current.resume, pending.current);
      return;
    }
    if (
      await openFoughtBattle(
        sessionLinkage,
        { router, setSession, showToast },
        left,
      )
    )
      return;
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
    if (left.aborted) return;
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
    const launch = linkage?.encounterId
      ? { key, mode, encounterId: linkage.encounterId, resume }
      : null;
    // After a failure, a battle outside a campaign is started anew instead.
    if (campaignId && launch) pending.current = launch;
    await finish(resume, launch);
  } catch (err) {
    logger.error(`Launch failed (${mode}):`, err);
    const refused = err instanceof EncounterSessionRefused;
    // Another encounter's launch may be the one that is kept.
    if (refused && pending.current?.encounterId === linkage?.encounterId)
      pending.current = null;
    offerRetry();
    if (left.aborted) return;
    if (refused && reviewedRules) refreshReview?.();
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
