/**
 * The rolls a QuadVee makes on the way, on its legs, on its tracks and in the
 * turn it converts (MegaMek 48fcb2f64 QuadVee.java:401-405, 488-528;
 * MovePathHandler.java:1811-1818, 3636-3690).
 */
import { describe, expect, it } from '@jest/globals';

import type { IHex } from '@/types/gameplay/HexGridInterfaces';

import { applyInteractiveSessionMovement } from '@/engine/InteractiveSession.actions.movement';
import {
  AXIAL_DIRECTION_DELTAS,
  GameEventType,
  GameSide,
  MovementType,
  type Facing,
  type IGameSession,
  type IGameUnit,
  type IMovementInterruptedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { createRuntimeMovementStateChangedEvent } from '@/utils/gameplay/gameEvents/movement';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  calculatePSRModifiers,
  createDamagePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';

type Mode = 'mek' | 'tracked';

const RUBBLE = JSON.stringify([{ type: TerrainType.Rubble, level: 1 }]);

const unit = (
  id: string,
  side: GameSide,
  extra: Partial<IGameUnit> = {},
): IGameUnit =>
  ({
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: id,
    gunnery: 4,
    piloting: 5,
    unitType: 'BattleMech',
    tonnage: 75,
    ...extra,
  }) as IGameUnit;

/** A battle in its movement phase; `m1` changes from `from` to `to` first. */
function battle(from: Mode, to: Mode = from): IGameSession {
  const session = advancePhase(
    startGame(
      createGameSession(
        {
          mapRadius: 10,
          turnLimit: 0,
          victoryConditions: ['elimination'],
          optionalRules: [],
        },
        [
          unit('m1', GameSide.Player, { isQuad: true, conversionMode: from }),
          unit('opp', GameSide.Opponent),
        ],
      ),
      GameSide.Player,
    ),
  );
  if (from === to) return session;
  return appendEvent(
    session,
    createRuntimeMovementStateChangedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      'm1',
      {
        source: 'conversion_action',
        conversionMode: to,
        conversionStepCount: 1,
        conversionMpCost: 2,
        unitHeight: null,
      },
    ),
  );
}

/**
 * `m1` runs three hexes straight on, through rubble in the second, or on
 * pavement with a turn and one hex more.
 */
function run(session: IGameSession, over: 'rubble' | 'pavement', roll = 1) {
  const { position, facing } = session.currentState.units.m1!;
  const turned = ((facing + 1) % 6) as Facing;
  const ahead = AXIAL_DIRECTION_DELTAS[facing];
  const aside = AXIAL_DIRECTION_DELTAS[turned];
  const straight = [0, 1, 2, 3, 4, 5].map((i) => ({
    q: position.q + ahead.q * i,
    r: position.r + ahead.r * i,
  }));
  const path = straight.slice(0, 4);
  if (over === 'pavement')
    path.push({ q: path[3]!.q + aside.q, r: path[3]!.r + aside.r });
  const hexes = new Map<string, IHex>();
  for (let q = -14; q <= 14; q++)
    for (let r = -14; r <= 14; r++)
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        elevation: 0,
        terrain:
          over === 'pavement'
            ? TerrainType.Pavement
            : q === straight[2]!.q && r === straight[2]!.r
              ? RUBBLE
              : TerrainType.Clear,
      });
  // Each die is the first of a pair thrown.
  const queue = [roll, roll, roll, roll];
  const moved = applyInteractiveSessionMovement({
    session,
    grid: { config: { radius: 14 }, hexes },
    movementByUnit: new Map([
      [
        'm1',
        {
          walkMP: 6,
          runMP: 9,
          jumpMP: 0,
          movementHeatProfile: 'mek' as const,
          unitHeightProfile: { kind: 'quadvee' as const, standingHeight: 1 },
        },
      ],
    ]),
    unitId: 'm1',
    to: path.at(-1)!,
    facing: over === 'pavement' ? turned : facing,
    movementType: MovementType.Run,
    path,
    diceRoller: diceRollerFromD6(() => queue.shift() ?? 4),
  });
  return { moved, straight, path };
}

const m1 = (session: IGameSession) => session.currentState.units.m1!;
const types = (session: IGameSession) => session.events.map(({ type }) => type);
const stops = (session: IGameSession) =>
  session.events
    .filter(({ type }) => type === GameEventType.MovementInterrupted)
    .map(({ payload }) => payload as IMovementInterruptedPayload);

describe('a QuadVee that converts this turn', () => {
  it('falls in rubble like a mek and stays on its legs', () => {
    const before = battle('mek', 'tracked');
    const { moved, straight } = run(before, 'rubble');

    expect(types(moved)).toContain(GameEventType.UnitFell);
    // The fall cancels the change (MovePathHandler.java:1814-1818).
    expect(m1(moved)).toMatchObject({
      prone: true,
      position: straight[2],
      conversionMode: 'mek',
      pendingPSRs: [],
    });
    expect(m1(moved).convertedThisTurn).toBeUndefined();
    expect(deriveState(moved.id, moved.events)).toEqual(moved.currentState);
  });

  it('goes on over it on a pass, and has changed', () => {
    const { moved, path } = run(battle('mek', 'tracked'), 'rubble', 6);

    expect(types(moved)).toContain(GameEventType.PSRResolved);
    expect(m1(moved)).toMatchObject({
      prone: false,
      position: path.at(-1),
      conversionMode: 'tracked',
      convertedThisTurn: true,
      pendingPSRs: [],
    });
  });

  it('can fall while it changes back too, and is on its legs then', () => {
    const { moved } = run(battle('tracked', 'mek'), 'rubble');

    expect(m1(moved)).toMatchObject({ prone: true, conversionMode: 'mek' });
  });

  it.each([
    // It is still on its tracks until the move is over.
    ['back to its legs', 'tracked', 'mek', 0],
    // Two hexes at half of 8 points, in groups of five.
    ['to its tracks', 'mek', 'tracked', 2],
  ] as const)(
    'falls and slides while it changes %s',
    (_name, from, to, groups) => {
      const { moved } = run(battle(from, to), 'pavement');

      const all = types(moved);
      expect(all).toContain(GameEventType.UnitFell);
      expect(stops(moved).map(({ cause }) => cause)).toContain('skid');
      const slid = all.lastIndexOf(GameEventType.MovementInterrupted);
      expect(
        all.slice(slid).filter((type) => type === GameEventType.DamageApplied),
      ).toHaveLength(groups);
    },
  );
});

describe('a QuadVee on its tracks', () => {
  it('skids on without a fall when it fails', () => {
    const { moved, straight } = run(battle('tracked'), 'pavement');

    expect(stops(moved)).toMatchObject([{ cause: 'skid' }]);
    // Half of the three hexes moved, rounded up.
    expect(m1(moved)).toMatchObject({
      prone: false,
      position: straight[5],
      skiddedThisTurn: true,
      pendingPSRs: [],
    });
    // Only one that flips takes damage (TWGameManager.java:5470-5472).
    expect(types(moved)).not.toContain(GameEventType.UnitFell);
    expect(types(moved)).not.toContain(GameEventType.DamageApplied);
    expect(deriveState(moved.id, moved.events)).toEqual(moved.currentState);
  });

  it('goes where it was ordered on a pass', () => {
    const { moved, path } = run(battle('tracked'), 'pavement', 6);

    expect(types(moved)).toContain(GameEventType.PSRResolved);
    expect(stops(moved)).toEqual([]);
    expect(m1(moved)).toMatchObject({
      position: path.at(-1),
      pendingPSRs: [],
    });
  });
});

describe('the piloting roll in the turn it converts', () => {
  const damaged = (from: Mode, to: Mode): IUnitGameState => ({
    ...m1(battle(from, to)),
    destroyedLocations: ['left_arm', 'left_leg'],
  });
  const lines = (state: IUnitGameState) =>
    calculatePSRModifiers({
      psr: createDamagePSR('m1'),
      componentDamage: state.componentDamage!,
      pilotWounds: 0,
      ...buildPsrUnitModifierInputs(state, null),
    })
      .filter(({ source }) => source === 'leg' || source === 'quad')
      .map(({ name, value }) => [name, value]);

  it('counts four legs while it leaves them, without their bonus', () => {
    // QuadMek.java:323-337.
    expect(lines(damaged('mek', 'tracked'))).toEqual([
      ['Left front leg destroyed', 5],
    ]);
    expect(lines(m1(battle('mek')))).toEqual([['Quad bonus', -2]]);
    expect(lines(m1(battle('mek', 'tracked')))).toEqual([]);
  });

  it('counts its tracks until it is back on its legs', () => {
    // QuadVee.java:491-499.
    expect(lines(damaged('tracked', 'mek'))).toEqual([['Motive damage', 3]]);
  });
});
