import type { IPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import type { BattleUnitManifest } from '@/types/campaign/BattleUnitManifest';
/**
 * Persist the exact opening before navigation. A campaign link must first
 * pass the server's rules check. Standalone play keeps its recovery-first order.
 */
import type { IGameSession } from '@/types/gameplay';

import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import {
  linkEncounterSession,
  completeEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';
import { recordCampaignBattleUnitManifest } from '@/stores/campaign/campaignBattleUnitManifests';
import { resultBeingSent } from '@/stores/campaign/campaignResultKeeping';
import { battleNotStored } from '@/stores/campaign/campaignStorageFull';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { GameSide } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import { type IPreBattleLaunchLinkage, nonEmpty } from './gameSessionRoute';

export type BattleMode = 'auto' | 'interactive' | 'spectator';

function hasCampaignOutcomeLinkage(
  linkage: IPreBattleLaunchLinkage | undefined,
): linkage is IPreBattleLaunchLinkage {
  return Boolean(
    nonEmpty(linkage?.contractId) || nonEmpty(linkage?.scenarioId),
  );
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
    return publishCombatOutcome({ matchId: outcome.matchId, outcome });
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
 * Publishes a settled battle's result. One that did not fit in the browser
 * storage counts once the server has it; until then this throws, and the kept
 * launch offers the same result again.
 */
async function storeAutoResolvedOutcome(
  session: IGameSession,
  linkage: IPreBattleLaunchLinkage | undefined,
): Promise<boolean> {
  if (publishAutoResolvedCampaignOutcome(session, linkage)) return true;
  const sent = resultBeingSent(session.id);
  if (!sent) return false;
  const reason = await sent;
  if (reason !== null) throw new Error(battleNotStored(reason));
  return true;
}

type LaunchStep = 'link' | 'prepare' | 'complete' | 'publish';

/**
 * The writes of a launch, in order. A campaign's server accepts the rules
 * before anything is stored; a battle of its own is stored first, so it can be
 * recovered.
 */
function launchSteps(
  mode: BattleMode,
  linkage: IPreBattleLaunchLinkage | undefined,
): LaunchStep[] {
  return [
    ...(linkage?.campaignId
      ? (['link', 'prepare'] as const)
      : (['prepare', 'link'] as const)),
    ...(mode === 'auto' ? (['complete', 'publish'] as const) : []),
  ];
}

/**
 * Keep the launch and advance only after each acknowledgement. This lets a
 * retry finish the original match, even if the next campaign's rules changed.
 * A failed step is the next one tried, a finished step never runs again, and
 * only opening the page repeats. A call during another joins it.
 *
 * Each call brings the visit it was asked in. The writes go on when that visit
 * ends: a linked battle without its log or result could not be recovered. The
 * battle is shown and opened for the newest call only while its visit lasts.
 * The answer is false when the battle was stored and not opened.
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
): (visit: AbortSignal) => Promise<boolean> {
  let outcomePublished = false;
  const run: Record<LaunchStep, () => Promise<void>> = {
    link: () => linkEncounterSession(session, { restart: true }),
    prepare: async () => {
      await persistInteractiveLaunchRecoveryLog(
        session,
        undefined,
        assignedCatalogUnits,
        mode === 'spectator' || undefined,
      );
      const record = () =>
        recordCampaignLaunchManifest(session, linkage, unitManifest);
      // A settled battle is saved whole in a moment, on the server if need be.
      if (mode === 'auto') writeIfRoom(record);
      else record();
    },
    complete: () => completeEncounterSession(session),
    publish: async () => {
      outcomePublished = await storeAutoResolvedOutcome(session, linkage);
    },
  };
  const remaining = launchSteps(mode, linkage);
  let left: AbortSignal;
  let shown = false;
  const advance = async () => {
    for (let step = remaining[0]; step; step = remaining[0]) {
      await run[step]();
      remaining.shift();
    }
    if (left.aborted) return false;
    if (!shown) activate(outcomePublished);
    shown = true;
    await navigate();
    return true;
  };
  let running: Promise<boolean> | null = null;
  return (visit) => {
    left = visit;
    return (running ??= advance().finally(() => {
      running = null;
    }));
  };
}
