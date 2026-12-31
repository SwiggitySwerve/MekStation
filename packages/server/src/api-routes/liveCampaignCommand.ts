/**
 * A command sent over HTTP to a campaign a live co-op host may hold.
 *
 * The host is the single writer. The command commits under its lock, and the
 * host then folds and publishes the committed events, as for its own save
 * (`adoptSavedCheckpoint`). The request passes what the same command passes on
 * the socket (bindCampaignSyncConnection): a seat in this session, the game
 * master present, their review where the session asks for it, and the day gate.
 */

import type { CampaignCommandResult } from '@/lib/campaign/authority/campaignCommandPipeline';
import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type { ICampaignIntent } from '@/types/campaign/CampaignSync';

import { getCampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { activeCampaignSessionMembership } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { logger } from '@/utils/logger';

import { refusalWithoutHost } from './absentHostCommand';
import { liveDayRefusal } from './liveDayAdvance';

interface ILiveCommand {
  readonly campaignId: string;
  /** The verified caller. */
  readonly actor: string;
  readonly intent: ICampaignIntent;
}

type LiveCommandResult =
  | CampaignCommandResult
  /** The caller holds no active seat in the session that is live now. */
  | { readonly kind: 'not-seated' };

const NOT_SEATED: LiveCommandResult = { kind: 'not-seated' };

const blocked = (reason: string): LiveCommandResult => ({
  kind: 'blocked',
  reason,
});

const isSeated = (live: ICampaignHostRegistryEntry, actor: string): boolean =>
  activeCampaignSessionMembership(live.campaignId, live.matchId, actor) !==
  null;

/** Why `live` takes no command from `actor` at this moment, if it does not. */
function refusalNow(
  live: ICampaignHostRegistryEntry,
  actor: string,
): LiveCommandResult | undefined {
  if (getCampaignHostRegistry().liveEntryFor(live.campaignId) !== live)
    return blocked('live-session-changed');
  if (!isSeated(live, actor)) return NOT_SEATED;
  if (live.syncSession.isPaused()) return blocked('campaign-paused-gm-absent');
  if (
    actor !== live.hostPlayerId &&
    live.arbiter.arbitrationMode === 'host-review'
  )
    return blocked('gm-review-required');
  return undefined;
}

/**
 * Runs `execute` through the campaign's live host, or directly without one.
 * Either way it writes in the campaign's turn (`inTurn`; without a host, after
 * one that was let go of has finished its order), so a host that opens
 * meanwhile reads the log after it. `isRepeated` says whether the command id
 * is already taken. Such a command writes nothing, so it needs only its seat.
 */
export async function runThroughLiveHost(
  command: ILiveCommand,
  isRepeated: () => Promise<boolean>,
  execute: () => Promise<CampaignCommandResult>,
): Promise<LiveCommandResult> {
  const { campaignId, actor } = command;
  const registry = getCampaignHostRegistry();
  const found =
    registry.liveEntryFor(campaignId) ??
    (await registry.inTurnAfterHosts(campaignId, async () => {
      // A host can have opened before this turn. None opens during it.
      const opened = registry.liveEntryFor(campaignId);
      if (opened) return opened;
      return (
        (await refusalWithoutHost(campaignId, actor, isRepeated)) ?? execute()
      );
    }));
  return 'host' in found
    ? runOnHost(found, command, isRepeated, execute)
    : found;
}

/** The same on one host. Another that took its place refuses the command. */
async function runOnHost(
  live: ICampaignHostRegistryEntry,
  { campaignId, actor, intent }: ILiveCommand,
  isRepeated: () => Promise<boolean>,
  execute: () => Promise<CampaignCommandResult>,
): Promise<LiveCommandResult> {
  const admit = async (atOnce: boolean) => {
    if (await isRepeated())
      return isSeated(live, actor) ? undefined : NOT_SEATED;
    const refusal = refusalNow(live, actor);
    if (refusal || intent.kind !== 'AdvanceDay') return refusal;
    const { travelToSystemId } = intent.payload;
    const day = await liveDayRefusal(live, travelToSystemId, atOnce);
    return day ? blocked(day.reason) : refusalNow(live, actor);
  };
  // Before the lock: the wait for a player's acknowledgement must not hold up
  // the host's other commands.
  const refusal = await admit(false);
  // Another copy of this command can have been done during that wait.
  if (refusal && !(await isRepeated())) return refusal;

  let result: CampaignCommandResult | undefined;
  try {
    return await live.host.adoptSavedCheckpoint(() =>
      getCampaignHostRegistry().inTurn(campaignId, async () => {
        // The seat, the pause, the session and the revision the players have
        // to reach can have changed in the queue.
        const late = await admit(true);
        if (late) return late;
        result = await execute();
        // Only a throw keeps the host from publishing what did not verify.
        if (result.kind === 'divergent')
          throw new Error('campaign command did not replay to its own state');
        return result;
      }),
    );
  } catch (error) {
    if (result === undefined) throw error;
    // The command is settled in the log. A failed delivery is not its answer.
    logger.error(
      `[campaign-command] live delivery failed campaignId=${campaignId} result=${result.kind}`,
      error,
    );
    return result;
  }
}
