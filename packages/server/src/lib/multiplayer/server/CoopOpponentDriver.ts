import { createHash } from 'node:crypto';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  hasHistoryBranchStore,
  isHistoryBranchStoreReady,
} from '@/lib/events/storeCapabilityPorts';
import { hidesInformation } from '@/lib/multiplayer/server/fogMatchAdmission';
import {
  hasMatchStreamRebuildReader,
  type IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';
import { intentRefusalMessage as errorMessage } from '@/lib/multiplayer/server/intentRefusal';
import { isLivePathBranchId } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import {
  fieldCommands,
  matchUnitOwners,
  unitCommander,
} from '@/lib/multiplayer/unitCommand';
import {
  COMPUTER_CONTROLLER,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';
import { isComputerPlayed } from '@/utils/gameplay/computerPlayed';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionCore';
import { battleUnits } from '@/utils/gameplay/gameState/reinforcementState';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { logger } from '@/utils/logger';

import type { IServerMatchHostIntentContext } from './ServerMatchHostIntent';

import { decideCommandBatch } from './ServerMatchHostDecision';
import { commitJournalAuthorityCommand } from './ServerMatchHostJournalAuthority';

/** What the server plays in one match. */
interface IServerPlayedForces {
  /** Players who must be connected before the server acts. */
  readonly participants: readonly string[];
  readonly plays: (side: GameSide, unitId: string) => boolean;
  /** Sides without a player, whose initiative choice falls to the server. */
  readonly sides: ReadonlySet<GameSide>;
}

/**
 * A co-op mission gives the server the whole opponent side and the employer's
 * units beside the players. A hosted lobby gives it the units of the computer
 * seats, and those of players for whom the computer stands in.
 */
function serverPlayedForces(
  meta: IMatchMeta,
  session: IGameSession,
): IServerPlayedForces | null {
  if (meta.coopMission) {
    return {
      participants:
        meta.coopMission.deployingPlayerIds ??
        meta.sideAssignments.map((assignment) => assignment.playerId),
      plays: (side, unitId) =>
        side === GameSide.Opponent || isComputerPlayed(session, unitId),
      sides: new Set([GameSide.Opponent]),
    };
  }
  const seats = (meta.seats ?? []).filter(isPlayingSeat);
  const owners = matchUnitOwners(meta, session.units);
  const field = battleUnits(session.currentState);
  const units = new Set(
    Array.from(owners.keys()).filter((unitId) => {
      const commander = unitCommander(owners, field, unitId);
      return commander === null || commander === COMPUTER_CONTROLLER;
    }),
  );
  if (units.size === 0) return null;
  const sides = new Set(session.units.map(({ side }) => side));
  for (const { side, commander } of fieldCommands(owners, field))
    if (commander !== COMPUTER_CONTROLLER) sides.delete(side as GameSide);
  return {
    participants: seats.flatMap((seat) =>
      seat.occupant ? [seat.occupant.playerId] : [],
    ),
    plays: (_side, unitId) => units.has(unitId),
    sides,
  };
}

interface IServerActivation {
  readonly side: GameSide;
  readonly unitId: string;
}

/** Act only on the unit selected by the shared activation rules. */
function serverActivation(
  session: IGameSession,
  forces: IServerPlayedForces,
): IServerActivation | null {
  const state = session.currentState;
  if (
    state.status !== GameStatus.Active ||
    ![
      GamePhase.Movement,
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    ].includes(state.phase)
  )
    return null;
  const activeUnitId = getActivePhaseUnitId(session);
  if (!activeUnitId) return null;
  const side =
    state.units[activeUnitId]?.side ??
    session.units.find((unit) => unit.id === activeUnitId)?.side;
  return side !== undefined && forces.plays(side, activeUnitId)
    ? { side, unitId: activeUnitId }
    : null;
}

/**
 * Release 4 alternates one activation at a time, so a decision that leaves
 * the server's order choice or activation open would stall the turn. It
 * is refused like any engine rejection instead of committing silently.
 * Legacy battles keep their recorded behavior.
 */
function assertOpponentDecisionComplete(
  after: IGameSession,
  unitId: string | null,
  pickingSide: GameSide | null,
): void {
  if (!after.currentState.sequencedTurns) return;
  const open = pickingSide
    ? pendingInitiativeWinner(after) === pickingSide
    : unitId !== null && getActivePhaseUnitId(after) === unitId;
  if (open) throw new Error('opponent-decision-incomplete');
}

export function acceptedHead(ctx: IServerMatchHostIntentContext) {
  const head =
    hasHistoryBranchStore(ctx.store) && isHistoryBranchStoreReady(ctx.store)
      ? ctx.store.readEffectiveHead({
          streamType: 'match',
          streamId: ctx.matchId,
        })
      : null;
  const branchId = head?.branchId ?? 'main';
  if (!isLivePathBranchId(branchId) && branchId !== ctx.servedBranchId) {
    throw new Error('opponent-command-stale');
  }
  if (
    hasMatchStreamRebuildReader(ctx.store) &&
    ctx.store.readMatchStreamRebuild(ctx.matchId)
  ) {
    throw new Error('opponent-command-stale');
  }
  return [
    branchId,
    ctx.session.getSession().events.length,
    head?.effectiveGeneration ?? 1,
  ] as const;
}

/** Called only while ServerMatchHost holds its existing intent chain. */
export async function driveCoopOpponent(input: {
  readonly context: () => IServerMatchHostIntentContext;
  readonly current: () => boolean;
  readonly connected: (playerId: string) => boolean;
  /** Whether every player who commands a unit is here; null if unknown. */
  readonly crewConnected: () => boolean | null;
  /** Whether no player has a unit left, so that nobody ends the phases. */
  readonly onlyComputersFight: () => boolean;
  /** Has the next step of such a battle played, behind what waits. */
  readonly playOn: () => void;
  readonly bindCampaign: (sessionId: string) => Promise<void>;
  readonly halt: () => void;
}): Promise<readonly IServerMessage[]> {
  const initial = input.context();
  if (initial.closed || initial.isPaused || initial.rollbackBlockReason)
    return [];
  let meta: IMatchMeta;
  try {
    meta = await initial.store.getMatchMeta(initial.matchId);
  } catch (cause) {
    // An unknown engagement is not a failed mission command.
    logger.warn('[CoopOpponentDriver] engagement lookup failed', cause);
    return [];
  }
  if (meta.coopCampaign || meta.status !== 'active') return [];
  const forces = serverPlayedForces(meta, initial.session.getSession());
  if (!forces) return [];

  const messages: IServerMessage[] = [];
  /** Whether nobody but the server moves this battle on from here. */
  const playsOn = (ctx: IServerMatchHostIntentContext) =>
    !(ctx.closed || ctx.isPaused || ctx.rollbackBlockReason) &&
    ctx.session.getSession().currentState.status === GameStatus.Active &&
    input.onlyComputersFight();
  let stuck = false;
  try {
    if (meta.coopMission) await input.bindCampaign(meta.coopMission.sessionId);
    const ready = () =>
      input.current() &&
      (input.crewConnected() ?? forces.participants.every(input.connected));
    // At most this phase's remaining units: a player ends the phase. Once only
    // computers fight, the server ends it too and plays the battle on one step
    // at a time, so that joins and orders get their turn: on a large map a
    // single move can take seconds.
    for (
      let left = initial.session.getSession().units.length;
      left > 0 && ready();
      left -= 1
    ) {
      const ctx = input.context();
      if (ctx.closed || ctx.isPaused || ctx.rollbackBlockReason) break;
      const alone = playsOn(ctx);
      // No player's order comes in between: let other matches and requests in.
      if (alone) await new Promise((resolve) => setTimeout(resolve, 0));
      const activation = serverActivation(ctx.session.getSession(), forces);
      const unitId = activation?.unitId ?? null;
      // Release 4 waits on the initiative winner's order choice before any
      // unit is active; an automated side's pending choice is the server's work,
      // and so is that of a side whose players are all out.
      const winner = pendingInitiativeWinner(ctx.session.getSession());
      const pickingSide =
        winner && (alone || forces.sides.has(winner)) ? winner : null;
      if (activation === null && !pickingSide && !alone) break;
      const head = acceptedHead(ctx);
      const identity = JSON.stringify([ctx.matchId, ...head, unitId]);
      const digest = createHash('sha256').update(identity).digest('hex');
      const intentId = `coop-ai:${digest}`;
      const result = await commitJournalAuthorityCommand(
        ctx,
        {
          playerId: 'server:coop-opponent',
          intentId,
        },
        (deps) => {
          // Recheck after the receipt await, immediately before synchronous
          // DECIDE and the store's synchronous append transaction.
          if (
            !ready() ||
            input.context().session !== ctx.session ||
            JSON.stringify(acceptedHead(ctx)) !== JSON.stringify(head)
          ) {
            throw new Error('opponent-command-stale');
          }
          // The digest is public (match id, head, unit), so it seeds only the
          // AI's choices. Dice come from the host's private source, whose
          // capture returns a refused command's rolls like a player's.
          // Without that source, refuse rather than roll from a seed.
          if (deps.d6Roller == null)
            throw new Error('opponent-dice-unavailable');
          return decideCommandBatch(
            ctx.session,
            (scratch) => {
              if (pickingSide) {
                // An automated initiative winner defers: the other side leads.
                scratch.advancePhase(
                  pickingSide === GameSide.Opponent
                    ? GameSide.Player
                    : GameSide.Opponent,
                );
              } else if (activation !== null) {
                scratch.runAITurn(activation.side, activation.unitId);
              } else {
                scratch.advancePhase();
              }
              assertOpponentDecisionComplete(
                scratch.getSession(),
                unitId,
                pickingSide,
              );
            },
            { ...deps, randomSeed: parseInt(digest.slice(0, 8), 16) },
          );
        },
      );
      messages.push(...result.messages);
      if (result.recovery) input.halt();
      stuck =
        result.recovery != null ||
        result.messages.some((message) => message.kind === 'Error') ||
        input.context().session === ctx.session;
      if (stuck || alone) break;
    }
  } catch (cause) {
    // Infrastructure details and hidden AI inputs never become wire reasons.
    const stale =
      cause instanceof Error && cause.message === 'opponent-command-stale';
    // A drop or a pause in mid-command only interrupts; anything else stays.
    stuck = !stale || input.current();
    if (!stale) {
      if (!hidesInformation(initial.session.getSession().config))
        logger.error('[CoopOpponentDriver] command failed', cause);
      input.halt();
    }
    const error = errorMessage(
      initial,
      stale ? 'STALE_BRANCH' : 'STORE_FAILURE',
      stale ? 'opponent-command-stale' : 'opponent-command-unavailable',
    );
    initial.sendRefusal(error);
    messages.push(error);
  }
  if (!stuck && playsOn(input.context())) input.playOn();
  return messages;
}
