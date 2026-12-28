import type { IGameState, IUnitGameState } from '@/types/gameplay';

import { Facing, GameSide, MovementType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { flightAttackBlockedReason } from '../aerospace/flightAttack';
import { createAerospaceCombatState } from '../aerospace/state';
import { deriveCombatRangeHexes } from '../combatProjection.rangeHex';
import {
  attackerShotState,
  createWeaponRuleBlocker,
  deriveShotState,
  deriveWeaponEnvironmentInvalidState,
} from '../combatProjection.rangeHexState';
import { DEFAULT_COMPONENT_DAMAGE } from '../componentDamage';
import { createHexGrid } from '../hexGrid';
import { sensorsDestroyedReason, SENSORS_DESTROYED } from '../sensorDamage';
import {
  allHexes,
  makeCombatState,
  tokensFor,
  WEAPON_TEMPLATES,
} from './combatProjectionShared/fixtures';

jest.mock('../sensorDamage', () => {
  const actual =
    jest.requireActual<typeof import('../sensorDamage')>('../sensorDamage');
  return {
    ...actual,
    sensorsDestroyedReason: jest.fn(actual.sensorsDestroyedReason),
  };
});
jest.mock('../aerospace/flightAttack', () => {
  const actual = jest.requireActual<typeof import('../aerospace/flightAttack')>(
    '../aerospace/flightAttack',
  );
  return {
    ...actual,
    flightAttackBlockedReason: jest.fn(actual.flightAttackBlockedReason),
  };
});
jest.mock('../combatProjection.rangeHexState', () => {
  const actual = jest.requireActual<
    typeof import('../combatProjection.rangeHexState')
  >('../combatProjection.rangeHexState');
  return { ...actual, deriveShotState: jest.fn(actual.deriveShotState) };
});

function scenario(overrides: Partial<IUnitGameState> = {}) {
  const grid = createHexGrid({ radius: 4 });
  const units = ['shooter', 'first', 'second'].map((unitId, i) => ({
    unitId,
    side: i === 0 ? GameSide.Player : GameSide.Opponent,
    position:
      i === 0 && overrides.position ? overrides.position : { q: 0, r: -i },
    facing: Facing.North,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    prone: false,
    destroyed: false,
  }));
  const tokens = tokensFor(units, 'shooter');
  const state = makeCombatState(units);
  const shooter = { ...state.units.shooter!, ...overrides };
  return {
    grid,
    tokens,
    attacker: tokens[0]!,
    hexes: allHexes(grid),
    weapons: [WEAPON_TEMPLATES[0]!],
    combatState: { ...state, units: { ...state.units, shooter } },
  };
}

beforeEach(() => jest.clearAllMocks());

it('requires a shot checked against the current chain-whip target', () => {
  const { combatState, grid, weapons } = scenario({
    isChainWhipGrappled: true,
    grappledUnitId: 'first',
  });
  const units: IGameState['units'] = combatState.units;
  const shooter = units.shooter!;
  const partner = units.first!;
  const other = units.second!;
  // @ts-expect-error An untyped caller can supply shooter checks alone.
  const partial: Parameters<typeof createWeaponRuleBlocker>[0]['shot'] =
    attackerShotState(shooter);
  const allowed = deriveShotState(shooter, partner, undefined);
  const differentShooter = deriveShotState(partner, other, undefined);
  for (const shot of [partial, allowed, differentShooter]) {
    const rules = {
      attackerUnit: shooter,
      projectedTargetUnit: other,
      attackerIsRepresentedVehicle: false,
      shot,
    };
    const reason = createWeaponRuleBlocker(rules)(weapons[0]!);
    expect(reason).toMatch(/chain whip/);
    expect(
      deriveWeaponEnvironmentInvalidState({
        ...rules,
        grid,
        weapons,
        attackerPosition: shooter.position,
        targetPosition: other.position,
        targetContacts: [],
      }),
    ).toEqual({ reason: 'InvalidTarget', details: reason });
  }
});

it('rechecks a stealth target when the firing history changes', () => {
  const { combatState, weapons } = scenario();
  const units: IGameState['units'] = combatState.units;
  const target: IUnitGameState = {
    ...units.second!,
    hasStealthArmor: true,
    destroyedLocations: [],
    destroyedEquipment: [],
    ecmSuites: [{ type: 'guardian', sourceEquipmentId: 'guardian-ecm' }],
  };
  const shot = deriveShotState(units.shooter, target, undefined);
  expect(shot.blockedReason).toBeUndefined();
  const blocker = createWeaponRuleBlocker({
    attackerUnit: units.shooter,
    projectedTargetUnit: target,
    attackerIsRepresentedVehicle: false,
    firedTargetIds: ['first'],
    shot,
  });
  expect(blocker(weapons[0]!)).toMatch(/secondary target/);
});

it('checks sensors once for the whole map, including empty hexes', () => {
  const input = scenario();
  expect(deriveCombatRangeHexes({ ...input, hexes: [] })).toEqual([]);
  expect(sensorsDestroyedReason).not.toHaveBeenCalled();
  const projection = deriveCombatRangeHexes(input);
  expect(projection).toHaveLength(61);
  expect(projection.filter((hex) => hex.attackable)).toHaveLength(2);
  expect(sensorsDestroyedReason).toHaveBeenCalledTimes(1);
  // One untargeted result and one check for each visible unit.
  expect(deriveShotState).toHaveBeenCalledTimes(3);
});

it('shares the shot check within a hex using the flight position for each target', () => {
  const path = [0, -1, -2, -3].map((r) => ({ q: 0, r }));
  const input = scenario({
    unitType: UnitType.AEROSPACE,
    position: path[3],
    combatState: {
      kind: 'aero',
      state: {
        ...createAerospaceCombatState({
          maxSI: 8,
          armorByArc: { nose: 20, leftWing: 20, rightWing: 20, aft: 20 },
          heatSinks: 10,
          fuelPoints: 40,
          safeThrust: 6,
          maxThrust: 9,
          altitude: 5,
        }),
        flight: {
          path,
          facings: path.map(() => Facing.North),
          straightHexes: 3,
          thrust: 0,
          thrustInOneHex: 0,
          descent: 0,
        },
      },
    },
  });
  const projected = deriveCombatRangeHexes({
    ...input,
    firedTargetIds: ['first'],
    hexes: path.slice(1, 3),
  });
  expect(projected.map((hex) => hex.distance)).toEqual([1, 1]);
  expect(
    jest
      .mocked(flightAttackBlockedReason)
      .mock.calls.map(([attacker, target]) => [attacker.position, target.id]),
  ).toEqual([
    [path[0], 'first'],
    [path[1], 'second'],
  ]);
  expect(sensorsDestroyedReason).toHaveBeenCalledTimes(1);
});

it('reads current sensor damage on each call and keeps blocker priority and empty-hex options', () => {
  const componentDamage = { ...DEFAULT_COMPONENT_DAMAGE };
  const input = scenario({
    componentDamage,
    isChainWhipGrappled: true,
    grappledUnitId: 'first',
  });
  const project = () =>
    deriveCombatRangeHexes({
      ...input,
      hexes: [-1, -2, -3].map((r) => ({ q: 0, r })),
    });
  const [first, second, empty] = project();
  expect(first!.attackable).toBe(true);
  expect(second!.attackInvalidDetails).toMatch(/chain whip/);
  expect(empty!.weaponIdsAvailable).toEqual(['medium-laser']);

  componentDamage.sensorHits = 2;
  const blind = project();
  expect(blind[0]!.attackInvalidDetails).toBe(SENSORS_DESTROYED);
  expect(blind[1]!.attackInvalidDetails).toBe(SENSORS_DESTROYED);
  expect(blind[2]!.weaponIdsAvailable).toEqual([]);
  expect(blind[2]!.attackInvalidReason).toBeUndefined();
  Object.assign(input.combatState.units.shooter, {
    layingCharges: { hex: input.attacker.position, turns: 1 },
  });
  expect(project()[1]!.attackInvalidDetails).toMatch(/demolition charges/);
});
