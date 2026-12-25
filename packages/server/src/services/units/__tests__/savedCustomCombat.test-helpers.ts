/**
 * Shared steps for the saved custom unit combat journeys: a restartable
 * production library on disk, a library save, the server's pinned-revision
 * adaptation, a duel against a catalog Locust, and one player-commanded turn.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAdaptedUnit } from '@/engine/types';

import {
  adaptUnit,
  adaptUnitFromData,
} from '@/engine/adapters/CompendiumAdapter';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository } from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { readServerCustomCombatDefinitionVersion } from '@/services/units/serverCustomCombatDefinition';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { UnitContract } from '@/types/contracts';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
} from '@/types/gameplay';
import { formatUnitReference, type UnitFamily } from '@/types/unit/UnitIndex';
import { chooseFlight } from '@/utils/gameplay/aerospace/flightPilot';
import { deriveState } from '@/utils/gameplay/gameState';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

export const PLAYER = 'player-1-bulwark';
export const OPPONENT = 'opponent-1-locust';

/**
 * Give each test a fresh library file and return `restart`, which closes
 * every store and reopens the same file, as a server restart would.
 */
export function useRestartableLibrary(prefix: string): () => void {
  let directory = '';
  const restart = (): void => {
    resetSQLiteService();
    resetPilotRepository();
    resetUnitRepository();
    resetVersionRepository();
    getSQLiteService({ path: join(directory, 'library.db') }).initialize();
  };
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), prefix));
    restart();
  });
  afterEach(() => {
    resetSQLiteService();
    rmSync(directory, { recursive: true, force: true });
  });
  return restart;
}

export const catalog = (ref: string) => {
  const unit = getNodeCanonicalUnitService().getByIdSync(ref, {
    strict: true,
  });
  if (!unit) throw new Error(`Missing catalog unit ${ref}`);
  return unit;
};

export const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The aerospace editor's state for a catalog fighter. */
export function aerospaceEditorState(ref: string) {
  const definition = UnitContract.parse(catalog(ref));
  if (!isDefinitionForFamily('aerospace', definition))
    throw new Error('Wrong fixture family');
  return mapAerospaceDefinitionToState(definition);
}

/** Save to the production library as revision 1 and return its combat ref. */
export function saveToLibrary(
  data: { readonly chassis?: string; readonly variant?: string },
  family: Exclude<UnitFamily, 'protomechs' | 'capital' | 'gunemplacements'>,
): string {
  const created = getUnitRepository().create({
    chassis: data.chassis ?? '',
    variant: data.variant ?? '',
    data,
  });
  if (!created.success || !created.data) throw new Error('Library save failed');
  expect(created.data.version).toBe(1);
  return formatUnitReference(created.data.id, family);
}

/** The server's pinned-revision read, wired as the match bootstrap wires it. */
export async function adaptPinned(ref: string): Promise<IAdaptedUnit> {
  const adapted = await adaptUnit(ref, { side: GameSide.Player }, () =>
    readServerCustomCombatDefinitionVersion(ref, 1),
  );
  if (!adapted) throw new Error('Saved design did not adapt');
  return { ...adapted, id: PLAYER };
}

/** A seeded duel: the saved design for the player, a catalog Locust bot. */
export function openSession(
  player: IAdaptedUnit,
  ref: string,
  name: string,
  mapRadius = 4,
): InteractiveSession {
  const opponent = {
    ...adaptUnitFromData(catalog('locust-lct-1v'), {
      side: GameSide.Opponent,
    }),
    id: OPPONENT,
  };
  const units = [
    { id: PLAYER, side: GameSide.Player, unitRef: ref, name },
    {
      id: OPPONENT,
      side: GameSide.Opponent,
      unitRef: 'locust-lct-1v',
      name: 'Locust',
    },
  ].map((unit) => ({
    ...unit,
    pilotRef: `${unit.side}-pilot`,
    gunnery: 3,
    piloting: 5,
  }));
  return createLiveBattleEngine({
    seed: 29,
    mapRadius,
    turnLimit: 3,
  }).createInteractiveSession([player], [opponent], units);
}

export const ofType = (events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type);

/**
 * End the phase: the player's unit passes and the bot acts for the Locust,
 * which holds its ground so that the player always has a shot.
 */
function endPhase(session: InteractiveSession): void {
  for (
    let unitId = session.getActiveUnitId();
    unitId;
    unitId = session.getActiveUnitId()
  ) {
    const holds = session.getState().phase === GamePhase.Movement;
    if (unitId === PLAYER || holds) session.passActivation(unitId);
    else session.runAITurn(GameSide.Opponent, unitId);
  }
  // The player goes first, whoever wins the initiative roll.
  session.advancePhase(
    pendingInitiativeWinner(session.getSession()) ? GameSide.Player : undefined,
  );
}

function advanceTo(session: InteractiveSession, phase: GamePhase): void {
  for (let i = 0; i < 8 && session.getState().phase !== phase; i++)
    endPhase(session);
  expect(session.getState().phase).toBe(phase);
}

/**
 * Move the player's unit: one hex straight ahead, or a flight over the Locust,
 * after which an aircraft waits for the ground units to have moved.
 */
function movePlayer(session: InteractiveSession): void {
  const start = session.getState().units[PLAYER];
  if (start.combatState?.kind === 'aero') {
    for (
      let unitId = session.getActiveUnitId();
      unitId && unitId !== PLAYER;
      unitId = session.getActiveUnitId()
    )
      session.passActivation(unitId);
    const orders = chooseFlight(
      start,
      [session.getState().units[OPPONENT]],
      session.getGrid(),
    );
    if (!orders) throw new Error('No flight to order');
    session.fly(PLAYER, orders);
    return;
  }
  const to = hexNeighbor(start.position, start.facing);
  session.applyMovement(PLAYER, to, start.facing, MovementType.Walk, [
    start.position,
    to,
  ]);
}

/**
 * The player's turn: a move, then every weapon the engine offers against the
 * Locust. The bot plays the opponent.
 */
export function playPlayerTurn(session: InteractiveSession) {
  advanceTo(session, GamePhase.Movement);
  const start = session.getState().units[PLAYER];
  const beforeMove = session.getSession().events.length;
  movePlayer(session);
  const to = session.getState().units[PLAYER].position;
  const moved = session.getSession().events.slice(beforeMove);

  advanceTo(session, GamePhase.WeaponAttack);
  const offered = session
    .getAvailableActions(PLAYER)
    .validTargets.find((target) => target.unitId === OPPONENT);
  expect(offered?.weapons.length).toBeGreaterThan(0);
  const beforeAttack = session.getSession().events.length;
  session.applyAttack(PLAYER, OPPONENT, offered!.weapons);
  const attacked = session.getSession().events.slice(beforeAttack);

  const beforeEnd = session.getSession().events.length;
  for (
    let i = 0;
    i < 8 && session.getState().turn === 1 && !session.isGameOver();
    i++
  )
    endPhase(session);
  const resolved = session.getSession().events.slice(beforeEnd);
  return { start, to, moved, attacked, resolved, weapons: offered!.weapons };
}

/** The player's resolved attacks among `events`. */
export const playerAttacksResolved = (events: readonly IGameEvent[]) =>
  ofType(events, GameEventType.AttackResolved).filter(
    (event) =>
      (event.payload as { readonly attackerId?: string }).attackerId === PLAYER,
  );

/** Replay from the recorded events rebuilds the same live player unit. */
export function expectReplayRebuildsPlayer(session: InteractiveSession): void {
  const events = json(session.getSession().events);
  const replay = deriveState(events[0].gameId, events);
  const live = session.getState().units[PLAYER];
  for (const field of [
    'position',
    'facing',
    'armor',
    'structure',
    'combatState',
    'heat',
  ] as const)
    expect(replay.units[PLAYER][field]).toEqual(live[field]);
}
