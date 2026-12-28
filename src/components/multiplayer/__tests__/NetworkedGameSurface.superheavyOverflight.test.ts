/**
 * Hosted planner versus server occupancy for an airborne VTOL meeting a
 * visible enemy combat vehicle over 100 tons.
 *
 * The hosted planner holds movement capabilities only for the viewer's own
 * units (`hostedOpeningUnits`), so an enemy vehicle's height must come from
 * public mirror facts (`unitType`, `tonnage`). The server prices the same hex
 * with every unit's adapted capability (`calculateMovement`, whose height
 * owner treats a `Vehicle` over 100 tons as a super-heavy tank of height 1).
 * A VTOL at altitude 1 therefore shares the band [0, 1] with a 105-ton tank
 * and may not pass it, only stop with it; a 100-ton tank (height 0) does not.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `BLKTankFile.java:108-113` (tracked, above 100 t) and `SuperHeavyTank.java:341-348` (height 1)
 * - `Compute.java:567-761` (`stackingViolation`, `isEnemyIn` band overlap)
 *
 * Data path: real `createGameSession` GameCreated events -> fog redaction
 * for the viewer (`filterEventForPlayer`, fog on) -> `buildMirrorSession` ->
 * `deriveHexMapStateFromEvents` tokens -> `networkedMoverContext`.
 */
import type {
  IGameSession,
  IGameUnit,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';

import { calculateMovement } from '@/engine/adapters/CompendiumAdapter.movement';
import { deriveHexMapStateFromEvents } from '@/hooks/replay/useHexMapStateFromEvents';
import { networkedMoverContext } from '@/lib/multiplayer/__tests__/hostedMovementPlan.test-helpers';
import { hostedOpeningUnits } from '@/lib/multiplayer/hostedMovementCapabilities';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GameSide } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

const VIEWER = 'pid_host';
const VTOL_ID = 'player-vtol';
const TANK_ID = 'opponent-tank';
const VTOL_TONS = 20;

const ARMOR = {
  [VehicleLocation.FRONT]: 10,
  [VehicleLocation.LEFT]: 8,
  [VehicleLocation.RIGHT]: 8,
  [VehicleLocation.REAR]: 6,
};

function vtol(): IGameUnit {
  return {
    id: VTOL_ID,
    name: 'Warrior',
    side: GameSide.Player,
    unitRef: 'warrior-h-7',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.VTOL,
    tonnage: VTOL_TONS,
    vehicleInit: {
      motionType: GroundMotionType.VTOL,
      originalCruiseMP: 8,
      armor: ARMOR,
      structure: ARMOR,
      altitude: 1,
    },
  } as IGameUnit;
}

function tank(tonnage: number): IGameUnit {
  return {
    id: TANK_ID,
    name: 'Heavy Tank',
    side: GameSide.Opponent,
    unitRef: 'heavy-tank',
    pilotRef: 'pilot-2',
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.VEHICLE,
    tonnage,
    vehicleInit: {
      motionType: GroundMotionType.TRACKED,
      originalCruiseMP: 2,
      armor: ARMOR,
      structure: ARMOR,
    },
  } as IGameUnit;
}

/** Same opening sequence as `hostedMovementSession`: Player moves first. */
function authoritativeSession(tankTons: number): IGameSession {
  const created = startGame(
    createGameSession(
      {
        mapRadius: 6,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [vtol(), tank(tankTons)],
      {
        sequencedTurns: true,
        id: `superheavy-${tankTons}`,
        createdAt: '2026-12-17T00:00:00.000Z',
      },
    ),
    GameSide.Player,
  );
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(created, undefined, () => dice.shift()!);
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

/** What the server adapts per unit from its record (one height owner). */
function serverCapability(unit: IGameUnit): IMovementCapability {
  const motion = unit.vehicleInit!.motionType;
  return calculateMovement({
    unitType: unit.unitType,
    tonnage: unit.tonnage,
    motionType: motion,
    movementMode: motion,
    movement: { walk: unit.vehicleInit!.originalCruiseMP },
  });
}

function hostedView(tankTons: number) {
  const authoritative = authoritativeSession(tankTons);
  const viewerEvents = authoritative.events
    .map((event) =>
      filterEventForPlayer(event, VIEWER, authoritative.currentState, {
        fogOfWar: true,
      }),
    )
    .filter((event): event is NonNullable<typeof event> => event !== null);
  const mirror = buildMirrorSession(viewerEvents)!;
  const tokens = deriveHexMapStateFromEvents(viewerEvents, Infinity).tokens;
  const fullCapabilities = new Map(
    authoritative.units.map((unit) => [unit.id, serverCapability(unit)]),
  );
  // The hosted capability map covers only the viewer's opening units.
  const viewerCapabilities = new Map(
    hostedOpeningUnits(mirror, GameSide.Player).map((unit) => [
      unit.id,
      fullCapabilities.get(unit.id)!,
    ]),
  );
  return {
    authoritative,
    mirror,
    tokens,
    fullCapabilities,
    viewerCapabilities,
  };
}

function decisionAt(grid: IHexGrid, unitId: string, session: IGameSession) {
  const key = coordToKey(session.currentState.units[unitId].position);
  return grid.movementOccupancy?.byHex.get(key);
}

function serverGrid(
  authoritative: IGameSession,
  capabilities: ReadonlyMap<string, IMovementCapability>,
): IHexGrid {
  const { units } = authoritative.currentState;
  return gridWithUnitOccupants(
    createRecoveredGridFromSession(authoritative),
    units,
    units[VTOL_ID],
    capabilities,
    authoritative.currentState,
  );
}

describe('hosted VTOL planning over a visible super-heavy enemy vehicle', () => {
  it.each([
    { tons: 105, blocked: true },
    { tons: 100, blocked: false },
  ])(
    'agrees with the full-capability server grid for a $tons-ton tank',
    ({ tons, blocked }) => {
      const view = hostedView(tons);
      const enemy = view.mirror.currentState.units[TANK_ID];
      const mover = view.mirror.currentState.units[VTOL_ID];

      // The supported hosted path carries the public facts and nothing more.
      expect(enemy.unitType).toBe(UnitType.VEHICLE);
      expect(enemy.tonnage).toBe(tons);
      expect(enemy.combatState?.kind).toBe('vehicle');
      expect(
        mover.combatState?.kind === 'vehicle' &&
          mover.combatState.state.altitude,
      ).toBe(1);
      expect(
        view.tokens.find((token) => token.unitId === TANK_ID)?.fogStatus,
      ).toBeUndefined();
      expect([...view.viewerCapabilities.keys()]).toEqual([VTOL_ID]);
      expect(view.fullCapabilities.get(TANK_ID)?.unitHeight ?? 0).toBe(
        blocked ? 1 : 0,
      );

      const server = decisionAt(
        serverGrid(view.authoritative, view.fullCapabilities),
        TANK_ID,
        view.authoritative,
      )!;
      expect(server.canPassGround).toBe(!blocked);
      expect(server.canEndGround).toBe(true);

      const context = networkedMoverContext(
        view.mirror,
        GameSide.Player,
        view.viewerCapabilities,
      )!;
      expect(context.unitId).toBe(VTOL_ID);
      const planner = decisionAt(context.grid, TANK_ID, view.mirror)!;
      expect({
        canPassGround: planner.canPassGround,
        canEndGround: planner.canEndGround,
        canEndJump: planner.canEndJump,
      }).toEqual({
        canPassGround: server.canPassGround,
        canEndGround: server.canEndGround,
        canEndJump: server.canEndJump,
      });
    },
  );

  it('does not use a contact hidden from the viewer as an obstruction', () => {
    const view = hostedView(105);
    const { mirror } = view;
    const context = networkedMoverContext(
      {
        ...mirror,
        config: { ...mirror.config, fogOfWar: true },
        currentState: {
          ...mirror.currentState,
          fogView: {
            activeSide: GameSide.Player,
            activeUnitId: VTOL_ID,
            contacts: {
              [TANK_ID]: { seen: false, detail: 'contact', turn: 1 },
            },
          },
        },
      },
      GameSide.Player,
      view.viewerCapabilities,
    )!;
    const decision = decisionAt(context.grid, TANK_ID, view.mirror);
    const key = coordToKey(view.mirror.currentState.units[TANK_ID].position);
    expect(context.grid.hexes.get(key)?.occupantId ?? null).toBeNull();
    expect(decision?.canPassGround ?? true).toBe(true);
    expect(decision?.canEndGround ?? true).toBe(true);
  });
});
