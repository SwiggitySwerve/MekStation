/**
 * "Settle Without Playing" for a co-op mission: the server fights a launched
 * battle for both sides and stores it like a played one.
 *
 * Nobody may open the battle meanwhile (`MatchHostRegistry.isSettling`). It is
 * fought in memory, one activation at a time with a pause after each, so that
 * everybody else's requests are answered in between. Then it is stored in small
 * pieces, and closed.
 *
 * The dice and the computer's choices of each activation follow from the match,
 * the campaign state it was launched from and the number of events before it.
 * A server that stops halfway through storing therefore leaves an ordinary
 * running battle, and settling it again ends it the same way.
 */
import { createHash } from 'node:crypto';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { hasPublicationOutbox } from '@/lib/multiplayer/server/IMatchStore';
import { SETTLING_REFUSAL } from '@/lib/multiplayer/server/intentRefusal';
import {
  RollCapture,
  SeededDiceRoller,
} from '@/lib/multiplayer/server/RollCapture';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import { assertBattleOpeningMatches } from '@/utils/gameplay/battleOpening';
import { isOwnedGameSession } from '@/utils/gameplay/gameSessionEvents';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { opposingSide } from '@/utils/gameplay/morale/moraleShift';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { entryAt, itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import type { MatchHostRegistry } from './MatchHostRegistry';
import type { IHandedOverBattle } from './ServerMatchHostBootstrap';

import { markMatchCompleted } from './matchCompletion';
import { digestCommandPostState } from './ServerMatchHostDecision';
import { stampRollsOnNewEvents } from './ServerMatchHostEvents';

/** Who gives the orders of a settled battle, in its stored commands. */
const SETTLER = 'server:settle';

/** A piece is stored once it holds this many events; an activation stays whole. */
const PIECE_EVENTS = 15;

const PLAYED_ON =
  'Orders have already been given in this battle, so it has to be played to its end.';

/** Some events of the battle, and the digest of its state after them. */
interface IPiece {
  readonly events: readonly IGameEvent[];
  readonly digest: string;
}

/** Lets waiting requests and sockets run. */
const breathe = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

/** Why this battle cannot be settled; the player reads it. */
export class SettlementRefusal extends Error {}

/**
 * What a battle still being fought has of a settlement: `open` before a player's
 * first order, `interrupted` when the server stopped while storing it, and
 * undefined once a player has given an order in it. The computer's own moves
 * (`server:coop-opponent`) do not count: they come as soon as it is opened.
 */
export async function settlementOfOpenBattle(
  store: IMatchStore,
  matchId: string,
): Promise<'open' | 'interrupted' | undefined> {
  const actors = (await store.getCommandActors?.(matchId)) ?? [];
  if (actors.some((actor) => !actor.startsWith('server:'))) return undefined;
  return actors.includes(SETTLER) ? 'interrupted' : 'open';
}

/** Fights one activation, or moves the battle to its next phase. */
function fightOn(
  battle: IHandedOverBattle,
  state: IGameSession,
  seed: string,
): { readonly state: IGameSession; readonly events: readonly IGameEvent[] } {
  const digest = createHash('sha256')
    .update(JSON.stringify([seed, state.events.length]))
    .digest('hex');
  const dice = new RollCapture(
    new SeededDiceRoller(new SeededRandom(parseInt(digest.slice(8, 16), 16))),
  );
  const fight = InteractiveSession.fromHydratedSession(state, {
    random: new SeededRandom(parseInt(digest.slice(0, 8), 16)),
    d6Roller: () => dice.d6(),
    playerUnits: battle.playerUnits,
    opponentUnits: battle.opponentUnits,
    suppressOutcomePublication: true,
  });
  const winner = pendingInitiativeWinner(state);
  const unitId = fight.getActiveUnitId();
  if (unitId)
    fight.runAITurn(entryAt(state.currentState.units, unitId).side, unitId);
  // The winner of the initiative lets the other side go first.
  else fight.advancePhase(winner ? opposingSide(winner) : undefined);
  const after = fight.getSession();
  const events = after.events.slice(state.events.length);
  if (events.length === 0) throw new Error('The settled battle stalled');
  return { state: after, events: stampRollsOnNewEvents(dice, events) };
}

/**
 * The same battle on the frozen opening that the full check detached from it.
 * A battle read back from the store carries a copy of its opening that nothing
 * vouches for, so each activation would detach and check all of it again. Each
 * still checks its battle, and finds this very opening. An opening from before
 * recorded rules is never detached, and stays as it is.
 */
function onCheckedOpening(session: IGameSession): IGameSession {
  const opening = assertBattleOpeningMatches(session);
  const [created, ...later] = session.events;
  if (!opening || !created || opening === created.payload) return session;
  const events = [{ ...created, payload: opening }, ...later];
  const currentState = { ...session.currentState };
  // An equal opening folds to an equal state. Only an owned fold stays owned.
  if (isOwnedGameSession(session)) stampFoldRevision(currentState, events);
  const { config, units } = opening;
  return { ...session, config, units, events, currentState };
}

/** Fights the battle to its end in memory. */
async function fightToTheEnd(
  battle: IHandedOverBattle,
  seed: string,
  onTurn: (turn: number) => void,
): Promise<readonly IPiece[]> {
  let state = onCheckedOpening(battle.session);
  const pieces: IPiece[] = [];
  let events: IGameEvent[] = [];
  while (state.currentState.status !== GameStatus.Completed) {
    onTurn(state.currentState.turn);
    const next = fightOn(battle, state, seed);
    state = next.state;
    events.push(...next.events);
    if (
      events.length >= PIECE_EVENTS ||
      state.currentState.status === GameStatus.Completed
    ) {
      pieces.push({ events, digest: digestCommandPostState(state) });
      events = [];
    }
    await breathe();
  }
  return pieces;
}

async function savePieces(
  store: IMatchStore,
  matchId: string,
  pieces: readonly IPiece[],
  servedBranchId: string | undefined,
): Promise<void> {
  if (!store.appendCommandBatch)
    throw new Error('This store keeps no hosted battles');
  for (const { events, digest } of pieces) {
    const expectedRevision = itemAt(events, 0).sequence;
    const result = await store.appendCommandBatch(matchId, {
      commandId: `settle:${matchId}:${expectedRevision}`,
      actorId: SETTLER,
      expectedRevision,
      events,
      expectedPostStateDigest: digest,
      journalAuthorityCommand: true,
      ...(servedBranchId ? { servedBranchId } : {}),
    });
    if (result.kind !== 'committed')
      throw new Error(`The settled battle was not stored: ${result.kind}`);
    // Nobody is connected, so nobody is waiting to be told.
    if (hasPublicationOutbox(store))
      await store.markPublicationsPublished(
        matchId,
        events.map(({ sequence }) => sequence),
      );
    await breathe();
  }
}

/**
 * Starts settling the battle and answers once it is under way; the battle is
 * then fought without anyone waiting for it, and `registry.settlements` says
 * how far it is. Asking again while it runs changes nothing. Throws a
 * `SettlementRefusal` when the battle cannot be settled.
 */
export async function settleCoopBattle(
  registry: MatchHostRegistry,
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<{ readonly finished: Promise<void> }> {
  const { matchId } = meta;
  const underWay = { finished: Promise.resolve() };
  const host = await registry.getOrCreate(matchId);
  if (registry.isSettling(matchId)) return underWay;
  if (!host) {
    if ((await store.getMatchMeta(matchId)).status === 'completed')
      return underWay;
    throw new SettlementRefusal('The battle could not be opened.');
  }
  if (!(await settlementOfOpenBattle(store, matchId)))
    throw new SettlementRefusal(PLAYED_ON);
  if (registry.isSettling(matchId)) return underWay;

  const running = {
    state: 'running',
    turnLimit: meta.config.turnLimit,
  } as const;
  registry.settlements.set(matchId, { ...running, step: 'fighting', turn: 1 });
  let battle: IHandedOverBattle;
  try {
    battle = await host.handOver(SETTLING_REFUSAL);
    // An order may have come in before the battle was taken away.
    if (!(await settlementOfOpenBattle(store, matchId)))
      throw new SettlementRefusal(PLAYED_ON);
  } catch (error) {
    registry.settlements.delete(matchId);
    throw error;
  }

  const seed = JSON.stringify([
    matchId,
    meta.coopMission?.requestFingerprint ?? null,
  ]);
  const finish = async (): Promise<void> => {
    let turn = 1;
    const pieces = await fightToTheEnd(battle, seed, (now) => {
      turn = now;
      registry.settlements.set(matchId, { ...running, step: 'fighting', turn });
    });
    registry.settlements.set(matchId, { ...running, step: 'saving', turn });
    await savePieces(store, matchId, pieces, battle.servedBranchId);
    await markMatchCompleted(store, matchId, await store.getEvents(matchId));
    registry.settlements.delete(matchId);
  };
  return {
    finished: finish().catch((error: unknown) => {
      logger.error(`[settleCoopBattle] match ${matchId} not settled`, error);
      registry.settlements.set(matchId, {
        state: 'failed',
        message: 'Something went wrong while the server settled this battle.',
      });
    }),
  };
}
