import type {
  IGameState,
  IHexCoordinate,
  IMovementCapability,
  IUnitGameState,
} from '@/types/gameplay';

/**
 * The declaration guard (`declareMovement` -> `canDeclareGroundRoute`) is the
 * last authoritative check before a MovementDeclared event. It must agree with
 * the planner grid that previews and commit validation use, or a route the
 * player was offered throws "Movement route is occupied" at declaration.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 (goalPins.megamek):
 * Compute.java:567-727 (stackingViolation), MoveStep.java:901-916,1314-1329,
 * 4105-4149 (enemy entry, transit and departure).
 */
import { canDeclareGroundRoute, gridWithUnitOccupants } from '../occupancy';
import {
  Facing,
  GameSide,
  MovementType,
  createAerospaceCombatState,
  createHexGrid,
  makeUnitAtOrigin,
  validateCommittedMovement,
} from './reachable.test-helpers';

const north = (n: number): IHexCoordinate => ({ q: 0, r: -n });
const origin = north(0);
const near = north(1);
const far = north(2);
const cap: IMovementCapability = { walkMP: 12, runMP: 18, jumpMP: 4 };
const actor: IUnitGameState = { ...makeUnitAtOrigin(), unitType: 'BattleMech' };

function other(patch: Partial<IUnitGameState> = {}): IUnitGameState {
  return { ...actor, id: 'unit-2', position: near, ...patch };
}

type Declare = typeof canDeclareGroundRoute;

interface IRoute {
  readonly to: IHexCoordinate;
  readonly path: readonly IHexCoordinate[];
  readonly mode?: MovementType;
  readonly facing?: Facing;
}

function verdicts(
  occupants: readonly IUnitGameState[],
  route: IRoute,
  declare: Declare = canDeclareGroundRoute,
) {
  const units = Object.fromEntries(
    [actor, ...occupants].map((unit) => [unit.id, unit]),
  );
  const state = { sequencedTurns: true, units } as unknown as IGameState;
  const lane = createHexGrid({ radius: 3 });
  for (const [key, cell] of lane.hexes)
    if (cell.coord.q !== 0 || cell.coord.r > 0) lane.hexes.delete(key);
  const capabilities = new Map(
    Object.keys(units).map((id) => [id, cap] as const),
  );
  const mode = route.mode ?? MovementType.Walk;
  const planner = validateCommittedMovement({
    grid: gridWithUnitOccupants(lane, units, actor, capabilities, state),
    unit: actor,
    to: route.to,
    facing: route.facing ?? actor.facing,
    movementType: mode,
    capability: cap,
    path: route.path,
  }).valid;
  const declaration = declare(
    state,
    actor,
    route.to,
    mode === MovementType.Jump,
    route.path,
    capabilities,
  );
  return { planner, declaration };
}

const both = (value: boolean) => ({ planner: value, declaration: value });

describe('alternating-battle declaration guard agrees with the planner', () => {
  // Two 'Mechs never share a hex; a 'Mech and any other friend may
  // (Compute.java:686-727 at 48fcb2f64).
  it.each([
    ['BattleMech', false],
    ['Vehicle', true],
    ['Infantry', true],
    ['ProtoMech', true],
  ])(
    'crosses a friendly %s; it may stop and land there: %s',
    (unitType, shares) => {
      const friend = [other({ unitType })];
      expect(verdicts(friend, { to: far, path: [origin, near, far] })).toEqual(
        both(true),
      );
      expect(verdicts(friend, { to: near, path: [origin, near] })).toEqual(
        both(shares),
      );
      expect(
        verdicts(friend, {
          to: near,
          path: [origin, near],
          mode: MovementType.Jump,
        }),
      ).toEqual(both(shares));
    },
  );

  it.each(['BattleMech', 'Vehicle'])(
    'refuses walking through an enemy %s but lets a jump clear it',
    (unitType) => {
      const enemy = [other({ unitType, side: GameSide.Opponent })];
      expect(verdicts(enemy, { to: far, path: [origin, near, far] })).toEqual(
        both(false),
      );
      expect(
        verdicts(enemy, {
          to: far,
          path: [origin, near, far],
          mode: MovementType.Jump,
        }),
      ).toEqual(both(true));
    },
  );

  it.each<[string, Partial<IUnitGameState>]>([
    ['a destroyed unit', { destroyed: true }],
    ['a retreated unit', { hasRetreated: true }],
    ['a passenger', { isPassenger: true }],
    [
      'an airborne fighter',
      {
        unitType: 'Aerospace',
        isAirborne: true,
        combatState: {
          kind: 'aero' as const,
          state: createAerospaceCombatState({
            maxSI: 4,
            armorByArc: { nose: 10, leftWing: 10, rightWing: 10, aft: 10 },
            heatSinks: 10,
            fuelPoints: 80,
            safeThrust: 4,
            maxThrust: 6,
            altitude: 5,
          }),
        },
      },
    ],
  ])('lets a stop and a landing share a hex with %s', (_label, patch) => {
    const ghost = [other({ ...patch, side: GameSide.Opponent })];
    expect(verdicts(ghost, { to: near, path: [origin, near] })).toEqual(
      both(true),
    );
    expect(
      verdicts(ghost, {
        to: near,
        path: [origin, near],
        mode: MovementType.Jump,
      }),
    ).toEqual(both(true));
  });

  it('treats a loop back to a shared start as an arrival, but not a turn in place', () => {
    const shared = [other({ unitType: 'BattleMech', position: origin })];
    expect(
      verdicts(shared, { to: origin, path: [origin], facing: Facing.South }),
    ).toEqual(both(true));
    expect(
      verdicts(shared, {
        to: origin,
        path: [origin, near, origin],
        facing: Facing.South,
      }),
    ).toEqual(both(false));
    expect(verdicts(shared, { to: near, path: [origin, near] })).toEqual(
      both(true),
    );
  });

  it('refuses landing inside a grounded DropShip footprint at either guard', () => {
    const ship = [other({ unitType: 'DropShip', position: north(3) })];
    expect(verdicts(ship, { to: far, path: [origin, near, far] })).toEqual(
      both(false),
    );
  });

  it('negative control: a guard that ignores transit is caught by the comparison', () => {
    const endpointOnly: Declare = (state, mover, to, jumping) =>
      canDeclareGroundRoute(state, mover, to, jumping, [mover.position, to]);
    const enemy = [other({ unitType: 'Vehicle', side: GameSide.Opponent })];
    expect(
      verdicts(enemy, { to: far, path: [origin, near, far] }, endpointOnly),
    ).toEqual({ planner: false, declaration: true });
  });
});
