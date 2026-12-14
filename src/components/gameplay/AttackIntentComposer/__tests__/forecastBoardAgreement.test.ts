import type { IGameSession, IWeaponStatus } from '@/types/gameplay';

import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';

import { combatProjectionForAttackTarget } from '../../CombatPlanningPanel.model';
import { forecastByWeaponId } from '../AttackIntentComposer.forecast';

// MegaMek 48fcb2f64 ComputeAbilityMods.java:267-279, Compute.java:3214-3295.
// MekStation v1, CAMPAIGN-HOUSE-RULES.md:21-22. Cover and pilot wounds
// follow the active session even while the UI's grid is being rebuilt.
const weapon: IWeaponStatus = {
  id: 'first',
  name: 'Medium Laser',
  location: 'right_arm',
  heat: 3,
  damage: 5,
  destroyed: false,
  firedThisTurn: false,
  ranges: { short: 3, medium: 6, long: 9 },
};

function encounter(): IGameSession {
  const front = { q: 0, r: -2 };
  const side = { q: 1, r: -2 };
  let session = createGameSession(
    { mapRadius: 6, turnLimit: 0, optionalRules: [], victoryConditions: [] },
    [
      baseGameUnit({ id: 'attacker', unitType: UnitType.BATTLEMECH }),
      baseGameUnit({
        id: 'a',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLEMECH,
      }),
      baseGameUnit({
        id: 'b',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLEMECH,
        abilities: ['tm_forest_ranger'],
      }),
    ],
    {
      hexTerrain: [
        {
          coordinate: front,
          features: [{ type: TerrainType.Water, level: 1 }],
          elevation: 0,
        },
        {
          coordinate: side,
          features: [{ type: TerrainType.LightWoods, level: 1 }],
          elevation: 0,
        },
      ],
    },
  );
  session = advancePhase(rollInitiative(startGame(session, GameSide.Player)));
  for (const [unitId, to] of Object.entries({
    attacker: { q: 0, r: 0 },
    a: front,
    b: side,
  })) {
    const movement = createMovementDeclaredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      unitId,
      from: session.currentState.units[unitId].position,
      to,
      facing: unitId === 'attacker' ? Facing.North : Facing.South,
      movementType:
        unitId === 'b' ? MovementType.Walk : MovementType.Stationary,
      mpUsed: 0,
      heatGenerated: 0,
      path: [to],
      options: { hexesMoved: 0, hullDownEntryAttempt: unitId === 'a' },
    });
    session = appendEvent(session, movement);
    session = appendEvent(
      session,
      createMovementLockedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        unitId,
      ),
    );
  }
  session = appendEvent(
    session,
    createPilotHitEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      'attacker',
      2,
      2,
      'head_hit',
      true,
      true,
    ),
  );
  return advancePhase(session);
}

function rows(session: IGameSession, grid = true) {
  return forecastByWeaponId(
    {
      focusedTargetId: 'b',
      composedTwist: null,
      assignments: [
        { weaponId: 'first', targetId: 'a' },
        { weaponId: 'second', targetId: 'b' },
      ],
    },
    {
      active: true,
      unit: session.currentState.units.attacker,
      attackerId: 'attacker',
      weapons: [weapon, { ...weapon, id: 'second' }],
      session,
      grid: grid ? createRecoveredGridFromSession(session) : null,
      gunnery: 4,
      heatDissipation: 10,
      movementHeat: 0,
    },
  );
}

it('charges Forest Ranger alongside woods on the secondary target only', () => {
  const forecast = rows(encounter());
  expect(forecast.get('first')).toEqual({ finalToHit: 8, hitProbability: 42 });
  expect(forecast.get('second')).toEqual({ finalToHit: 9, hitProbability: 28 });
});

it('uses recorded terrain without an attached grid, including the current overrides', () => {
  const session = encounter();
  const forecast = rows(session, false);
  expect(forecast.get('first')).toEqual({ finalToHit: 8, hitProbability: 42 });
  expect(forecast.get('second')).toEqual({ finalToHit: 9, hitProbability: 28 });
  const currentState = {
    ...session.currentState,
    terrainOverrides: {
      '0,-2': { hex: { q: 0, r: -2 }, terrain: 'clear', elevation: 0 },
      '1,-2': { hex: { q: 1, r: -2 }, terrain: 'clear', elevation: 0 },
    },
  };
  const cleared = rows({ ...session, currentState }, false);
  expect(cleared.get('first')?.finalToHit).toBe(6);
  expect(cleared.get('second')?.finalToHit).toBe(7);
});

it('rebuilds the same planning projection while the map is detached', () => {
  const session = encounter();
  const selected = {
    id: 'attacker',
    state: session.currentState.units.attacker,
    unit: session.units[0],
  };
  const projection = combatProjectionForAttackTarget({
    selected,
    targetUnitId: 'a',
    session,
    grid: null,
    unitWeaponStatuses: [weapon],
  });
  expect(projection?.toHitNumber).toBe(8);
  expect(projection?.targetHullDownModifier).toBe(2);
});

function commit(session: IGameSession, attachGrid: boolean) {
  const mount = {
    id: weapon.id,
    name: weapon.name,
    location: weapon.location,
    heat: 3,
    damage: 5,
    destroyed: false,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    minRange: 0,
    ammoPerTon: -1,
  };
  return declareInteractiveSessionAttackGroup({
    session,
    attackerId: 'attacker',
    targetId: 'a',
    weaponIds: [mount.id],
    weaponsByUnit: new Map([['attacker', [mount]]]),
    grid: attachGrid ? createRecoveredGridFromSession(session) : undefined,
  }).events.at(-1);
}

it('commits the same recorded cover with and without a live board', () => {
  const session = encounter();
  const expected = {
    type: GameEventType.AttackDeclared,
    payload: { toHitNumber: 8 },
  };
  expect(commit(session, true)).toMatchObject(expected);
  expect(commit(session, false)).toMatchObject(expected);
});

it('cannot use a detached view to bypass fog visibility checks', () => {
  const session = encounter();
  const fogged = { ...session, config: { ...session.config, fogOfWar: true } };
  expect(commit(fogged, false)).toMatchObject({
    type: GameEventType.AttackInvalid,
    payload: { reason: 'TargetNotVisible' },
  });
});
