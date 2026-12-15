import type { IPreparedBattleData } from '@/lib/gameplay/preBattleSessionBuilder';
import type { BattleUnitManifest } from '@/types/campaign/BattleUnitManifest';
/**
 * Persist the exact opening before navigation. A campaign link must first
 * pass the server's rules check. Standalone play keeps its recovery-first order.
 * @spec openspec/specs/encounter-system/spec.md
 */
import type { IGameSession } from '@/types/gameplay';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

import {
  publishCombatOutcome,
  type ICombatOutcomeReadyEvent,
} from '@/engine/combatOutcomeBus';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { deriveCombatOutcome } from '@/lib/combat/outcome/combatOutcome';
import {
  linkEncounterSession,
  completeEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';
import { recordCampaignBattleUnitManifest } from '@/stores/campaign/campaignBattleUnitManifests';
import { GameSide } from '@/types/gameplay';
import { logger } from '@/utils/logger';

export type BattleMode = 'auto' | 'interactive' | 'spectator';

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

/**
 * Keep the launch and advance only after each acknowledgement. This lets a
 * retry finish the original match, even if the next campaign's rules changed.
 */
export function createBattleLaunchCommit(
  session: IGameSession,
  mode: BattleMode,
  linkage: IPreBattleLaunchLinkage | undefined,
  {
    unitManifest,
    assignedCatalogUnits,
  }: Pick<IPreparedBattleData, 'unitManifest' | 'assignedCatalogUnits'>,
  activate: (outcomePublished: boolean) => void,
  navigate: () => Promise<void>,
): () => Promise<void> {
  let linked = false;
  let prepared = false;
  let activated = false;
  return async () => {
    if (!linked && linkage?.campaignId) {
      await linkEncounterSession(session, { restart: true });
      linked = true;
    }
    if (!prepared) {
      if (mode !== 'spectator' || linkage?.campaignId) {
        await persistInteractiveLaunchRecoveryLog(
          session,
          undefined,
          assignedCatalogUnits,
        );
      }
      recordCampaignLaunchManifest(session, linkage, unitManifest);
      prepared = true;
    }
    if (!linked) {
      await linkEncounterSession(session, { restart: true });
      linked = true;
    }
    if (!activated) {
      if (mode === 'auto') await completeEncounterSession(session);
      const published =
        mode === 'auto' && publishAutoResolvedCampaignOutcome(session, linkage);
      activate(published);
      activated = true;
    }
    await navigate();
  };
}
