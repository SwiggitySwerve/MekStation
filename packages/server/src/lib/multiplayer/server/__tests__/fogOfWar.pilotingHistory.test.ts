/**
 * Fog-of-war delivery of a unit's piloting history: `PSRTriggered`,
 * `PSRResolved` and `UnitFell` built by the real event factories and
 * filtered by the real fog filter with the real `canPlayerSeeUnit` rule.
 *
 * - Fog on: the unit's owner and any player whose units see it receive the
 *   event unchanged; a player who cannot see it, a player with no units and
 *   a spectator receive nothing.
 * - Fog off: every audience receives the identical event.
 * - A delivered check keeps its reason, target number and dice, so the
 *   recipient's battle history still reads them after the wire round trip.
 *
 * @spec openspec/specs/fog-of-war/spec.md (Event Visibility Classes)
 * @spec openspec/specs/fog-of-war/spec.md (Fog Mode Opt-In Per Match)
 */

import { formatEvent } from '@/components/gameplay/EventLogDisplay.formatters';
import {
  classifyEventVisibility,
  filterEventForPlayer,
  filterEventForSpectator,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';

const OWNER = 'pid_owner';
const RIVAL = 'pid_rival';
/** Owns no side: knows only what its (absent) units could see. */
const BYSTANDER = 'pid_bystander';

/** Default sensor range is 10 hexes; open map, so LOS holds inside it. */
const NEAR = { q: 3, r: 0 };
const FAR = { q: 20, r: 0 };

function makeUnit(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Walk,
    hexesMovedThisTurn: 2,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
}

/** `faller` belongs to OWNER at the origin; RIVAL's `watcher` sits at `rivalAt`. */
function makeState(rivalAt: { q: number; r: number }): IGameState {
  return {
    gameId: 'game-piloting',
    status: GameStatus.Active,
    turn: 2,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      faller: makeUnit('faller', GameSide.Player, { q: 0, r: 0 }),
      watcher: makeUnit('watcher', GameSide.Opponent, rivalAt),
    },
    turnEvents: [],
    sideOwners: {
      [GameSide.Player]: OWNER,
      [GameSide.Opponent]: RIVAL,
    },
  } as IGameState;
}

const context = {
  gameId: 'game-piloting',
  turn: 2,
  phase: GamePhase.Movement,
  unitId: 'faller',
} as const;

const PILOTING_EVENTS: readonly IGameEvent[] = [
  createPSRTriggeredEvent({
    ...context,
    sequence: 11,
    reason: 'Kicked',
    additionalModifier: 0,
    triggerSource: 'physical_attack',
    fixedTargetNumber: 6,
  }),
  createPSRResolvedEvent({
    ...context,
    sequence: 12,
    reason: 'Kicked',
    targetNumber: 6,
    roll: 4,
    modifiers: 1,
    passed: false,
  }),
  createUnitFellEvent({
    ...context,
    sequence: 13,
    newFacing: Facing.South,
    fallDamage: 8,
    pilotDamage: 1,
  }),
];

const DELIVERED_HISTORY = [
  'Piloting check · Kicked · TN 6+',
  'Piloting check · Kicked · failed (rolled 4, needed 6+)',
  'Fell · 8 damage · 1 pilot wound',
];

function deliver(
  playerId: string,
  state: IGameState,
): readonly (IGameEvent | null)[] {
  return PILOTING_EVENTS.map((event) =>
    filterEventForPlayer(event, playerId, state, { fogOfWar: true }),
  );
}

describe('fog of war: piloting history delivery', () => {
  it('classifies every piloting history event as observer-visible', () => {
    expect(PILOTING_EVENTS.map(classifyEventVisibility)).toEqual([
      'observer-visible',
      'observer-visible',
      'observer-visible',
    ]);
  });

  it('delivers the full history unchanged to the owner even with no rival in sight', () => {
    const state = makeState(FAR);
    const delivered = PILOTING_EVENTS.map((event) =>
      filterEventForPlayer(event, OWNER, state, { fogOfWar: true }),
    );

    delivered.forEach((event, index) =>
      expect(event).toBe(PILOTING_EVENTS[index]),
    );
  });

  it('delivers the history to a rival only while one of its units sees the unit', () => {
    expect(deliver(RIVAL, makeState(NEAR))).toEqual(PILOTING_EVENTS);
    expect(deliver(RIVAL, makeState(FAR))).toEqual([null, null, null]);
  });

  it('withholds the history from a sideless player and a spectator under fog', () => {
    const state = makeState(NEAR);

    expect(deliver(BYSTANDER, state)).toEqual([null, null, null]);
    expect(
      PILOTING_EVENTS.map((event) =>
        filterEventForSpectator(event, state, { fogOfWar: true }),
      ),
    ).toEqual([null, null, null]);
  });

  it('delivers the identical history to every audience when fog is off', () => {
    const state = makeState(FAR);

    for (const playerId of [OWNER, RIVAL, BYSTANDER]) {
      PILOTING_EVENTS.forEach((event) =>
        expect(filterEventForPlayer(event, playerId, state)).toBe(event),
      );
    }
    PILOTING_EVENTS.forEach((event) =>
      expect(filterEventForSpectator(event, state)).toBe(event),
    );
  });

  it('keeps reasons, target numbers and dice readable after the wire for authorized recipients', () => {
    const recipients: readonly [string, IGameState][] = [
      [OWNER, makeState(FAR)],
      [RIVAL, makeState(NEAR)],
    ];

    for (const [playerId, state] of recipients) {
      const wire = deliver(playerId, state).map(
        (event) => JSON.parse(JSON.stringify(event)) as IGameEvent,
      );

      expect(wire.map((event) => formatEvent(event).text)).toEqual(
        DELIVERED_HISTORY,
      );
      expect(wire[1].payload).toMatchObject({
        unitId: 'faller',
        reason: 'Kicked',
        targetNumber: 6,
        roll: 4,
        modifiers: 1,
        passed: false,
      });
      expect(wire[2].payload).toMatchObject({
        unitId: 'faller',
        fallDamage: 8,
        pilotDamage: 1,
        newFacing: Facing.South,
      });
    }
  });
});
