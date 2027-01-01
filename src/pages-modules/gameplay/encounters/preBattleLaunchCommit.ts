import type { IPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import type {
  BattleUnitManifest,
  ICampaignLaunchRecord,
} from '@/types/campaign/BattleUnitManifest';
/**
 * Persist the exact opening before navigation. A campaign link must first
 * pass the server's rules check. Standalone play keeps its recovery-first order.
 */
import type { IGameSession } from '@/types/gameplay';

import { toast } from '@/components/shared/Toast';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { completeEncounterSession } from '@/services/encounter/encounterLifecycleClient';
import { recordCampaignBattleUnitManifest } from '@/stores/campaign/campaignBattleUnitManifests';
import {
  BattleResultKept,
  deliverBattleResult,
  hasCampaignOutcomeLinkage,
  linkBattle,
} from '@/stores/campaign/campaignKeptBattles';
import { launchManifestNow } from '@/stores/campaign/campaignLaunchManifest';
import { tellCampaignLeft } from '@/stores/campaign/campaignVisit';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { GameSide } from '@/types/gameplay';

import { type IPreBattleLaunchLinkage, nonEmpty } from './gameSessionRoute';

export { publishAutoResolvedCampaignOutcome } from '@/stores/campaign/campaignKeptBattles';

export type BattleMode = 'auto' | 'interactive' | 'spectator';

/** What the campaign records of a launch; null for a battle of its own. */
function launchedUnits(
  session: IGameSession,
  linkage: IPreBattleLaunchLinkage | undefined,
  unitManifest: BattleUnitManifest,
) {
  if (!hasCampaignOutcomeLinkage(linkage)) return null;
  return {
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
  };
}

/**
 * The record a battle keeps of its campaign, made while that campaign is open.
 * With another one open a settled battle throws: nothing was sent or stored
 * yet. A battle to play or watch then has none, as it has no unit list.
 */
function campaignLaunchOf(
  units: ReturnType<typeof launchedUnits>,
  mode: BattleMode,
): ICampaignLaunchRecord | undefined {
  if (!units?.campaignId) return undefined;
  const { campaign } = getCampaignStore().getState();
  if (mode !== 'auto') {
    const manifest = launchManifestNow(campaign, units);
    return manifest ? { campaignId: units.campaignId, manifest } : undefined;
  }
  if (campaign && campaign.id !== units.campaignId)
    throw new Error(tellCampaignLeft());
  const manifest = launchManifestNow(campaign, units);
  return { campaignId: units.campaignId, ...(manifest && { manifest }) };
}

type LaunchStep = 'link' | 'prepare' | 'record' | 'complete' | 'publish';

/**
 * The writes of a launch, in order. A battle fought in one go is stored first:
 * its result must outlast a lost answer. So is a battle of its own, to be
 * recovered. One still to be played for a campaign has its rules accepted
 * before anything is stored.
 */
function launchSteps(
  mode: BattleMode,
  linkage: IPreBattleLaunchLinkage | undefined,
): LaunchStep[] {
  return [
    ...(linkage?.campaignId && mode !== 'auto'
      ? (['link', 'prepare'] as const)
      : (['prepare', 'link'] as const)),
    'record',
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
 *
 * A battle belongs to its campaign, whichever is open at the end:
 * `campaignKeptBattles.RULES.md`.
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
  const units = launchedUnits(session, linkage, unitManifest);
  const launch = campaignLaunchOf(units, mode);
  let asked = false;
  const run: Record<LaunchStep, () => Promise<void>> = {
    link: () => {
      const again = asked;
      asked = true;
      return linkBattle(session, again);
    },
    prepare: () =>
      persistInteractiveLaunchRecoveryLog(
        session,
        undefined,
        assignedCatalogUnits,
        mode === 'spectator' || undefined,
        ...(launch ? [launch] : []),
      ),
    record: async () => {
      // T1: on the campaign, by match id, before any outcome is published. A
      // failure is logged by the recorder; the launch record brings it again.
      const record = () => {
        if (units) recordCampaignBattleUnitManifest(units);
      };
      // A settled battle is saved whole in a moment, on the server if need be.
      if (mode === 'auto') writeIfRoom(record);
      else record();
    },
    complete: () => completeEncounterSession(session),
    publish: async () => {
      try {
        outcomePublished = await deliverBattleResult(session, linkage, launch);
      } catch (error) {
        if (!(error instanceof BattleResultKept)) throw error;
        // Stored, and counted once its campaign opens: nothing to retry.
        toast({ message: error.message, variant: 'info', duration: 7000 });
      }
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
