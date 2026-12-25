import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IGameState,
  type IHexGrid,
  type IUnitGameState,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createBattleArmorCombatState } from '@/utils/gameplay/battlearmor/state';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import {
  canDeclareGroundRoute,
  gridWithUnitOccupants,
} from '@/utils/gameplay/movement/occupancy';
import { movementStackingDecision } from '@/utils/gameplay/movement/stacking';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

function unitState(overrides: Partial<IUnitGameState>): IUnitGameState {
  return {
    id: 'unit',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function vehicle(
  id: string,
  side: GameSide,
  motionType: GroundMotionType,
  extra: Partial<IUnitGameState> = {},
  altitude?: number,
): IUnitGameState {
  return unitState({
    id,
    side,
    unitType:
      motionType === GroundMotionType.VTOL ? UnitType.VTOL : UnitType.VEHICLE,
    combatState: {
      kind: 'vehicle',
      state: createVehicleCombatState({
        unitId: id,
        motionType,
        originalCruiseMP: 6,
        armor: {},
        structure: {},
        ...(altitude !== undefined ? { altitude } : {}),
      }),
    },
    ...extra,
  });
}

const MIDDLE = { q: 1, r: 0 };

/** A board whose middle hex carries the given terrain. */
function boardWith(terrain: string): IHexGrid {
  const grid = createHexGrid({ radius: 3 });
  const hexes = new Map(grid.hexes);
  hexes.set('1,0', { ...hexes.get('1,0')!, terrain });
  return { ...grid, hexes };
}

const depth = (level: number): string =>
  JSON.stringify([{ type: 'water', level }]);

const ALTERNATING = { sequencedTurns: true } as const;

const enemyMek = unitState({
  id: 'enemy-mek',
  side: GameSide.Opponent,
  position: MIDDLE,
});
const hover = vehicle('hover', GameSide.Player, GroundMotionType.HOVER);
const vtol = vehicle('vtol', GameSide.Player, GroundMotionType.VTOL, {}, 1);

function decisionAt(
  terrain: string,
  mover: IUnitGameState,
  occupant: IUnitGameState,
  rules?: Pick<IGameState, 'sequencedTurns'>,
) {
  return gridWithUnitOccupants(
    boardWith(terrain),
    [mover, occupant],
    mover,
    undefined,
    rules,
  ).movementOccupancy?.byHex.get('1,0');
}

// MegaMek 48fcb2f64: a unit in water stands below the surface unless it rides
// on it (Entity.java:2887-2915), and only overlapping levels meet
// (Compute.java:649-659,743-755).
describe('stacking compares the levels units stand on in water', () => {
  it('lets a hovercraft cross and stop over a submerged enemy Mek', () => {
    expect(decisionAt(depth(2), hover, enemyMek, ALTERNATING)).toMatchObject({
      canPassGround: true,
      canEndGround: true,
    });
  });

  it('lets a VTOL at level 1 cross an enemy Mek standing in depth 1', () => {
    expect(decisionAt(depth(1), vtol, enemyMek, ALTERNATING)).toMatchObject({
      canPassGround: true,
      canEndGround: true,
    });
  });

  it('keeps a hovercraft out of a Mek that stands above the surface', () => {
    expect(decisionAt(depth(1), hover, enemyMek)).toMatchObject({
      canPassGround: false,
    });
  });

  it('lets a Mek wade in under an enemy hovercraft in depth 2', () => {
    const mek = unitState({ id: 'mek' });
    const above = vehicle(
      'enemy-hover',
      GameSide.Opponent,
      GroundMotionType.HOVER,
      {
        position: MIDDLE,
      },
    );
    expect(decisionAt(depth(2), mek, above, ALTERNATING)).toMatchObject({
      canPassGround: true,
      canEndGround: true,
    });
  });

  it('changes nothing on dry ground, ice or a bridge', () => {
    for (const terrain of [
      'clear',
      JSON.stringify([
        { type: 'water', level: 2 },
        { type: 'ice', level: 1 },
      ]),
      JSON.stringify([
        { type: 'water', level: 2 },
        { type: 'bridge', level: 1 },
      ]),
    ]) {
      expect(decisionAt(terrain, hover, enemyMek)).toMatchObject({
        canPassGround: false,
      });
    }
  });

  it('accepts at declaration the route the map offers', () => {
    const state = {
      sequencedTurns: true,
      units: { hover, 'enemy-mek': enemyMek },
    } as unknown as IGameState;
    const to = { q: 2, r: 0 };
    const path = [hover.position, MIDDLE, to];

    expect(
      canDeclareGroundRoute(
        state,
        hover,
        to,
        false,
        path,
        undefined,
        boardWith(depth(2)),
      ),
    ).toBe(true);
    expect(
      canDeclareGroundRoute(
        state,
        hover,
        to,
        false,
        path,
        undefined,
        boardWith('clear'),
      ),
    ).toBe(false);
  });
});

// MoveStep.java:4142-4146: a large support vehicle may not move on from a hex
// that holds anything but infantry, at whatever level.
describe('large support vehicle pass-through', () => {
  it('stops under a VTOL as it stops behind any other vehicle', () => {
    const large = unitState({
      id: 'large',
      unitType: UnitType.SUPPORT_VEHICLE,
      tonnage: 120,
      motionType: 'Tracked',
    });
    const above = vehicle(
      'above',
      GameSide.Player,
      GroundMotionType.VTOL,
      {},
      5,
    );

    expect(
      movementStackingDecision({ unit: large }, [{ unit: above }]),
    ).toMatchObject({ canPassGround: false, canLeaveStart: false });
  });
});

// Compute.java:649-659: a flying squad is one level above the ground.
describe('stacking and a squad that flies or has landed', () => {
  const squad = (altitude: number): IUnitGameState =>
    unitState({
      id: 'squad',
      side: GameSide.Opponent,
      position: MIDDLE,
      unitType: UnitType.BATTLE_ARMOR,
      combatState: {
        kind: 'squad',
        state: {
          ...createBattleArmorCombatState({
            unitId: 'squad',
            squadSize: 4,
            armorPointsPerTrooper: 3,
          }),
          altitude,
        },
      },
    });

  it.each([
    ['flying', 1, true],
    ['landed', 0, false],
  ])('a hovercraft and a %s enemy squad', (_name, altitude, passes) => {
    expect(
      decisionAt('clear', hover, squad(altitude), ALTERNATING),
    ).toMatchObject({ canPassGround: passes });
  });
});
