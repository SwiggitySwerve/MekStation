/**
 * R2 regression suite: `buildWeaponAttackShotContext` must apply the same
 * family-specific partial-cover eligibility as live `InteractiveSession`
 * attack declarations.
 *
 * Upstream MegaMek pin (`48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/PartialCover.java:62-64` (`canReceive`: `target instanceof Mek`)
 * - `megamek/src/megamek/common/PartialCover.java:83-93` (`isInPartialWater`: gated on `canReceive`)
 * - `megamek/src/megamek/common/LosEffects.java:717,1771-1780` (horizontal cover gated on `ai.targetIsMek`)
 * - `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:242-246,287-291`
 */

import type { IAdaptedUnit } from '@/engine/types';
import type {
  IAttackDeclaredPayload,
  IGameUnit,
  IHex,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import type { IWeapon } from '../../../ai/types';

import { createMinimalUnitState } from '../../SimulationRunnerSupport';
import { buildWeaponAttackShotContext } from '../weaponAttackShotContext';

const MEDIUM_LASER: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  damage: 5,
  heat: 3,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  ammoPerTon: 0,
  destroyed: false,
  location: 'right_torso',
};

function makeAdaptedMech(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  facing: Facing,
  unitType: UnitType = UnitType.BATTLEMECH,
): IAdaptedUnit {
  return {
    ...createMinimalUnitState(id, side, position),
    facing,
    secondaryFacing: facing,
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    heatSinks: 10,
    tonnage: 50,
    weapons: [MEDIUM_LASER],
    armor: {
      center_torso: 20,
      right_torso: 15,
      left_torso: 15,
      head: 9,
      left_leg: 14,
      right_leg: 14,
    },
    structure: {
      center_torso: 16,
      right_torso: 12,
      left_torso: 12,
      head: 3,
      left_leg: 12,
      right_leg: 12,
    },
    unitType,
  };
}

function makeAdaptedHovercraft(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
  facing: Facing,
): IAdaptedUnit {
  const vehicleArmor: Record<string, number> = {
    [VehicleLocation.FRONT]: 30,
    [VehicleLocation.LEFT]: 20,
    [VehicleLocation.RIGHT]: 20,
    [VehicleLocation.REAR]: 15,
    [VehicleLocation.TURRET]: 25,
  };
  const vehicleStructure: Record<string, number> = {
    [VehicleLocation.FRONT]: 6,
    [VehicleLocation.LEFT]: 6,
    [VehicleLocation.RIGHT]: 6,
    [VehicleLocation.REAR]: 6,
    [VehicleLocation.TURRET]: 6,
  };
  return {
    ...createMinimalUnitState(id, side, position),
    facing,
    secondaryFacing: facing,
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    heatSinks: 0,
    tonnage: 60,
    weapons: [MEDIUM_LASER],
    armor: { front: 30, left: 20, right: 20, rear: 15, turret: 25 },
    structure: { front: 6, left: 6, right: 6, rear: 6, turret: 6 },
    unitType: UnitType.VEHICLE,
    vehicleInit: {
      motionType: GroundMotionType.HOVER,
      originalCruiseMP: 4,
      armor: vehicleArmor,
      structure: vehicleStructure,
    },
  };
}

function makeCoverGrid(
  midOverrides: Partial<Pick<IHex, 'elevation' | 'terrain'>>,
  targetTerrain = 'clear',
  targetElevation = 0,
): IHexGrid {
  const grid = createMinimalGrid(4);
  const mid = grid.hexes.get('1,0')!;
  grid.hexes.set('1,0', {
    ...mid,
    elevation: midOverrides.elevation ?? 0,
    terrain: midOverrides.terrain ?? 'clear',
  });
  const target = grid.hexes.get('2,0')!;
  grid.hexes.set('2,0', {
    ...target,
    elevation: targetElevation,
    terrain: targetTerrain,
  });
  return grid;
}

function buildWeaponPhaseSession(options: {
  readonly grid: IHexGrid;
  readonly playerAdapted: IAdaptedUnit;
  readonly opponentAdapted: IAdaptedUnit;
  readonly gameUnits: readonly IGameUnit[];
  readonly attackerWounds?: number;
  readonly targetHullDown: boolean;
}): InteractiveSession {
  const session = new InteractiveSession(
    4,
    10,
    new SeededRandom(42),
    options.grid,
    [options.playerAdapted],
    [options.opponentAdapted],
    options.gameUnits,
    undefined,
    () => 3,
    [],
    ['elimination'],
    42,
  );
  session.advancePhase();

  const placeAndLock = (
    unitId: string,
    to: { q: number; r: number },
    facing: Facing,
    hullDownEntryAttempt?: boolean,
  ) => {
    const beforeMove = session.getSession();
    session.appendEvent(
      createMovementDeclaredEvent(
        beforeMove.id,
        beforeMove.events.length,
        1,
        unitId,
        beforeMove.currentState.units[unitId]!.position,
        to,
        facing,
        MovementType.Stationary,
        0,
        0,
        [to],
        {
          hexesMoved: 0,
          ...(hullDownEntryAttempt ? { hullDownEntryAttempt: true } : {}),
        },
      ),
    );
    const beforeLock = session.getSession();
    session.appendEvent(
      createMovementLockedEvent(
        beforeLock.id,
        beforeLock.events.length,
        1,
        unitId,
      ),
    );
  };

  placeAndLock(options.playerAdapted.id, { q: 0, r: 0 }, Facing.Northeast);
  placeAndLock(
    options.opponentAdapted.id,
    { q: 2, r: 0 },
    Facing.Southwest,
    options.targetHullDown,
  );

  if ((options.attackerWounds ?? 0) > 0) {
    const beforeHit = session.getSession();
    session.appendEvent(
      createPilotHitEvent(
        beforeHit.id,
        beforeHit.events.length,
        1,
        GamePhase.Movement,
        options.playerAdapted.id,
        options.attackerWounds!,
        options.attackerWounds!,
        'head_hit',
        true,
        true,
      ),
    );
  }

  session.advancePhase();
  return session;
}

function makeGameUnits(
  attacker: { readonly id: string; readonly unitType?: UnitType },
  target: {
    readonly id: string;
    readonly unitType?: UnitType;
    readonly vehicleInit?: IGameUnit['vehicleInit'];
  },
): readonly IGameUnit[] {
  return [
    {
      id: attacker.id,
      name: attacker.id,
      side: GameSide.Player,
      unitRef: 'hunchback-hbk-4g',
      pilotRef: 'p1',
      gunnery: 4,
      piloting: 5,
      unitType: attacker.unitType,
    },
    {
      id: target.id,
      name: target.id,
      side: GameSide.Opponent,
      unitRef: 'hunchback-hbk-4g',
      pilotRef: 'p2',
      gunnery: 4,
      piloting: 5,
      unitType: target.unitType,
      vehicleInit: target.vehicleInit,
    },
  ];
}

function declaredAttackPayload(
  session: InteractiveSession,
): IAttackDeclaredPayload {
  const event = [...session.getSession().events]
    .reverse()
    .find((entry) => entry.type === GameEventType.AttackDeclared);
  expect(event).toBeDefined();
  return event!.payload as IAttackDeclaredPayload;
}

function runShotContext(
  session: InteractiveSession,
  grid: IHexGrid,
  attackerId: string,
  targetId: string,
  targetOverride?: Partial<IUnitGameState>,
) {
  const state = session.getSession().currentState;
  const targetNow = targetOverride
    ? { ...state.units[targetId]!, ...targetOverride }
    : state.units[targetId]!;
  const currentState = targetOverride
    ? {
        ...state,
        units: {
          ...state.units,
          [targetId]: targetNow,
        },
      }
    : state;

  return buildWeaponAttackShotContext({
    currentState,
    events: [],
    gameId: 'sim-cover-r2',
    unitId: attackerId,
    weaponId: MEDIUM_LASER.id,
    grid,
    optionalRules: [],
    attackEvent: {
      type: GameEventType.AttackDeclared,
      payload: {
        attackerId,
        targetId,
        weapons: [MEDIUM_LASER.id],
      },
    },
    attackerNow: currentState.units[attackerId]!,
    targetNow,
    targetId,
    baseWeapon: MEDIUM_LASER,
    selectedMode: undefined,
    ammoWeaponType: MEDIUM_LASER.name,
  });
}

describe('buildWeaponAttackShotContext — family-specific cover eligibility (R2)', () => {
  const attackerMech = makeAdaptedMech(
    'p-mech',
    GameSide.Player,
    { q: 0, r: 0 },
    Facing.Northeast,
  );
  const targetVehicle = makeAdaptedHovercraft(
    'o-veh',
    GameSide.Opponent,
    { q: 2, r: 0 },
    Facing.Southwest,
  );
  const targetMech = makeAdaptedMech(
    'o-mech',
    GameSide.Opponent,
    { q: 2, r: 0 },
    Facing.Southwest,
  );

  it.each([false, true])(
    'denies elevation partial cover and hull-down bonus to a hovercraft (hullDown=%s), matching InteractiveSession',
    (targetHullDown) => {
      const grid = makeCoverGrid({ elevation: 1 }, 'clear', 1);
      const session = buildWeaponPhaseSession({
        grid,
        playerAdapted: attackerMech,
        opponentAdapted: targetVehicle,
        gameUnits: makeGameUnits(
          { id: 'p-mech', unitType: UnitType.BATTLEMECH },
          {
            id: 'o-veh',
            unitType: UnitType.VEHICLE,
            vehicleInit: targetVehicle.vehicleInit,
          },
        ),
        targetHullDown,
      });

      const shotContext = runShotContext(session, grid, 'p-mech', 'o-veh');
      session.applyAttack('p-mech', 'o-veh', [MEDIUM_LASER.id]);
      const liveDeclared = declaredAttackPayload(session);

      expect(shotContext).toBeDefined();
      expect(shotContext!.targetPartialCover).toBe(false);
      expect(shotContext!.declaredAttack.toHitNumber).toBe(
        liveDeclared.toHitNumber,
      );
      expect(shotContext!.declaredAttack.toHitNumber).toBe(4);
      expect(
        shotContext!.declaredAttack.modifiers.some(
          (modifier) =>
            modifier.name === 'Partial Cover' || modifier.name === 'Hull-Down',
        ),
      ).toBe(false);
    },
  );

  it.each([false, true])(
    'denies depth-1 water partial cover and hull-down bonus to a hovercraft (hullDown=%s), matching live cover eligibility',
    (targetHullDown) => {
      const grid = makeCoverGrid({ elevation: 0 }, TerrainType.Water);
      const session = buildWeaponPhaseSession({
        grid,
        playerAdapted: attackerMech,
        opponentAdapted: targetVehicle,
        gameUnits: makeGameUnits(
          { id: 'p-mech', unitType: UnitType.BATTLEMECH },
          {
            id: 'o-veh',
            unitType: UnitType.VEHICLE,
            vehicleInit: targetVehicle.vehicleInit,
          },
        ),
        targetHullDown,
      });

      const shotContext = runShotContext(session, grid, 'p-mech', 'o-veh');
      session.applyAttack('p-mech', 'o-veh', [MEDIUM_LASER.id]);
      const liveDeclared = declaredAttackPayload(session);

      expect(shotContext).toBeDefined();
      expect(shotContext!.targetPartialCover).toBe(false);
      expect(
        liveDeclared.modifiers.some(
          (modifier) =>
            modifier.name === 'Partial Cover' || modifier.name === 'Hull-Down',
        ),
      ).toBe(false);
      expect(
        shotContext!.declaredAttack.modifiers.some(
          (modifier) =>
            modifier.name === 'Partial Cover' || modifier.name === 'Hull-Down',
        ),
      ).toBe(false);
    },
  );

  it('denies adjacent building cover and damageableCoverProvider to a hovercraft while preserving it for BattleMech', () => {
    const buildingTerrain = terrainStringFromFeatures([
      {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'bldg-1',
        constructionFactor: 15,
      },
    ]);
    // The building reaches exactly the top of the unit behind it.
    const grid = makeCoverGrid({ elevation: 0, terrain: buildingTerrain });
    const vehicleGrid = makeCoverGrid({ terrain: buildingTerrain }, 'clear', 1);

    const vehicleSession = buildWeaponPhaseSession({
      grid: vehicleGrid,
      playerAdapted: attackerMech,
      opponentAdapted: targetVehicle,
      gameUnits: makeGameUnits(
        { id: 'p-mech', unitType: UnitType.BATTLEMECH },
        {
          id: 'o-veh',
          unitType: UnitType.VEHICLE,
          vehicleInit: targetVehicle.vehicleInit,
        },
      ),
      targetHullDown: false,
    });
    const vehicleShot = runShotContext(
      vehicleSession,
      vehicleGrid,
      'p-mech',
      'o-veh',
    );
    expect(vehicleShot?.targetPartialCover).toBe(false);
    expect(vehicleShot?.damageableCoverProvider).toBeUndefined();

    const mechSession = buildWeaponPhaseSession({
      grid,
      playerAdapted: attackerMech,
      opponentAdapted: targetMech,
      gameUnits: makeGameUnits(
        { id: 'p-mech', unitType: UnitType.BATTLEMECH },
        { id: 'o-mech', unitType: UnitType.BATTLEMECH },
      ),
      targetHullDown: false,
    });
    const mechShot = runShotContext(mechSession, grid, 'p-mech', 'o-mech');
    expect(mechShot?.targetPartialCover).toBe(true);
    expect(mechShot?.damageableCoverProvider).toBeDefined();
  });

  it('keeps BattleMech elevation cover and hull-down parity with InteractiveSession (control)', () => {
    const grid = makeCoverGrid({ elevation: 1 });

    const standingSession = buildWeaponPhaseSession({
      grid,
      playerAdapted: attackerMech,
      opponentAdapted: targetMech,
      gameUnits: makeGameUnits(
        { id: 'p-mech', unitType: UnitType.BATTLEMECH },
        { id: 'o-mech', unitType: UnitType.BATTLEMECH },
      ),
      targetHullDown: false,
    });
    const standingShot = runShotContext(
      standingSession,
      grid,
      'p-mech',
      'o-mech',
    );
    standingSession.applyAttack('p-mech', 'o-mech', [MEDIUM_LASER.id]);
    const liveStanding = declaredAttackPayload(standingSession);

    expect(standingShot?.targetPartialCover).toBe(true);
    expect(standingShot?.declaredAttack.toHitNumber).toBe(
      liveStanding.toHitNumber,
    );
    expect(standingShot?.declaredAttack.toHitNumber).toBe(5);
    expect(standingShot?.declaredAttack.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Partial Cover', value: 1 }),
      ]),
    );

    const hullDownSession = buildWeaponPhaseSession({
      grid,
      playerAdapted: attackerMech,
      opponentAdapted: targetMech,
      gameUnits: makeGameUnits(
        { id: 'p-mech', unitType: UnitType.BATTLEMECH },
        { id: 'o-mech', unitType: UnitType.BATTLEMECH },
      ),
      attackerWounds: 2,
      targetHullDown: true,
    });
    const hullDownShot = runShotContext(
      hullDownSession,
      grid,
      'p-mech',
      'o-mech',
    );
    hullDownSession.applyAttack('p-mech', 'o-mech', [MEDIUM_LASER.id]);
    const liveHullDown = declaredAttackPayload(hullDownSession);

    expect(hullDownShot?.targetPartialCover).toBe(true);
    expect(hullDownShot?.declaredAttack.toHitNumber).toBe(
      liveHullDown.toHitNumber,
    );
    expect(hullDownShot?.declaredAttack.toHitNumber).toBe(8);
    expect(hullDownShot?.declaredAttack.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Hull-Down', value: 2 }),
        expect.objectContaining({ name: 'Pilot Wounds', value: 2 }),
      ]),
    );
    expect(
      hullDownShot?.declaredAttack.modifiers.some(
        (modifier) => modifier.name === 'Partial Cover',
      ),
    ).toBe(false);
  });

  it.each([false, true])(
    'keeps BattleMech depth-1 water partial cover eligibility (hullDown=%s, control)',
    (targetHullDown) => {
      const grid = makeCoverGrid({ elevation: 0 }, TerrainType.Water);
      const session = buildWeaponPhaseSession({
        grid,
        playerAdapted: attackerMech,
        opponentAdapted: targetMech,
        gameUnits: makeGameUnits(
          { id: 'p-mech', unitType: UnitType.BATTLEMECH },
          { id: 'o-mech', unitType: UnitType.BATTLEMECH },
        ),
        targetHullDown,
      });

      const shotContext = runShotContext(session, grid, 'p-mech', 'o-mech');
      expect(shotContext?.targetPartialCover).toBe(true);
      if (targetHullDown) {
        expect(shotContext?.declaredAttack.modifiers).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ name: 'Hull-Down', value: 2 }),
          ]),
        );
      } else {
        expect(shotContext?.declaredAttack.modifiers).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ name: 'Partial Cover', value: 1 }),
          ]),
        );
      }
    },
  );

  it('handles non-Mech combatState without unitType, other non-Mech unitTypes, and legacy untyped BattleMechs', () => {
    const grid = makeCoverGrid({ elevation: 1 });
    const lowGrid = makeCoverGrid({ elevation: 1 }, 'clear', 1);
    const vehSession = buildWeaponPhaseSession({
      grid: lowGrid,
      playerAdapted: attackerMech,
      opponentAdapted: targetVehicle,
      gameUnits: makeGameUnits(
        { id: 'p-mech', unitType: UnitType.BATTLEMECH },
        {
          id: 'o-veh',
          unitType: UnitType.VEHICLE,
          vehicleInit: targetVehicle.vehicleInit,
        },
      ),
      targetHullDown: false,
    });

    // Vehicle combatState with missing unitType must still be denied Mek cover.
    const combatStateOnlyShot = runShotContext(
      vehSession,
      lowGrid,
      'p-mech',
      'o-veh',
      { unitType: undefined },
    );
    expect(combatStateOnlyShot?.targetPartialCover).toBe(false);

    const mechSession = buildWeaponPhaseSession({
      grid,
      playerAdapted: attackerMech,
      opponentAdapted: targetMech,
      gameUnits: makeGameUnits(
        { id: 'p-mech', unitType: UnitType.BATTLEMECH },
        { id: 'o-mech', unitType: UnitType.BATTLEMECH },
      ),
      targetHullDown: false,
    });

    for (const nonMechType of [
      UnitType.AEROSPACE,
      UnitType.BATTLE_ARMOR,
      UnitType.INFANTRY,
      UnitType.PROTOMECH,
      UnitType.VTOL,
      UnitType.SUPPORT_VEHICLE,
    ]) {
      const shot = runShotContext(mechSession, lowGrid, 'p-mech', 'o-mech', {
        unitType: nonMechType,
      });
      expect(shot?.targetPartialCover).toBe(false);
    }

    for (const mechType of [
      UnitType.BATTLEMECH,
      UnitType.OMNIMECH,
      UnitType.INDUSTRIALMECH,
      undefined,
    ]) {
      const shot = runShotContext(mechSession, grid, 'p-mech', 'o-mech', {
        unitType: mechType,
      });
      expect(shot?.targetPartialCover).toBe(true);
    }
  });
});
