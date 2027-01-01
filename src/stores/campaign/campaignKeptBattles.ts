/**
 * The way of a battle's result to the campaign it was fought for, whichever
 * campaign is open. Rules: campaignKeptBattles.RULES.md.
 */
import type { ICampaignLaunchRecord } from '@/types/campaign/BattleUnitManifest';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IGameCreatedPayload, IGameSession } from '@/types/gameplay';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import { getSessionTerminalEvent } from '@/engine/combatOutcomeJournal';
import {
  hydrateRecoverableSessionFromMatchLog,
  InteractiveSessionRecoveryCorruptError,
  InteractiveSessionRecoveryNotFoundError,
} from '@/engine/InteractiveSession.persistence';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { prunePendingBattleUnitManifests } from '@/lib/campaign/battleUnitManifest';
import { wasDecidedOtherwise } from '@/lib/campaign/contracts/contractBattles';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import { createEncounterApiLauncher } from '@/lib/campaign/encounter/encounterApiLauncher';
import { EncounterSessionRefused } from '@/services/encounter/EncounterLifecycle';
import {
  completeEncounterSession,
  linkEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';
import { writeIfRoom } from '@/stores/utils/clientSafeStorage';
import { EncounterStatus } from '@/types/encounter';
import { refusalText, sendRequest } from '@/utils/loadJson';
import { logger } from '@/utils/logger';

import { isOutcomeDecided } from './campaignBattleOutcomeState';
import { isResultOnServer, resultBeingSent } from './campaignResultKeeping';
import { battleNotStored, lacksStoredResult } from './campaignStorageFull';
import { UnreadableBattle } from './unreadableBattle';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

const filled = (id: string | null | undefined): string | undefined =>
  id?.trim() || undefined;

/** Whether the battle's result is for a campaign. */
export const hasCampaignOutcomeLinkage = (
  linkage: IBattleLaunchLinkage | undefined,
): linkage is IBattleLaunchLinkage =>
  Boolean(filled(linkage?.contractId) ?? filled(linkage?.scenarioId));

/** The battle is over and stored, and its campaign is not the open one. */
export class BattleResultKept extends Error {
  constructor() {
    super(
      'The battle is over. Its result is kept for the campaign it was fought in: open that campaign to review it.',
    );
  }
}

/** The unit list, for a battle whose result the open campaign has yet to count. */
function restoreManifest(
  outcome: Pick<ICombatOutcome, 'matchId' | 'contractId' | 'scenarioId'>,
  { campaignId, manifest }: ICampaignLaunchRecord,
): void {
  const state = getCampaignStore().getState();
  const { campaign, pendingBattleOutcomes } = state;
  const { matchId } = outcome;
  if (
    !manifest ||
    campaign?.id !== campaignId ||
    campaign.battleUnitManifests?.[matchId] ||
    isOutcomeDecided(state, campaign, matchId) ||
    wasDecidedOtherwise(
      campaign.missions.get(outcome.contractId ?? ''),
      outcome,
      pendingBattleOutcomes.filter((one) => one.matchId !== matchId),
    )
  )
    return;
  writeIfRoom(() =>
    state.updateCampaign({
      battleUnitManifests: {
        ...campaign.battleUnitManifests,
        [matchId]: manifest,
      },
    }),
  );
}

/** The unit list goes with the battle, unless its result waits to be counted. */
function dropManifest(matchId: string): void {
  const { campaign, pendingBattleOutcomes, updateCampaign } =
    getCampaignStore().getState();
  const { [matchId]: listed, ...battleUnitManifests } =
    campaign?.battleUnitManifests ?? {};
  if (!listed || pendingBattleOutcomes.some((one) => one.matchId === matchId))
    return;
  writeIfRoom(() => updateCampaign({ battleUnitManifests }));
}

/** Offers the result to the open campaign: true when it was taken. */
export function publishAutoResolvedCampaignOutcome(
  session: IGameSession,
  linkage?: IBattleLaunchLinkage,
  launch?: ICampaignLaunchRecord,
): boolean {
  if (!hasCampaignOutcomeLinkage(linkage)) return false;
  try {
    const outcome = deriveCombatOutcome(session, {
      contractId: filled(linkage.contractId),
      scenarioId: filled(linkage.scenarioId),
    });
    if (launch) restoreManifest(outcome, launch);
    return publishCombatOutcome({
      matchId: outcome.matchId,
      outcome,
      campaignId: filled(linkage.campaignId),
    });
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

async function acknowledge(session: IGameSession): Promise<void> {
  const last = getSessionTerminalEvent(session);
  if (!last) return;
  try {
    const { matchLogStorage } = await import('@/lib/p2p/matchLogStorage');
    await matchLogStorage.acknowledgeOutcomePublication(session.id, last.id);
  } catch (error) {
    // Offered again, it changes nothing: the campaign knows the battle.
    logger.warn('A counted battle still reads as waiting', error);
  }
}

/**
 * Gives a finished battle's result to its campaign. A result that did not fit
 * in the browser storage counts once the server has it; until then this throws.
 * So it does with another campaign open (`BattleResultKept`). The battle stays
 * kept then.
 */
async function giveResult(
  session: IGameSession,
  linkage: IBattleLaunchLinkage | undefined,
  launch: ICampaignLaunchRecord | undefined,
): Promise<boolean> {
  if (!publishAutoResolvedCampaignOutcome(session, linkage, launch)) {
    const sent = resultBeingSent(session.id);
    if (!sent) {
      if (
        launch &&
        getCampaignStore().getState().campaign?.id !== launch.campaignId
      )
        throw new BattleResultKept();
      return false;
    }
    const reason = await sent;
    if (reason !== null) throw new Error(battleNotStored(reason));
  }
  return true;
}

/** `giveResult` for a battle the server has completed: its receipt is closed. */
export async function deliverBattleResult(
  session: IGameSession,
  linkage: IBattleLaunchLinkage | undefined,
  launch: ICampaignLaunchRecord | undefined,
): Promise<boolean> {
  const given = await giveResult(session, linkage, launch);
  if (given && launch) await acknowledge(session);
  return given;
}

/** A request whose failure tells the player what went wrong. */
const askServer: typeof fetch = async (...request) => {
  const failed = 'A finished battle could not be checked';
  const response = await sendRequest(failed, ...request);
  if (response.ok || response.status === 404) return response;
  throw new Error(await refusalText(response, failed));
};

/**
 * Who has the encounter now: this battle, still to complete or not, or another.
 * One that was never confirmed as `linked` is that only when the server names
 * it. It is 'replaced' once the encounter is over with another battle; before
 * that its link may still be on the way.
 */
async function standingOf(
  { id }: Pick<IGameSession, 'id'>,
  encounterId: string | null | undefined,
  linked = true,
): Promise<'open' | 'done' | 'replaced' | 'unlinked'> {
  if (!encounterId) return 'done';
  const encounter =
    await createEncounterApiLauncher(askServer).getEncounter(encounterId);
  if (!encounter) return linked ? 'done' : 'unlinked';
  const { gameSessionId: holder, status } = encounter;
  const over = status === EncounterStatus.Completed;
  if (
    !linked &&
    holder === undefined &&
    (status === EncounterStatus.Draft || status === EncounterStatus.Ready)
  )
    return 'unlinked';
  if (
    !holder ||
    holder.trim() !== holder ||
    (status !== EncounterStatus.Launched && !over)
  ) {
    throw new Error('The encounter did not confirm which battle it holds.');
  }
  if (holder !== id) return linked || over ? 'replaced' : 'unlinked';
  return over ? 'done' : 'open';
}

/** From now on the battle counts, whatever becomes of its encounter. */
async function confirmLink(matchId: string): Promise<void> {
  try {
    const { matchLogStorage } = await import('@/lib/p2p/matchLogStorage');
    const stored = await matchLogStorage.getMatchMetadata(matchId);
    if (stored?.linkConfirmed === false)
      await matchLogStorage.upsertMatchMetadata({
        matchId,
        linkConfirmed: true,
      });
  } catch (error) {
    // The server is asked again before it counts.
    logger.warn('A linked battle still reads as not confirmed', error);
  }
}

/**
 * Has the server link a battle to its encounter. When the answer is lost, the
 * server is asked who has it. Only the first try takes the place of an earlier
 * battle: by the next one the player may have begun another.
 */
export async function linkBattle(
  session: IGameSession,
  again: boolean,
): Promise<void> {
  const { campaignId, encounterId } = session.config ?? {};
  try {
    await linkEncounterSession(session, { restart: !again });
  } catch (error) {
    const standing = encounterId
      ? await standingOf(session, encounterId, false).catch(() => null)
      : 'unlinked';
    if (standing !== 'open' && standing !== 'done') {
      if (!(error instanceof EncounterSessionRefused)) throw error;
      // Refused, and not linked by an earlier try either: it was not fought.
      if (standing && campaignId) await acknowledge(session);
      throw again
        ? new EncounterSessionRefused(
            'This encounter has another battle or other rules by now, so this battle does not count. Check the encounter, then launch again.',
          )
        : error;
    }
  }
  if (campaignId) await confirmLink(session.id);
}

/**
 * For a result its campaign has: the server hears that the battle is over, and
 * only then is the receipt closed. When it does not accept that now, the
 * receipt asks for it again.
 */
async function closeReceipt(
  session: IGameSession,
  standing: Awaited<ReturnType<typeof standingOf>>,
): Promise<void> {
  try {
    if (standing === 'open') await completeEncounterSession(session);
  } catch (error) {
    logger.warn('The server has yet to complete a counted battle', error);
    return;
  }
  await acknowledge(session);
}

const readOpening = async (matchId: string) => {
  const { matchLogStorage } = await import('@/lib/p2p/matchLogStorage');
  const ends = await matchLogStorage.getFirstAndLastEvent(matchId);
  return ends?.[0].payload as IGameCreatedPayload | undefined;
};

/**
 * The open campaign took the result of a battle that was played or watched.
 * One that `deliverKeptBattles` would not find again is closed at once.
 */
export async function closeTakenBattle(
  matchId: string,
  terminalEventId: string,
): Promise<void> {
  const config = (await readOpening(matchId))?.config;
  if (
    isCoopMissionMatchId(matchId) ||
    !config?.campaignId ||
    !hasCampaignOutcomeLinkage(config)
  ) {
    const { matchLogStorage } = await import('@/lib/p2p/matchLogStorage');
    await matchLogStorage.acknowledgeOutcomePublication(
      matchId,
      terminalEventId,
    );
    return;
  }
  try {
    const session = await hydrateRecoverableSessionFromMatchLog(matchId);
    const standing = await standingOf(session, config.encounterId);
    await closeReceipt(session, standing);
  } catch (error) {
    logger.warn('The server was not asked about a counted battle', error);
  }
}

/** The finished battle, or `UnreadableBattle` when no later try can read it. */
async function readBattle(
  matchId: string,
  launch: ICampaignLaunchRecord | undefined,
  opening: IGameCreatedPayload | undefined,
): Promise<IGameSession> {
  try {
    return await hydrateRecoverableSessionFromMatchLog(matchId);
  } catch (error) {
    throw error instanceof InteractiveSessionRecoveryCorruptError ||
      error instanceof InteractiveSessionRecoveryNotFoundError
      ? new UnreadableBattle(launch, opening, error)
      : error;
  }
}

/** Whether the open campaign has the result, and not in this page only. */
function hasResult(matchId: string): boolean {
  const state = getCampaignStore().getState();
  return (
    isOutcomeDecided(state, state.campaign, matchId) ||
    (state.pendingBattleOutcomes.some((one) => one.matchId === matchId) &&
      (isResultOnServer(matchId) || !lacksStoredResult(state)))
  );
}

/**
 * Gives the open campaign the unit lists of its battles to play or watch that
 * it was not open to record: those in progress, and those whose result waits,
 * on the campaign or still in this browser. The player can open such a battle
 * before its result was delivered, and it then publishes that itself. One in
 * progress from too long ago stays away, as the campaign would have dropped it.
 */
async function restorePlayedManifests(campaignId: string): Promise<void> {
  const { matchLogStorage } = await import('@/lib/p2p/matchLogStorage');
  const active = await matchLogStorage.getActiveMatches();
  const kept = await matchLogStorage.getPendingOutcomes();
  const waiting = getCampaignStore().getState().pendingBattleOutcomes;
  for (const matchId of new Set(
    [...active, ...kept, ...waiting].map((battle) => battle.matchId),
  )) {
    const launch = (await matchLogStorage.getMatchMetadata(matchId))
      ?.playedLaunch;
    if (!launch?.manifest || launch.campaignId !== campaignId) continue;
    const config = (await readOpening(matchId))?.config;
    const { campaign, pendingBattleOutcomes } = getCampaignStore().getState();
    if (campaign?.id !== campaignId) return;
    const { [matchId]: recent } = prunePendingBattleUnitManifests(
      { [matchId]: launch.manifest },
      {
        pendingMatchIds: new Set(
          [...kept, ...pendingBattleOutcomes].map((battle) => battle.matchId),
        ),
        asOf: campaign.currentDate,
      },
    );
    if (recent)
      restoreManifest(
        {
          matchId,
          contractId: config?.contractId ?? null,
          scenarioId: config?.scenarioId ?? null,
        },
        launch,
      );
  }
}

/**
 * Gives a campaign the unit lists it missed and the results of the battles kept
 * for it, or for one encounter of it. The result comes first: a server that
 * does not complete the encounter keeps the receipt open, not the damage off
 * the campaign. Returns the battles it has now, and why it lacks the others.
 */
async function finishKeptBattles(
  campaignId: string,
  encounterId?: string,
): Promise<{
  readonly delivered: readonly IGameSession[];
  readonly failures: readonly unknown[];
}> {
  // A browser without storage keeps none.
  if (typeof indexedDB === 'undefined') return { delivered: [], failures: [] };
  const { matchLogStorage } = await import('@/lib/p2p/matchLogStorage');
  const finish = async (matchId: string): Promise<IGameSession | null> => {
    if (isCoopMissionMatchId(matchId)) return null;
    const stored = await matchLogStorage.getMatchMetadata(matchId);
    const launch = stored?.campaignLaunch ?? stored?.playedLaunch;
    const opening = await readOpening(matchId);
    const config = opening?.config;
    // A log without its start still has the campaign on its launch record.
    if ((config ?? launch)?.campaignId !== campaignId) return null;
    if (
      config &&
      ((encounterId && config.encounterId !== encounterId) ||
        !hasCampaignOutcomeLinkage(config))
    )
      return null;
    const standing = await standingOf(
      { id: matchId },
      config?.encounterId,
      stored?.linkConfirmed !== false,
    );
    // Not fought, unless its link is still on the way: then it is found later.
    if (standing === 'unlinked') return null;
    const session = await readBattle(matchId, launch, opening);
    if (!config) return null;
    if (standing === 'replaced') {
      dropManifest(matchId);
      await acknowledge(session);
      return null;
    }
    await confirmLink(matchId);
    if (!(await giveResult(session, config, launch ?? { campaignId })))
      throw new Error(
        'The result of a finished battle could not be put on the campaign. Reload the page, then try again.',
      );
    await closeReceipt(session, standing);
    return session;
  };
  const delivered: IGameSession[] = [];
  const failures: unknown[] = [];
  try {
    await restorePlayedManifests(campaignId);
  } catch (error) {
    failures.push(error);
  }
  for (const { matchId } of await matchLogStorage.getPendingOutcomes()) {
    try {
      const session = await finish(matchId);
      if (session) delivered.push(session);
    } catch (error) {
      if (!hasResult(matchId)) failures.push(error);
      else logger.warn('A counted battle still has an open receipt', error);
    }
  }
  return { delivered, failures };
}

/**
 * Brings a campaign what is kept for it, and returns those battles. When one
 * cannot be brought now, it fails after it has tried the others.
 */
export async function deliverKeptBattles(
  ...kept: Parameters<typeof finishKeptBattles>
): Promise<readonly IGameSession[]> {
  const { delivered, failures } = await finishKeptBattles(...kept);
  if (failures.length > 0) throw failures[0];
  return delivered;
}

/**
 * The same before `sent` go into a new battle of the campaign. A battle that
 * can never be read holds back only the units and people who were in it.
 */
export async function deliverBeforeBattle(
  campaignId: string,
  sent: Parameters<UnreadableBattle['mayHaveHeld']>[0],
): Promise<void> {
  const { failures } = await finishKeptBattles(campaignId);
  for (const failure of failures)
    if (!(failure instanceof UnreadableBattle) || failure.mayHaveHeld(sent))
      throw failure;
}
