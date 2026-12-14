import type { NextRouter } from 'next/router';

import { useCallback, useRef } from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { SpectatorMode } from '@/stores/useGameplayStore';
import type { BattleUnitManifest } from '@/types/campaign/BattleUnitManifest';
import type { IMapConfiguration } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameConfig, IGameSession } from '@/types/gameplay';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';
import type { IPilot } from '@/types/pilot';

import {
  buildPreparedBattleData,
  getAssignedUnitIds,
  type CampaignRosterBinding,
} from '@/components/gameplay/pages/preBattleSessionBuilder';
import {
  publishCombatOutcome,
  type ICombatOutcomeReadyEvent,
} from '@/engine/combatOutcomeBus';
import { GameEngine } from '@/engine/GameEngine';
import { createGridFromTerrainPreset } from '@/engine/GameEngine.helpers';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { deriveCombatOutcome } from '@/lib/combat/outcome/combatOutcome';
import { fetchAssignedDesign } from '@/services/campaignPersistence/fetchAssignedDesign';
import {
  linkEncounterSession,
  completeEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';
import { recordCampaignBattleUnitManifest } from '@/stores/campaign/campaignBattleUnitManifests';
import { installCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import {
  hasUnsettledCampaignPersistence,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { GameSide } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import {
  resolveLaunchCampaign,
  type IResolvedLaunchCampaign,
} from './preBattleLaunchLinkage';

export type BattleMode = 'auto' | 'interactive' | 'spectator';

interface UsePreBattleLaunchOptions {
  playerForce: IForce | undefined;
  opponentForce: IForce | undefined;
  mapConfig: IMapConfiguration | undefined;
  gameConfig?: Pick<
    IGameConfig,
    'mapRadius' | 'turnLimit' | 'victoryConditions' | 'optionalRules'
  >;
  linkage?: IPreBattleLaunchLinkage;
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

export interface IPreBattleLaunchLinkage extends IBattleLaunchLinkage {
  readonly missionId?: string | null;
}

function nonEmpty(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
}

function hasCampaignOutcomeLinkage(
  linkage: IPreBattleLaunchLinkage | undefined,
): linkage is IPreBattleLaunchLinkage {
  return Boolean(
    nonEmpty(linkage?.contractId) || nonEmpty(linkage?.scenarioId),
  );
}

export function buildGameSessionRoute(
  sessionId: string,
  linkage?: IPreBattleLaunchLinkage,
): string {
  const campaignId = nonEmpty(linkage?.campaignId);
  const missionId =
    nonEmpty(linkage?.missionId) ??
    nonEmpty(linkage?.contractId) ??
    nonEmpty(linkage?.scenarioId);
  if (!campaignId || !missionId) {
    return `/gameplay/games/${sessionId}`;
  }

  const params = new URLSearchParams({
    campaignId,
    missionId,
  });
  return `/gameplay/games/${sessionId}?${params.toString()}`;
}

/**
 * The roster of the campaign this launch is linked to, so roster-linked
 * slots fight as their assigned revision. A loaded roster for another
 * campaign is never borrowed: `null` makes those slots refuse.
 */
async function linkedCampaignRoster(
  resolved: IResolvedLaunchCampaign,
  force: IForce,
): Promise<readonly CampaignRosterBinding[] | null | undefined> {
  if (!force.assignments?.some((slot) => slot.unitId && slot.rosterUnitId))
    return undefined;
  if (resolved.conflict) return null;
  const campaignId = resolved.campaignId;
  if (!campaignId) return undefined;
  const roster = useCampaignRosterStore.getState();
  const live = getCampaignStore().getState().campaign;
  if (
    (roster.campaignId && roster.campaignId !== campaignId) ||
    (live && live.id !== campaignId)
  )
    return null;
  if (roster.campaignId === campaignId && live) return roster.units;
  // A direct encounter link can precede the campaign page's first load.
  // Use the normal campaign loader so the launch manifest has a live owner.
  if (hasUnsettledCampaignPersistence()) return null;
  installCampaignPersistenceWiring();
  if (!(await useCampaignPersistenceStore.getState().loadCampaign(campaignId)))
    return null;
  const loaded = useCampaignRosterStore.getState();
  return loaded.campaignId === campaignId &&
    getCampaignStore().getState().campaign?.id === campaignId
    ? loaded.units
    : null;
}

/**
 * T1: a campaign-linked session's launch manifest goes onto the campaign,
 * keyed by session (match) id, before any outcome for it can be published.
 * A failure is logged by the recorder; the outcome then fails loud on apply.
 */
function recordCampaignLaunchManifest(
  session: IGameSession,
  linkage: IPreBattleLaunchLinkage | undefined,
  unitManifest: BattleUnitManifest,
): void {
  if (!hasCampaignOutcomeLinkage(linkage)) return;
  recordCampaignBattleUnitManifest({
    campaignId: nonEmpty(linkage.campaignId),
    matchId: session.id,
    units: unitManifest,
    playerUnits: session.units
      .filter((unit) => unit.side === GameSide.Player)
      .map((unit) => ({
        unitId: unit.id,
        unitRef: unit.unitRef,
        pilotRef: unit.pilotRef,
      })),
    scenarioId: nonEmpty(linkage.scenarioId),
  });
}

export function publishAutoResolvedCampaignOutcome(
  session: IGameSession,
  linkage?: IPreBattleLaunchLinkage,
): boolean {
  if (!hasCampaignOutcomeLinkage(linkage)) {
    return false;
  }

  try {
    const outcome = deriveCombatOutcome(session, {
      contractId: nonEmpty(linkage.contractId) ?? undefined,
      scenarioId: nonEmpty(linkage.scenarioId) ?? undefined,
    });
    const event: ICombatOutcomeReadyEvent = {
      matchId: outcome.matchId,
      outcome,
    };
    return publishCombatOutcome(event);
  } catch (error) {
    logger.warn('Auto-resolve outcome publish failed', {
      sessionId: session.id,
      campaignId: linkage.campaignId ?? null,
      contractId: linkage.contractId ?? null,
      scenarioId: linkage.scenarioId ?? null,
      error,
    });
    return false;
  }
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
        const navigateToSession = async (sessionId: string): Promise<void> => {
          const navigated = await router.push(
            buildGameSessionRoute(sessionId, linkage),
          );
          if (navigated === false) throw new Error(getLaunchErrorMessage(mode));
        };
        const playerUnitIds = getAssignedUnitIds(playerForce);
        const opponentUnitIds = getAssignedUnitIds(opponentForce);

        if (playerUnitIds.length === 0 || opponentUnitIds.length === 0) {
          showToast({
            message: 'Both forces need at least one unit assigned',
            variant: 'error',
          });
          return;
        }

        const resolvedCampaign = resolveLaunchCampaign(
          linkage?.campaignId,
          playerForce,
        );
        const campaignId = resolvedCampaign.campaignId;
        const {
          playerAdapted,
          opponentAdapted,
          gameUnits,
          unitManifest,
          assignedCatalogUnits,
        } = await buildPreparedBattleData({
          playerForce,
          opponentForce,
          pilots,
          campaignRoster: await linkedCampaignRoster(
            resolvedCampaign,
            playerForce,
          ),
          readCampaignDesign: campaignId
            ? (unit) => fetchAssignedDesign(campaignId, unit)
            : undefined,
        });
        const sessionLinkage =
          campaignId &&
          !nonEmpty(linkage?.campaignId) &&
          assignedCatalogUnits?.length
            ? { ...linkage, campaignId }
            : linkage;

        if (playerAdapted.length === 0 || opponentAdapted.length === 0) {
          showToast({
            message: 'Failed to load unit data for one or both forces',
            variant: 'error',
          });
          return;
        }

        const mapRadius = gameConfig?.mapRadius ?? mapConfig?.radius ?? 7;
        const engine = new GameEngine({
          seed: seedOverride ?? Date.now(),
          mapRadius,
          turnLimit: gameConfig?.turnLimit,
          victoryConditions: gameConfig?.victoryConditions,
          optionalRules: gameConfig?.optionalRules,
          grid: createGridFromTerrainPreset(mapRadius, mapConfig?.terrain),
        });

        if (mode === 'auto') {
          const session = engine.runToCompletion(
            playerAdapted,
            opponentAdapted,
            gameUnits,
            sessionLinkage,
          );
          recordCampaignLaunchManifest(session, linkage, unitManifest);
          // A route fallback can reload the page and discard the result in memory.
          await persistInteractiveLaunchRecoveryLog(
            session,
            undefined,
            assignedCatalogUnits,
          );
          await linkEncounterSession(session, { restart: true });
          await completeEncounterSession(session);
          const outcomePublished = publishAutoResolvedCampaignOutcome(
            session,
            linkage,
          );

          setSession(session);
          logger.info('Auto-resolve complete', {
            sessionId: session.id,
            turns: session.currentState.turn,
            result: session.currentState.result,
            campaignId: linkage?.campaignId ?? null,
            contractId: linkage?.contractId ?? null,
            scenarioId: linkage?.scenarioId ?? null,
            outcomePublished,
          });
          showToast({
            message: 'Battle resolved! Reviewing results...',
            variant: 'success',
          });

          await navigateToSession(session.id);
          return;
        }

        const interactiveSession = engine.createInteractiveSession(
          playerAdapted,
          opponentAdapted,
          gameUnits,
          sessionLinkage,
        );
        const session = interactiveSession.getSession();
        recordCampaignLaunchManifest(session, linkage, unitManifest);

        // Spectator turns append to the same match log. A campaign needs
        // its opening events and assignment metadata before the first turn.
        if (mode === 'interactive' || campaignId) {
          await persistInteractiveLaunchRecoveryLog(
            session,
            undefined,
            assignedCatalogUnits,
          );
        }
        await linkEncounterSession(session, { restart: true });
        if (mode === 'interactive') {
          setInteractiveSession(interactiveSession);
          logger.info('Interactive session created', { sessionId: session.id });
          showToast({
            message: 'Launching interactive battle...',
            variant: 'success',
          });

          await navigateToSession(session.id);
          return;
        }

        setSpectatorMode(interactiveSession, {
          enabled: true,
          playing: true,
          speed: 1,
        });
        logger.info('Spectator session created', { sessionId: session.id });
        showToast({
          message: 'Launching spectator mode...',
          variant: 'success',
        });

        await navigateToSession(session.id);
      } catch (err) {
        logger.error(getLaunchErrorLogLabel(mode), err);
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
