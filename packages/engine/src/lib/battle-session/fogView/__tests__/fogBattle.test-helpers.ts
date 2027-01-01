/** A whole recorded battle between computer sides that start out of sight. */
import type { IAdaptedUnit } from '@/engine/types';
import type { IGameEvent, IGameUnit } from '@/types/gameplay';
import type {
  FogAudience,
  FogDetail,
  IFogView,
} from '@/types/gameplay/FogView';

import { GameEngine } from '@/engine/GameEngine';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { LocalRandomRecorder } from '@/engine/InteractiveSession.localRandom';
import { finishSpectatorBattle } from '@/engine/spectatorTurn';
import { SeededRandom } from '@/simulation/core';
import { GameEventType, GameSide, LockState } from '@/types/gameplay';
import {
  Facing,
  MovementType,
  type IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';

import { FogViewFold, type IFogViewFrame } from '../fold';
import { applyViewChanges } from '../viewPatch';

/** A ridge two levels high between the two starting rows hides them. */
function ridgeGrid(): IHexGrid {
  const grid = createMinimalGrid(12);
  const hexes = [...grid.hexes].map(
    ([key, hex]) =>
      [
        key,
        Math.abs(hex.coord.r) < 2 ? { ...hex, elevation: 2 } : hex,
      ] as const,
  );
  return { ...grid, hexes: new Map(hexes) };
}

export const GRID = ridgeGrid();

function fighter(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
): IAdaptedUnit {
  return {
    id,
    side,
    position,
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 4,
      center_torso: 9,
      left_torso: 7,
      right_torso: 7,
      left_arm: 6,
      right_arm: 6,
      left_leg: 7,
      right_leg: 7,
    },
    structure: {
      head: 3,
      center_torso: 11,
      left_torso: 8,
      right_torso: 8,
      left_arm: 6,
      right_arm: 6,
      left_leg: 8,
      right_leg: 8,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: ['a', 'b', 'c'].map((mount) => ({
      id: `${id}-laser-${mount}`,
      name: 'Medium Laser',
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      damage: 5,
      heat: 3,
      minRange: 0,
      ammoPerTon: -1,
      destroyed: false,
    })),
    walkMP: 2,
    runMP: 3,
    jumpMP: 0,
  };
}

function rosterUnit({ id, side }: IAdaptedUnit): IGameUnit {
  return {
    id,
    side,
    name: `Design of ${id}`,
    unitRef: `ref-${id}`,
    pilotRef: `Pilot of ${id}`,
    gunnery: 3,
    piloting: 4,
  };
}

/** Two against two, further apart than sensors reach. */
const lances = () => ({
  mine: [
    fighter('blue-1', GameSide.Player, { q: 0, r: 5 }),
    fighter('blue-2', GameSide.Player, { q: 3, r: 5 }),
  ],
  theirs: [
    fighter('red-1', GameSide.Opponent, { q: 0, r: -5 }),
    fighter('red-2', GameSide.Opponent, { q: -3, r: -5 }),
  ],
});

/** The same two lances in a battle with hidden information, not yet begun. */
export function hiddenBattle(
  fogDetail: FogDetail = 'exact',
  own = 2,
): InteractiveSession {
  const { mine: lance, theirs } = lances();
  const mine = lance.slice(0, own);
  return new GameEngine({
    seed: 7,
    grid: GRID,
    turnLimit: 12,
    sequencedTurns: true,
    hidden: { fogOfWar: true, fogDetail, deployRow: hiddenDeployRow(12) },
  }).createInteractiveSession(
    mine,
    theirs,
    [...mine, ...theirs].map(rosterUnit),
    {},
    { id: 'hidden' },
  );
}

const recorded = new Map<number, readonly IGameEvent[]>();

/** The recording every test here reads, or the battle of another seed. */
export function fogBattle(seed = 22): readonly IGameEvent[] {
  const held = recorded.get(seed);
  if (held) return held;
  const { mine, theirs } = lances();
  const { events } = new GameEngine({
    seed,
    grid: GRID,
    turnLimit: 12,
    sequencedTurns: true,
  }).runToCompletion(mine, theirs, [...mine, ...theirs].map(rosterUnit));
  recorded.set(seed, events);
  return events;
}

/** A recording as a match with hidden information would hold it. */
export function hostedFogBattle(
  gameId: string,
  battle = fogBattle(),
): readonly IGameEvent[] {
  return battle.map((event) => {
    const {
      aiDraws: _ai,
      diceDraws: _dice,
      localBatchSize: _batch,
      ...payload
    } = event.payload as unknown as Record<string, unknown>;
    if (event.type === GameEventType.GameCreated)
      payload.config = { ...(payload.config as object), fogOfWar: true };
    return {
      ...event,
      gameId,
      payload: payload as unknown as IGameEvent['payload'],
    };
  });
}

const recordedOf = new Map<number, readonly IGameEvent[]>();

/** Everyone against everyone, from as many corners of an open map. */
export function severalSidedBattle(sides: 3 | 4): readonly IGameEvent[] {
  const held = recordedOf.get(sides);
  if (held) return held;
  const at = { q: 0, r: 0 };
  const mine = ['blue-1', 'blue-2'].map((id) =>
    fighter(id, GameSide.Player, at),
  );
  const others = [
    ...['red-1', 'red-2'].map((id) => fighter(id, GameSide.Opponent, at)),
    ...['green-1', 'green-2'].map((id) => fighter(id, GameSide.Third, at)),
    ...(sides === 4
      ? ['gold-1', 'gold-2'].map((id) => fighter(id, GameSide.Fourth, at))
      : []),
  ];
  const random = new SeededRandom(7);
  const recorder = new LocalRandomRecorder(random, new SeededRandom(7));
  const { events } = finishSpectatorBattle(
    new InteractiveSession(
      12,
      16,
      random,
      createMinimalGrid(12),
      mine,
      others,
      [...mine, ...others].map(rosterUnit),
      {},
      recorder.d6Roller,
      [],
      ['elimination'],
      7,
      undefined,
      undefined,
      {
        sequencedTurns: true,
        suppressOutcomePublication: true,
        hidden: { deployRow: hiddenDeployRow(12, sides) },
      },
      recorder,
    ),
  );
  recordedOf.set(sides, events);
  return events;
}

export const AUDIENCES: readonly FogAudience[] = [
  GameSide.Player,
  GameSide.Opponent,
  'watcher',
];

export function newFold(audience: FogAudience, gameId = 'battle'): FogViewFold {
  return new FogViewFold({ gameId, audience });
}

/** One entry for each event; null where nothing is sent. */
export function framesFor(
  audience: FogAudience,
  events: readonly IGameEvent[],
): readonly (IFogViewFrame | null)[] {
  const fold = newFold(audience, events[0]?.gameId);
  return events.map((event) => fold.next(event));
}

interface IRecordedFold {
  readonly frames: readonly (IFogViewFrame | null)[];
  /** The whole view after each event. */
  readonly views: readonly (IFogView | null)[];
}

const folded = new Map<FogAudience, IRecordedFold>();

/**
 * The recorded battle as `audience` gets it, folded once. A fold knows only the
 * events so far, so the first entries are what a shorter record gives.
 */
export function recordedFold(audience: FogAudience): IRecordedFold {
  const known = folded.get(audience);
  if (known) return known;
  const events = fogBattle();
  const fold = newFold(audience, events[0]?.gameId);
  const views: (IFogView | null)[] = [];
  const frames = events.map((event) => {
    const frame = fold.next(event);
    views.push(fold.current());
    return frame;
  });
  folded.set(audience, { frames, views });
  return { frames, views };
}

/** What a device holds after these frames. */
export function deviceView(
  frames: readonly (IFogViewFrame | null)[],
): IFogView {
  return frames.reduce<unknown>(
    (view, frame) => (frame ? applyViewChanges(view, frame.changes) : view),
    {},
  ) as IFogView;
}
