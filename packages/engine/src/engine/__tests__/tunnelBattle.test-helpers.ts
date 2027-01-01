/** Played battles with a tunnel whose first entrance is where `mole` deploys. */
import type { ITunnel } from '@/types/battlefield/Tunnel';
import type { IGameEvent, IGameState, IHexCoordinate } from '@/types/gameplay';

import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { coordToKey, hexAdd } from '@/utils/gameplay/hexMath';
import { createMinimalGrid } from '@/utils/gameplay/sessionTerrain';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { InteractiveSession } from '../InteractiveSession';
import type { IGameEngineConfig } from '../types';

import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';

export const FOOT = 'infantry/clan-foot-point-anti-mech-flamer';
export const MECH = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

export interface ITunnelSetting extends Partial<IGameEngineConfig> {
  /** Units by id; `mole` is the first of the player's side. */
  readonly player?: Readonly<Record<string, string>>;
  readonly opponent?: Readonly<Record<string, string>>;
  /** The other entrances, seen from the one where `mole` stands. */
  readonly exits?: readonly IHexCoordinate[];
  /** More tunnels, seen from there too. */
  readonly more?: Readonly<Record<string, readonly IHexCoordinate[]>>;
  readonly rule?: boolean;
}

const EIGHT_NORTH = { q: 0, r: -8 };

export function tunnelBattle({
  player = { mole: FOOT, friend: MECH },
  opponent = { target: MECH },
  exits = [EIGHT_NORTH],
  more = {},
  rule = true,
  optionalRules = [],
  ...config
}: ITunnelSetting = {}) {
  const made = (side: GameSide, files: Readonly<Record<string, string>>) =>
    Object.entries(files).map(([id, file]) => adapted(file, side, id));
  const sides = [
    made(GameSide.Player, player),
    made(GameSide.Opponent, opponent),
  ] as const;
  const open = (ways: readonly ITunnel[]): InteractiveSession => {
    const plain = createMinimalGrid(20);
    const hexes = new Map(plain.hexes);
    for (const { q, r } of ways.flatMap(({ entrances }) => entrances)) {
      const key = coordToKey({ q, r });
      hexes.set(key, {
        ...hexes.get(key)!,
        terrain: terrainStringFromFeatures([bunkerAt(q, r)]),
      });
    }
    const engine = new GameEngine({
      seed: 7,
      turnLimit: 0,
      sequencedTurns: true,
      grid: { ...plain, hexes, tunnels: ways },
      optionalRules: [...optionalRules, ...(rule ? [MEKSTATION_TUNNELS] : [])],
      ...config,
    });
    return engine.createInteractiveSession(
      sides[0],
      sides[1],
      sides.flatMap((units, index) =>
        units.map(({ id }) =>
          pilot(id, index === 0 ? GameSide.Player : GameSide.Opponent),
        ),
      ),
    );
  };
  const home = open([]).getSession().currentState.units['mole']!.position;
  const from = (offset: IHexCoordinate) => hexAdd(home, offset);
  const tunnels: ITunnel[] = [
    {
      id: 'north',
      name: 'Tunnel North',
      size: 'hatch',
      entrances: [home, ...exits.map(from)],
    },
    ...Object.entries(more).map(([id, ends]) => ({
      id,
      name: id,
      size: 'hatch' as const,
      entrances: ends.map(from),
    })),
  ];
  const battle = open(tunnels);
  return { battle, tunnels, home, exits: exits.map(from), units: sides.flat() };
}

export const stateOf = (battle: InteractiveSession): IGameState =>
  battle.getSession().currentState;

/** One step of a battle in which everybody passes. */
export function step(battle: InteractiveSession): void {
  const session = battle.getSession();
  if (pendingInitiativeWinner(session))
    return battle.advancePhase(GameSide.Player);
  const active = session.currentState.sequencedTurns
    ? battle.getActiveUnitId()
    : null;
  if (active) battle.passActivation(active);
  else battle.advancePhase();
}

/** Plays on, everybody passing, until `done` or the end of the battle. */
export function playUntil(
  battle: InteractiveSession,
  done: (state: IGameState) => boolean,
): IGameState {
  for (let steps = 0; !done(stateOf(battle)); steps++) {
    if (battle.isGameOver()) return stateOf(battle);
    if (steps > 400) throw new Error('The battle never got there');
    step(battle);
  }
  return stateOf(battle);
}

/** Plays to the moment `unitId` may move, whoever moves before it. */
export const toMoveOf = (
  battle: InteractiveSession,
  unitId = 'mole',
  turn = 1,
): IGameState =>
  playUntil(
    battle,
    (state) =>
      state.turn >= turn &&
      state.phase === 'movement' &&
      (!state.sequencedTurns || battle.getActiveUnitId() === unitId),
  );

/** Plays to the start of `turn`, with every End phase before it done. */
export const toTurn = (battle: InteractiveSession, turn: number): IGameState =>
  playUntil(battle, (state) => state.turn >= turn);

/** Records something the battle itself did not do. */
export function happens(
  battle: InteractiveSession,
  type: GameEventType,
  payload: object,
): void {
  const { id, events, currentState } = battle.getSession();
  battle.appendEvent({
    ...createEventBase(
      id,
      events.length,
      type,
      currentState.turn,
      currentState.phase,
    ),
    payload,
  } as IGameEvent);
}

/** The bunker of an entrance comes down. */
export const collapse = (
  battle: InteractiveSession,
  { q, r }: IHexCoordinate,
): void =>
  happens(battle, GameEventType.TerrainChanged, {
    hex: { q, r },
    terrain: 'rubble:1',
    previousTerrain: terrainStringFromFeatures([bunkerAt(q, r)]),
    reason: 'damageable_cover_hit',
  });

export const destroy = (battle: InteractiveSession, unitId: string): void =>
  happens(battle, GameEventType.UnitDestroyed, { unitId, cause: 'damage' });

export const eventsOf = (
  battle: InteractiveSession,
  type: GameEventType,
): readonly IGameEvent[] =>
  battle.getSession().events.filter((event) => event.type === type);

/** The battle as its record alone tells it. */
export const rebuilt = (battle: InteractiveSession) => {
  const { id, events } = battle.getSession();
  return hydrateGameSessionFromEvents(
    id,
    JSON.parse(JSON.stringify(events)) as IGameEvent[],
  );
};

export const isOver = (battle: InteractiveSession): boolean =>
  stateOf(battle).status === GameStatus.Completed;
