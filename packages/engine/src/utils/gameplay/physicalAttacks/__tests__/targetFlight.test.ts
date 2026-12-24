/**
 * A melee attack knows that its target, or its attacker, is an airborne VTOL or
 * WiGE: the screen's forecast, the declaration, the resolution, the simulator
 * and the computer give one answer (MegaMek 48fcb2f64, Entity.java:14126-14146).
 */
import type {
  IGameSession,
  IGameUnit,
  IHexGrid,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { chooseAIPhysicalAttack } from '@/engine/aiPhysicalAttack';
import { toAIUnitState } from '@/engine/GameEngine.helpers';
import { buildEnginePhysicalContext } from '@/engine/InteractiveSession.physicalAttackContext';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { buildPhysicalAttackInput } from '@/simulation/runner/phases/physicalAttackInput';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createMovementDeclaredEvent,
  createRuntimeMovementStateChangedEvent,
} from '../../gameEvents';
import { createGameSession } from '../../gameSession';
import { appendEvent } from '../../gameSessionEvents';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '../../gameSessionPhysical';
import { coordToKey } from '../../hexMath';
import { terrainStringFromFeatures } from '../../terrainEncoding';
import { getEligiblePhysicalAttacks } from '../eligibility';
import { calculatePhysicalToHit } from '../toHit';
import { type PhysicalAttackType } from '../types';

const OPTIONS = ['tacops_trip_attack', 'tacops_grappling'];

const mech = (id: string, side: GameSide): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: id,
  unitType: UnitType.BATTLEMECH,
  gunnery: 4,
  piloting: 5,
});
const vtol = {
  ...mech('target', GameSide.Opponent),
  unitType: UnitType.VTOL,
  vehicleInit: {
    motionType: GroundMotionType.VTOL,
    engineType: EngineType.STANDARD,
    originalCruiseMP: 8,
    armor: { [VehicleLocation.FRONT]: 10 },
    structure: { [VehicleLocation.FRONT]: 3 },
  },
} as unknown as IGameUnit;

/**
 * A 'Mech facing the target one hex ahead of it, on flat or built ground. Both
 * are placed by recorded events, so the session is one the engine owns.
 */
function battle(
  targetUnit: IGameUnit,
  {
    altitude,
    roof,
    jumped = false,
    airmek,
    isAirborne,
  }: {
    altitude?: number;
    roof?: number;
    jumped?: boolean;
    /** Which unit is a flying AirMek. */
    airmek?: 'attacker' | 'target';
    isAirborne?: boolean;
  },
) {
  let session: IGameSession = createGameSession(
    {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: OPTIONS,
    },
    [
      {
        ...mech('attacker', GameSide.Player),
        criticalSlotManifest: {
          right_arm: [
            {
              slotIndex: 4,
              componentType: 'equipment',
              componentName: 'Hatchet',
              destroyed: false,
            },
          ],
        } as IGameUnit['criticalSlotManifest'],
      },
      {
        ...targetUnit,
        isAirborne,
        ...(targetUnit.vehicleInit && {
          vehicleInit: { ...targetUnit.vehicleInit, altitude },
        }),
      },
    ],
  );
  for (const [unitId, to] of [
    ['attacker', { q: 0, r: 0 }],
    ['target', { q: 0, r: -1 }],
  ] as const) {
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: 1,
        unitId,
        from: session.currentState.units[unitId].position,
        to,
        facing: Facing.North,
        movementType:
          jumped && unitId === 'attacker'
            ? MovementType.Jump
            : MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
      }),
    );
  }
  if (airmek) {
    session = appendEvent(
      session,
      createRuntimeMovementStateChangedEvent(
        session.id,
        session.events.length,
        1,
        airmek,
        {
          source: 'altitude_control_action',
          conversionMode: 'airmek',
          lamAirMekAltitude: 2,
        },
      ),
    );
  }
  const hex = (q: number, r: number, terrain = '') =>
    [
      coordToKey({ q, r }),
      { coord: { q, r }, occupantId: null, terrain, elevation: 0 },
    ] as const;
  const building = roof
    ? terrainStringFromFeatures([{ type: TerrainType.Building, level: roof }])
    : '';
  const grid: IHexGrid = {
    config: { radius: 5 },
    hexes: new Map([hex(0, 0), hex(0, -1, building), hex(0, -2)]),
  };
  return { session, grid, units: session.currentState.units };
}

type Battle = ReturnType<typeof battle>;

function context({ units, grid }: Battle, attackerJumpMP = 3) {
  return {
    ...buildEnginePhysicalContext({
      unit: units.attacker,
      grid,
      target: units.target,
    }),
    attackerJumpMP,
    attackerRanThisTurn: false,
    optionalRules: OPTIONS,
  };
}

/** `allowed`, or the reason code, from each of the three rule paths. */
function verdicts(
  fight: Battle,
  attackType: PhysicalAttackType,
  jumpMP = 3,
): readonly [string, string, string] {
  const { session, grid, units } = fight;
  const limb = attackType === 'hatchet' ? 'rightArm' : undefined;
  const shown = getEligiblePhysicalAttacks(units.attacker, units.target, {
    ...context(fight, jumpMP),
    attackerPilotingSkill: 5,
  }).find((option) => option.attackType === attackType);
  const forecast = !shown
    ? 'not offered'
    : shown.toHit.allowed && shown.restrictionsFailed.length === 0
      ? 'allowed'
      : (shown.restrictionsFailed[0] ?? 'refused');

  const after = declarePhysicalAttack(
    session,
    'attacker',
    'target',
    attackType,
    { ...context(fight, jumpMP), limb },
  );
  const last = after.events[after.events.length - 1];
  const declared =
    last.type === GameEventType.PhysicalAttackDeclared
      ? 'allowed'
      : String((last.payload as IPhysicalAttackResolvedPayload).location);

  const built = buildPhysicalAttackInput({
    state: session.currentState,
    grid,
    unit: units.attacker,
    optionalRules: OPTIONS,
    selection: {
      attackType,
      target: units.target,
      declaredLimb: limb,
      declaredTwoHandedZweihander: false,
      componentDamage: units.attacker.componentDamage!,
      weaponUsage: {
        weaponsFiredThisTurn: [],
        weaponsFiredFromLeftArm: [],
        weaponsFiredFromRightArm: [],
        weaponsFiredFromEitherArm: [],
        leftLegWeaponFiredThisTurn: false,
        rightLegWeaponFiredThisTurn: false,
      } as never,
      movement: {
        hexesMoved: 0,
        attackerRanThisTurn: false,
        attackerJumpedThisTurn:
          units.attacker.movementThisTurn === MovementType.Jump,
        attackerJumpMP: jumpMP,
      },
    },
  });
  const simulated = calculatePhysicalToHit(built.attackInput);
  return [
    forecast,
    declared,
    simulated.allowed ? 'allowed' : String(simulated.restrictionReasonCode),
  ];
}

const all = (verdict: string) => [verdict, verdict, verdict];
const OK = 'allowed';
const OUT = 'TargetElevationNotInRange';

describe('melee on a VTOL', () => {
  // [state, altitude, building level, punch, kick, hatchet, dfa]
  it.each([
    ['flying one level up', 1, undefined, OK, OUT, OK, OK],
    ['flying three levels up', 3, undefined, OUT, OUT, OK, OK],
    ['flying four levels up', 4, undefined, OUT, OUT, OUT, OK],
    ['landed', 0, undefined, OUT, OK, OK, OK],
    ['landed on a one-level roof', 1, 1, OK, OUT, OK, OK],
    ['landed on a two-level roof', 2, 2, OUT, OUT, OUT, OK],
    ['flying over a one-level roof', 2, 1, OUT, OUT, OK, OK],
  ])('%s', (_state, altitude, roof, punch, kick, hatchet, dfa) => {
    const fight = battle(vtol, { altitude, roof });
    expect(verdicts(fight, 'punch')).toEqual(all(punch));
    expect(verdicts(fight, 'kick')).toEqual(all(kick));
    expect(verdicts(fight, 'hatchet')).toEqual(all(hatchet));
    expect(
      verdicts(battle(vtol, { altitude, roof, jumped: true }), 'dfa'),
    ).toEqual(all(dfa));
  });

  it('refuses a DFA on a VTOL higher than the jump reaches', () => {
    const fight = (altitude: number, roof?: number) =>
      battle(vtol, { altitude, roof, jumped: true });
    expect(verdicts(fight(5), 'dfa', 3)).toEqual(all('ElevationMismatch'));
    expect(verdicts(fight(4), 'dfa', 3)).toEqual(all(OK));
    // A landed one is not flying, so its height does not count.
    expect(verdicts(fight(5, 5), 'dfa', 3)).toEqual(all(OK));
  });

  it('is never pushed, grappled or tripped', () => {
    const fight = battle(vtol, { altitude: 0 });
    for (const attackType of ['push', 'grapple', 'trip'] as const) {
      const [shown, declared, simulated] = verdicts(fight, attackType);
      expect(declared).not.toBe(OK);
      expect([shown, simulated]).toEqual([declared, declared]);
    }
  });

  it('is not refused as an aircraft when its data calls it airborne', () => {
    const fight = battle(vtol, { altitude: 0, isAirborne: true });
    expect(verdicts(fight, 'kick')).toEqual(all(OK));
  });

  it('keeps an accepted attack through resolution', () => {
    const fight = battle(vtol, { altitude: 3 });
    const declared = declarePhysicalAttack(
      fight.session,
      'attacker',
      'target',
      'hatchet',
      { ...context(fight), limb: 'rightArm' },
    );
    const resolved = resolveAllPhysicalAttacks(
      declared,
      new Map([
        [
          'attacker',
          buildEnginePhysicalContext({
            unit: fight.units.attacker,
            grid: fight.grid,
          }),
        ],
      ]),
      () => ({
        dice: [4, 4],
        total: 8,
        isSnakeEyes: false,
        isBoxcars: false,
      }),
      fight.grid,
    );
    const outcome = resolved.events.find(
      ({ type }) => type === GameEventType.PhysicalAttackResolved,
    );
    expect(outcome?.payload).toMatchObject({ hit: true, roll: 8 });
  });

  it.each([
    [3, 'hatchet'],
    [4, null],
  ])('at altitude %i the computer chooses %s', (altitude, expected) => {
    const { session, grid, units } = battle(vtol, { altitude });
    const choice = chooseAIPhysicalAttack({
      session,
      grid,
      unit: units.attacker,
      enemies: [toAIUnitState(units.target, [], 4)],
      botPlayer: new BotPlayer(new SeededRandom(1)),
      weaponsByUnit: new Map(),
      gunneryByUnit: new Map(),
      pilotingByUnit: new Map(),
    });
    expect(choice?.payload.attackType ?? null).toBe(expected);
  });
});

describe('melee by and on a flying AirMek', () => {
  const other = mech('target', GameSide.Opponent);

  it.each(['push', 'trip', 'grapple'] as const)(
    'cannot %s while airborne',
    (attackType) => {
      expect(
        verdicts(battle(other, { airmek: 'attacker' }), attackType),
      ).toEqual(all('AttackerAirborne'));
      expect(verdicts(battle(other, {}), attackType)).toEqual(all(OK));
    },
  );

  it('is out of a standing kick while it flies', () => {
    expect(verdicts(battle(other, { airmek: 'target' }), 'kick')).toEqual(
      all(OUT),
    );
  });
});
