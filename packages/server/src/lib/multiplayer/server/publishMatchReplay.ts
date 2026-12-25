/**
 * Saves a finished hosted battle to the Replay Library from the match's stored
 * events, never a client's. Everything is shown after a battle, fog of war and
 * unrevealed parts included, so only a battle holding a committed `GameEnded`
 * is saved. A replay that could not be written is tried again at server start.
 */
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameState,
  GameSide,
} from '@/types/gameplay';

import { seatPlayerLabel } from '@/lib/multiplayer/playerLabel';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import { battleSidesOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { stampReplayBvTotal } from '@/lib/replay-library/eventMetadata';
import {
  publishPvPReplay,
  publishServerReplay,
} from '@/lib/replay-library/publishServerReplay';
import { buildEncounterMeta } from '@/services/encounter/encounterToGameSession';
import {
  readHostedEncounterRow,
  readLinkedEncounterId,
} from '@/services/encounter/hostedEncounterCompletion';
import { fieldedBattleValue } from '@/services/forces/ForceRepository.helpers.server';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';
import { deriveState } from '@/utils/gameplay/gameState';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import type { DurableMatchStore } from './DurableMatchStore';

/** The saved marks, which only the durable store keeps. */
function replayMarks(
  store: IMatchStore,
): DurableMatchStore['replayMarks'] | undefined {
  return (store as Partial<Pick<DurableMatchStore, 'replayMarks'>>).replayMarks;
}

/**
 * The total of the battle's designs, or undefined when any of them has none:
 * a part of the total would read as the whole. A co-op unit is read as its
 * campaign holds it, any other saved design only while it is still the one that
 * fought.
 */
function designBattleValue(
  meta: IMatchMeta,
  units: IGameCreatedPayload['units'],
): number | undefined {
  const campaignId = meta.coopMission?.campaignId;
  try {
    let total = 0;
    for (const { id, unitRef, customUnitDefinition } of units) {
      const value = fieldedBattleValue(campaignId ?? '', [
        {
          unitRef,
          launchedAs: customUnitDefinition ?? null,
          ...(campaignId ? { rosterUnitId: id } : {}),
        },
      ]);
      if (value <= 0) return undefined;
      total += value;
    }
    return units.length > 0 ? total : undefined;
  } catch (error) {
    logger.warn(
      `[match-replay] no Battle Value for match ${meta.matchId}`,
      error,
    );
    return undefined;
  }
}

/** A battle that has ended, with its library opening carrying the total BV. */
interface IEndedBattle {
  readonly events: readonly IGameEvent[];
  readonly state: IGameState;
  readonly units: IGameCreatedPayload['units'];
}

/**
 * The battle from its effective committed events; null while it has no ending.
 * A closed match without one is marked, so no later start reads it again.
 */
async function readEndedBattle(
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<IEndedBattle | null> {
  // Loaded on demand: `matchCompletion` imports this module the same way.
  const { readEffectiveCommittedEvents } = await import('./matchCompletion');
  const events = await readEffectiveCommittedEvents(store, meta.matchId);
  if (!events) return null;
  if (!hasCommittedGameEnded(events)) {
    replayMarks(store)?.markNothingToSave(meta.matchId);
    return null;
  }
  const { units } = itemAt(events, 0).payload as IGameCreatedPayload;
  const bvTotal = designBattleValue(meta, units);
  return {
    events: events.map((event) => stampReplayBvTotal(event, bvTotal)),
    state: deriveState(meta.matchId, events),
    units,
  };
}

/**
 * A co-op mission's entry is named after the encounter linked to the match, so
 * an unlinked match is not saved. The link is read first: without it the
 * battle is not read at all.
 */
async function saveCoopMission(
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<boolean> {
  const db = getSQLiteService().getDatabase();
  const encounterId = readLinkedEncounterId(db, meta.matchId);
  const encounter = encounterId
    ? readHostedEncounterRow(db, encounterId)
    : null;
  if (!encounter) {
    logger.warn(`[match-replay] match ${meta.matchId} has no linked encounter`);
    return false;
  }
  const battle = await readEndedBattle(store, meta);
  if (!battle) return false;
  return publishServerReplay(
    battle.events,
    battle.state,
    buildEncounterMeta(encounter, battle.units),
    itemAt(battle.events, battle.events.length - 1).timestamp,
  );
}

/**
 * Who sat on each side, from the match's seats. Every name or none: with a
 * side that has no seat the entry cannot say who fought whom.
 */
function sideNames(
  meta: IMatchMeta,
  winner: GameSide | 'draw' | undefined,
): {
  readonly playerName?: string;
  readonly opponentName: string;
  readonly winnerName?: string;
} {
  const seats = (meta.seats ?? []).filter(isPlayingSeat);
  const sides = battleSidesOfSeats(seats, meta.unitBootstrap);
  const named = (side: GameSide): string =>
    Array.from(
      new Set(
        seats
          .filter((seat) => sides.get(seat.side) === side)
          .map((seat) =>
            seat.kind === 'ai' ? 'Computer' : seatPlayerLabel(seat, seats),
          ),
      ),
    ).join(' and ');
  const names = new Map(
    Array.from(new Set(sides.values()), (side) => [side, named(side)] as const),
  );
  const [playerName, ...others] = names.values();
  if (!playerName || others.length === 0 || others.includes(''))
    return { opponentName: '' };
  const winnerName =
    others.length > 1 && winner && winner !== 'draw'
      ? names.get(winner)
      : undefined;
  return {
    playerName,
    opponentName: others.join(' vs '),
    ...(winnerName && { winnerName }),
  };
}

/** A match without a co-op mission is filed as a match between players. */
async function saveMatchBetweenPlayers(
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<boolean> {
  const battle = await readEndedBattle(store, meta);
  if (!battle) return false;
  return publishPvPReplay(
    battle.events,
    battle.state,
    sideNames(meta, battle.state.result?.winner),
  );
}

/**
 * Saves the match's replay unless it has been saved before, and marks it once
 * written. Never throws: the match is already closed, a failure is logged and
 * the next server start tries again.
 */
export async function publishMatchReplay(
  store: IMatchStore,
  meta: IMatchMeta,
): Promise<void> {
  const { matchId } = meta;
  try {
    const marks = replayMarks(store);
    if (marks?.isSaved(matchId)) return;
    const save = meta.coopMission ? saveCoopMission : saveMatchBetweenPlayers;
    if (await save(store, meta)) marks?.markSaved(matchId);
  } catch (error) {
    logger.error(`[match-replay] match ${matchId} was not saved`, error);
  }
}

/** Publishes a match that has closed; does nothing for one still open. */
export async function retryMatchReplay(
  store: IMatchStore,
  matchId: string,
): Promise<void> {
  try {
    const meta = await store.getMatchMeta(matchId);
    if (meta.status === 'completed') await publishMatchReplay(store, meta);
  } catch (error) {
    logger.error(`[match-replay] match ${matchId} was not saved`, error);
  }
}

/**
 * Server start: writes the replays of completed matches that have an ending
 * and no saved mark. Matches without an ending are marked from the database
 * alone, without reading their events into the server. Never throws.
 */
export async function retryUnsavedReplays(store: IMatchStore): Promise<void> {
  try {
    const marks = replayMarks(store);
    for (const { matchId, ended } of marks?.listUnchecked() ?? []) {
      if (ended) await retryMatchReplay(store, matchId);
      else marks?.markNothingToSave(matchId);
    }
  } catch (error) {
    logger.error('[match-replay] unsaved replays were not read', error);
  }
}
