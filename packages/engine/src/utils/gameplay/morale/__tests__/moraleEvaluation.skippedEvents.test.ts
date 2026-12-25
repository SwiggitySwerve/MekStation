/**
 * The morale pass skips event types that cannot change what the morale rules
 * read. These tests hold it to that: skipping gives the same shifts as a full
 * replay, and a skipped event leaves every one of those facts as it was.
 */

import type * as gameState from '@/utils/gameplay/gameState';

import { GameEngine } from '@/engine/GameEngine';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  GameEventType,
  GameSide,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { deriveAllMoraleShifts } from '../moraleEvaluation';
import {
  computeMoraleShifts,
  opposingSide,
  shiftMoraleLevel,
  vitalCritUnitId,
} from '../moraleShift';

const mockFolded = new Set<string>();
jest.mock('@/utils/gameplay/gameState', () => {
  const actual = jest.requireActual<typeof gameState>(
    '@/utils/gameplay/gameState',
  );
  return {
    ...actual,
    applyEvent: (...args: Parameters<typeof actual.applyEvent>) => {
      mockFolded.add(args[1].type);
      return actual.applyEvent(...args);
    },
  };
});
const { applyEvent, createInitialGameState } = jest.requireActual<
  typeof gameState
>('@/utils/gameplay/gameState');

const STRUCTURE = {
  head: 3,
  center_torso: 16,
  left_torso: 12,
  right_torso: 12,
  left_arm: 8,
  right_arm: 8,
  left_leg: 12,
  right_leg: 12,
};

/** A computer-played battle to the end: thin armor, so many units fall. */
function playBattle(seed: number): readonly IGameEvent[] {
  const ids = [0, 1, 2, 3, 4, 5];
  const units = ids.map((index) => ({
    id: `unit-${index}`,
    name: `unit-${index}`,
    side: index % 2 ? GameSide.Opponent : GameSide.Player,
    unitRef: 'test-unit',
    pilotRef: `pilot-${index}`,
    gunnery: 3,
    piloting: 5,
  }));
  const adapted = units.map(({ id, side }, index) => ({
    id,
    side,
    position: { q: index - 3, r: side === GameSide.Player ? -2 : 2 },
    facing: side === GameSide.Player ? Facing.South : Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: Object.fromEntries(Object.keys(STRUCTURE).map((key) => [key, 4])),
    structure: { ...STRUCTURE, center_torso: 16 + index },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: 'pending',
    weapons: [0, 1, 2].map((weapon) => ({
      id: `${id}-laser-${weapon}`,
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
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  })) as unknown as Parameters<GameEngine['createInteractiveSession']>[0];
  const battle = new GameEngine({
    seed,
    mapRadius: 6,
    turnLimit: 12,
    grid: createMinimalGrid(6),
    sequencedTurns: true,
  }).createInteractiveSession(
    adapted.filter(({ side }) => side === GameSide.Player),
    adapted.filter(({ side }) => side === GameSide.Opponent),
    units,
  );
  while (!battle.isGameOver()) {
    const session = battle.getSession();
    const unitId = battle.getActiveUnitId();
    const winner = pendingInitiativeWinner(session);
    const unit = unitId ? session.currentState.units[unitId] : undefined;
    if (unit) battle.runAITurn(unit.side, unit.id);
    else battle.advancePhase(winner ? opposingSide(winner) : undefined);
  }
  return battle.getSession().events;
}

/** The same battle as a log written before starting structure was recorded. */
function withoutStructure(
  events: readonly IGameEvent[],
): readonly IGameEvent[] {
  return events.map((event) => {
    if (event.type !== GameEventType.GameCreated) return event;
    const payload = event.payload as IGameCreatedPayload;
    return {
      ...event,
      payload: {
        ...payload,
        units: payload.units.map(
          ({ structureByLocation: _dropped, ...unit }) => unit,
        ),
      },
    } as IGameEvent;
  });
}

/**
 * An old log in which a correction decides which unit is the heaviest: the
 * hit after it records the corrected value as unit-0's starting structure.
 */
function correctedOldLog(battle: readonly IGameEvent[]): readonly IGameEvent[] {
  const [created] = withoutStructure(battle);
  const at = { location: 'center_torso', armor: 0, armorRemaining: 0 };
  const hit = (unitId: string, structureRemaining: number) => ({
    type: GameEventType.DamageApplied,
    payload: { ...at, unitId, damage: 1, structureRemaining },
  });
  return [
    created,
    hit('unit-0', 10),
    hit('unit-2', 5),
    hit('unit-2', 4),
    {
      type: GameEventType.GmCorrectionApplied,
      payload: { ...at, family: 'damage', unitId: 'unit-0', structure: 3 },
    },
    hit('unit-0', 2),
    {
      type: GameEventType.UnitDestroyed,
      payload: { unitId: 'unit-0', cause: 'damage' },
    },
  ].map(
    (event, sequence) => ({ ...created, ...event, sequence }) as IGameEvent,
  );
}

/** The shifts a replay of every event gives. */
function fullReplay(events: readonly IGameEvent[]) {
  let state = createInitialGameState('game');
  const morale = {
    [GameSide.Player]: 'STEADY',
    [GameSide.Opponent]: 'STEADY',
  } as Record<GameSide, Parameters<typeof shiftMoraleLevel>[0]>;
  const counted = new Set<string>();
  return events.flatMap((event) => {
    const shifts = computeMoraleShifts(state, event, counted).flatMap(
      ({ side, delta, cause }) => {
        const from = morale[side];
        const to = shiftMoraleLevel(from, delta);
        morale[side] = to;
        const { turn, sequence: triggerSequence } = event;
        return from === to
          ? []
          : [{ side, from, to, cause, turn, triggerSequence }];
      },
    );
    const crit = vitalCritUnitId(event);
    if (crit !== null) counted.add(crit);
    state = applyEvent(state, event);
    return shifts;
  });
}

/** Everything the morale rules read, and what later damage works it out from. */
const moraleFacts = (state: IGameState) =>
  Object.entries(state.units).map(([key, unit]) => [
    key,
    unit.id,
    unit.side,
    unit.startingInternalStructure,
    unit.structure,
    unit.destroyedLocations,
    unit.combatState?.kind,
  ]);

describe('events the morale pass skips', () => {
  const battle = playBattle(11);
  const logs = {
    'a battle': battle,
    'a battle without recorded structure': withoutStructure(battle),
  };

  it.each(Object.entries(logs))(
    '%s gives the shifts of a full replay after every event',
    (_name, events) => {
      const expected = fullReplay(events);
      expect(expected.length).toBeGreaterThan(4);
      for (let count = 1; count <= events.length; count++) {
        expect(deriveAllMoraleShifts(events.slice(0, count))).toEqual(
          expected.filter(({ triggerSequence }) => triggerSequence < count),
        );
      }
    },
  );

  it('do not include a correction, which can decide who is the heaviest', () => {
    const events = correctedOldLog(battle);
    const shifts = deriveAllMoraleShifts(events);
    expect(shifts).toEqual(fullReplay(events));
    expect(shifts.map(({ cause }) => cause)).toEqual([
      'own unit destroyed',
      'enemy unit destroyed',
    ]);
  });

  it('are the frequent ones, and none changes what the rules read', () => {
    mockFolded.clear();
    deriveAllMoraleShifts(battle);
    const last = battle.findLastIndex(
      ({ type }) => type === GameEventType.UnitDestroyed,
    );
    const skipped = new Set<string>();
    let state = createInitialGameState('game');
    for (const event of battle.slice(0, last)) {
      const next = applyEvent(state, event);
      if (!mockFolded.has(event.type)) {
        skipped.add(event.type);
        expect(moraleFacts(next)).toEqual(moraleFacts(state));
      }
      state = next;
    }
    expect([...skipped].sort()).toEqual([
      'attack_declared',
      'attack_locked',
      'attack_resolved',
      'heat_dissipated',
      'heat_generated',
      'movement_declared',
      'movement_locked',
      'phase_changed',
      'physical_attack_locked',
      'psr_resolved',
      'psr_triggered',
    ]);
  });

  it('do not include a type the pass does not know', () => {
    mockFolded.clear();
    const [created, ...rest] = battle;
    const unknown = { ...created, type: 'from_a_later_version', payload: {} };
    deriveAllMoraleShifts(
      [created, unknown, ...rest].map(
        (event, sequence) => ({ ...event, sequence }) as IGameEvent,
      ),
    );
    expect(mockFolded).toContain('from_a_later_version');
  });
});
