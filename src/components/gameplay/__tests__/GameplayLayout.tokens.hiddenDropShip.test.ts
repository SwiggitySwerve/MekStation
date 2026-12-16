/**
 * The layout's weapon-target marks (`buildGameplayTokenProjection` ->
 * `deriveValidWeaponTargetIds`) are a view-only derivation, so they read the
 * same viewer-known units as the map (`viewerKnownCombatState`). A grounded
 * DropShip the viewer cannot see never blocks LOS to a target the viewer can
 * see: a changed mark would reveal the ship. A ship the viewer sees still
 * blocks. Authoritative declaration still reads the full session.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * `TWGameManager.java:25996-26045` (a blind-game client only receives the
 * entities it can see), `LosEffects.java:1536-1541` (only attacker and target
 * are excluded), `Dropship.java:581-589` (seven-hex footprint at altitude 0).
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type {
  IGameSession,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { coordToKey, hexesInRange } from '@/utils/gameplay/hexMath';
import { buildViewerVisibility } from '@/utils/gameplay/viewerVisibility';

import { buildGameplayTokenProjection } from '../GameplayLayout.tokens';

const MAP_RADIUS = 14;

/*
 * Ship centred at (11,-1): its footprint holds (10,0) and (11,0) on the
 * (0,0)->(12,0) line. Sensor range is 10, so the attacker (distance 11) and
 * the spotter (distance 12) never see the ship; the spotter sees the target
 * (distance 10) from the far side of the footprint.
 */
const POSITIONS: Record<string, IHexCoordinate> = {
  attacker: { q: 0, r: 0 },
  spotter: { q: 13, r: 9 },
  ship: { q: 11, r: -1 },
  target: { q: 12, r: 0 },
};

const LONG_GUN = {
  id: 'gauss',
  name: 'Gauss Rifle',
  location: 'right_torso',
  heat: 1,
  damage: 15,
  destroyed: false,
  firedThisTurn: false,
  ranges: { short: 7, medium: 15, long: 22 },
} satisfies IWeaponStatus;

function clearGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (const coord of hexesInRange({ q: 0, r: 0 }, MAP_RADIUS)) {
    hexes.set(coordToKey(coord), {
      coord,
      occupantId: null,
      terrain: TerrainType.Clear,
      elevation: 0,
    });
  }
  return { config: { radius: MAP_RADIUS }, hexes };
}

function encounter(withShip: boolean): IGameSession {
  const units = [
    baseGameUnit({ id: 'attacker', unitType: UnitType.BATTLEMECH }),
    baseGameUnit({ id: 'spotter', unitType: UnitType.BATTLEMECH }),
    baseGameUnit({
      id: 'target',
      side: GameSide.Opponent,
      unitType: UnitType.BATTLEMECH,
    }),
    ...(withShip
      ? [
          baseGameUnit({
            id: 'ship',
            side: GameSide.Opponent,
            unitType: UnitType.DROPSHIP,
          }),
        ]
      : []),
  ];
  let session = createGameSession(
    {
      mapRadius: MAP_RADIUS,
      turnLimit: 0,
      optionalRules: [],
      victoryConditions: [],
      fogOfWar: true,
    },
    units,
  );
  session = advancePhase(rollInitiative(startGame(session, GameSide.Player)));
  for (const { id: unitId } of units) {
    const to = POSITIONS[unitId];
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        unitId,
        from: session.currentState.units[unitId].position,
        to,
        facing: Facing.Southeast,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
        path: [to],
        options: { hexesMoved: 0 },
      }),
    );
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
  session = advancePhase(session);
  expect(session.currentState.phase).toBe(GamePhase.WeaponAttack);
  return session;
}

function project(session: IGameSession, grid: IHexGrid) {
  const viewer = buildViewerVisibility(session, grid, GameSide.Player);
  return buildGameplayTokenProjection({
    currentState: session.currentState,
    config: session.config,
    session,
    unitInfoLookup: viewer.unitInfoLookup,
    selectedUnitId: 'attacker',
    validTargetIds: [],
    activeTargetId: null,
    validPhysicalTargetIds: [],
    activePhysicalTargetId: null,
    playerSide: GameSide.Player,
    localFogPlayerId: viewer.localFogPlayerId,
    visibilityState: viewer.visibilityState,
    fogContactMemory: new Map(),
    combatGrid: grid,
    unitWeapons: { attacker: [LONG_GUN] },
    hasInteractiveSession: true,
  });
}

describe('layout weapon-target marks ignore a hidden grounded DropShip', () => {
  const grid = clearGrid();

  it('marks the visible target exactly as if the hidden ship were absent', () => {
    const oracle = project(encounter(false), grid);
    expect(oracle.find((t) => t.unitId === 'target')).toMatchObject({
      fogStatus: 'visible',
      isValidTarget: true,
    });

    const tokens = project(encounter(true), grid);
    // Unseen since deployment: a ghost at its deployment hex, never live.
    const ship = tokens.find((t) => t.unitId === 'ship');
    expect(ship?.fogStatus).toBe('lastKnown');
    expect(ship?.lastKnownPosition).not.toEqual(POSITIONS.ship);
    expect(tokens.find((t) => t.unitId === 'target')).toMatchObject({
      fogStatus: 'visible',
      isValidTarget: true,
    });
  });

  it('still blocks the mark when fog is off and the ship is known', () => {
    const session = encounter(true);
    const tokens = project(
      { ...session, config: { ...session.config, fogOfWar: false } },
      grid,
    );
    expect(tokens.find((t) => t.unitId === 'target')?.isValidTarget).toBe(
      false,
    );
  });
});
