/**
 * Punch, push and trip in the attacker's own hex, and the elevation a punch or
 * kick needs, answer alike on the screen, for a declared order and in the
 * simulator (MegaMek 48fcb2f64, PunchAttackAction.java).
 */
import type {
  IGameSession,
  IGameUnit,
  IHexGrid,
  IPhysicalAttackDeclaredPayload,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { buildEnginePhysicalContext } from '@/engine/InteractiveSession.physicalAttackContext';
import { buildPhysicalAttackInput } from '@/simulation/runner/phases/physicalAttackInput';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createDamageAppliedEvent,
  createMovementDeclaredEvent,
  createPhysicalAttackResolvedEvent,
  createUnitFellEvent,
} from '../../gameEvents';
import { createGameSession } from '../../gameSession';
import { appendEvent } from '../../gameSessionEvents';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '../../gameSessionPhysical';
import { coordToKey } from '../../hexMath';
import { buildPhysicalElevationContext } from '../elevation';
import { getEligiblePhysicalAttacks } from '../eligibility';
import { canPush, canTripPhysical } from '../restrictions';
import { calculatePhysicalToHit } from '../toHit';
import { type IPhysicalAttackInput, type PhysicalAttackType } from '../types';

const OK = 'allowed';
const OUT = 'TargetElevationNotInRange';
const all = (verdict: string) => [verdict, verdict, verdict];

const unit = (id: string, side: GameSide, unitType: UnitType): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: id,
  unitType,
  gunnery: 4,
  piloting: 5,
  ...(unitType === UnitType.VEHICLE && {
    vehicleInit: {
      motionType: GroundMotionType.TRACKED,
      engineType: EngineType.STANDARD,
      originalCruiseMP: 4,
      armor: { [VehicleLocation.FRONT]: 10 },
      structure: { [VehicleLocation.FRONT]: 3 },
    } as IGameUnit['vehicleInit'],
  }),
});

interface ISetup {
  readonly targetType?: UnitType;
  /** The target's hex; the attacker stands at 0,0 facing north. */
  readonly sameHex?: boolean;
  /** Ground level of the target's hex above the attacker's. */
  readonly rise?: number;
  readonly prone?: 'attacker' | 'target';
  readonly hullDown?: boolean;
  /** The attacker's left arm is gone. */
  readonly oneArmed?: boolean;
  readonly grappled?: boolean;
}

const fall = (session: IGameSession, unitId: string) =>
  appendEvent(
    session,
    createUnitFellEvent(
      session.id,
      session.events.length,
      1,
      GamePhase.Movement,
      unitId,
      0,
      Facing.North,
      0,
      'front',
    ),
  );

/** Every state is reached by recorded events, as the engine owns it. */
function battle(setup: ISetup = {}) {
  let session: IGameSession = createGameSession(
    {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      unit('attacker', GameSide.Player, UnitType.BATTLEMECH),
      unit(
        'target',
        GameSide.Opponent,
        setup.targetType ?? UnitType.BATTLEMECH,
      ),
    ],
  );
  const to = setup.sameHex ? { q: 0, r: 0 } : { q: 0, r: -1 };
  for (const [unitId, hexTo, facing] of [
    ['attacker', { q: 0, r: 0 }, Facing.North],
    ['target', to, Facing.South],
  ] as const) {
    const moved = createMovementDeclaredEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: 1,
      unitId,
      from: session.currentState.units[unitId].position,
      to: hexTo,
      facing,
      movementType: MovementType.Stationary,
      mpUsed: 0,
      heatGenerated: 0,
    });
    session = appendEvent(
      session,
      unitId === 'attacker' && setup.hullDown
        ? ({
            ...moved,
            payload: { ...moved.payload, hullDownEntryAttempt: true },
          } as typeof moved)
        : moved,
    );
  }
  if (setup.prone) session = fall(session, setup.prone);
  if (setup.oneArmed) {
    session = appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: 1,
        unitId: 'attacker',
        location: 'left_arm',
        damage: 30,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
  }
  if (setup.grappled) {
    session = appendEvent(
      session,
      createPhysicalAttackResolvedEvent(
        session.id,
        session.events.length,
        1,
        'attacker',
        'target',
        'grapple',
        12,
        5,
        true,
      ),
    );
  }
  const hex = (q: number, r: number, elevation: number) =>
    [
      coordToKey({ q, r }),
      { coord: { q, r }, occupantId: null, terrain: '', elevation },
    ] as const;
  const rise = setup.rise ?? 0;
  const grid: IHexGrid = {
    config: { radius: 5 },
    hexes: new Map([hex(0, 0, 0), hex(0, -1, rise), hex(0, -2, 0)]),
  };
  return { session, grid, units: session.currentState.units };
}

type Battle = ReturnType<typeof battle>;

const context = ({ units, grid }: Battle) =>
  buildEnginePhysicalContext({
    unit: units.attacker,
    grid,
    target: units.target,
  });

function simulatorInput(
  { session, grid, units }: Battle,
  attackType: PhysicalAttackType,
): IPhysicalAttackInput {
  return buildPhysicalAttackInput({
    state: session.currentState,
    grid,
    unit: units.attacker,
    selection: {
      attackType,
      target: units.target,
      declaredTwoHandedZweihander: false,
      componentDamage: units.attacker.componentDamage!,
      weaponUsage: {
        attackerFiredThisTurn: false,
        weaponsFiredThisTurn: [],
        weaponsFiredFromLeftArm: [],
        weaponsFiredFromRightArm: [],
        weaponsFiredFromEitherArm: [],
        leftLegWeaponFiredThisTurn: false,
        rightLegWeaponFiredThisTurn: false,
      },
      movement: {
        hexesMoved: 0,
        attackerRanThisTurn: false,
        attackerJumpedThisTurn: false,
      },
    },
  }).attackInput;
}

/** `allowed`, or the reason code: offered, declared, simulated. */
function verdicts(fight: Battle, attackType: PhysicalAttackType) {
  const { session, grid, units } = fight;
  const shown = getEligiblePhysicalAttacks(units.attacker, units.target, {
    ...context(fight),
    attackerPilotingSkill: 5,
    elevationContext: buildPhysicalElevationContext(
      units.attacker,
      units.target,
      grid,
      { targetUnit: session.units[1] },
    ),
  }).find((option) => option.attackType === attackType);
  const forecast = !shown
    ? 'not offered'
    : shown.toHit.allowed && shown.restrictionsFailed.length === 0
      ? OK
      : (shown.restrictionsFailed[0] ?? 'refused');

  const after = declarePhysicalAttack(
    session,
    'attacker',
    'target',
    attackType,
    context(fight),
  );
  const last = after.events[after.events.length - 1];
  const declared =
    last.type === GameEventType.PhysicalAttackDeclared
      ? OK
      : String((last.payload as IPhysicalAttackResolvedPayload).location);

  const simulated = calculatePhysicalToHit(simulatorInput(fight, attackType));
  return [
    forecast,
    declared,
    simulated.allowed ? OK : String(simulated.restrictionReasonCode),
  ];
}

const declare = (fight: Battle, attackType: PhysicalAttackType) =>
  declarePhysicalAttack(
    fight.session,
    'attacker',
    'target',
    attackType,
    context(fight),
  );

const declaredPayload = (session: IGameSession) =>
  session.events.find(
    ({ type }) => type === GameEventType.PhysicalAttackDeclared,
  )?.payload as IPhysicalAttackDeclaredPayload;

describe('a punch or kick at a target on the ground', () => {
  it.each([
    ['level ground', 0, OK, OK],
    ['one level up', 1, OK, OUT],
    ['two levels up', 2, OUT, OUT],
    ['two levels down', -2, OUT, OUT],
  ])('checks the elevation on %s', (_name, rise, punch, kick) => {
    const fight = battle({ rise });
    expect(verdicts(fight, 'punch')).toEqual(all(punch));
    expect(verdicts(fight, 'kick')).toEqual(all(kick));
  });

  // PunchAttackAction.java:176-183
  it('punches a prone Mek only when it lies one level higher', () => {
    const prone = (rise: number) => battle({ rise, prone: 'target' });
    expect(verdicts(prone(0), 'punch')).toEqual(all(OUT));
    expect(verdicts(prone(1), 'punch')).toEqual(all(OK));
    expect(verdicts(prone(0), 'kick')).toEqual(all(OK));
  });

  // PunchAttackAction.java:339-364
  it('punches a Mek one level up on its legs', () => {
    expect(
      declaredPayload(declare(battle({ rise: 1 }), 'punch')).hitTable,
    ).toBe('kick');
    expect(declaredPayload(declare(battle(), 'punch')).hitTable).toBe('punch');
  });

  // TWGameManager.java:12233: every to-hit is taken before any blow lands.
  it('lands a declared punch after the target has fallen', () => {
    const fight = battle();
    const declared = declare(fight, 'punch');
    const fallen = fall(declared, 'target');
    expect(fallen.currentState.units.target.prone).toBe(true);
    const resolved = resolveAllPhysicalAttacks(
      fallen,
      new Map([
        [
          'attacker',
          buildEnginePhysicalContext({ unit: fight.units.attacker }),
        ],
      ]),
      () => ({ dice: [6, 6], total: 12, isSnakeEyes: false, isBoxcars: true }),
      fight.grid,
    );
    const outcome = resolved.events.find(
      ({ type }) => type === GameEventType.PhysicalAttackResolved,
    );
    expect(outcome?.payload).toMatchObject({ hit: true });
  });
});

describe('in the attacker’s own hex', () => {
  const vehicle = (setup: ISetup = {}) =>
    battle({ sameHex: true, targetType: UnitType.VEHICLE, ...setup });

  // PunchAttackAction.java:265-277
  it('lets a prone Mek punch a vehicle at +2', () => {
    const fight = vehicle({ prone: 'attacker' });
    expect(verdicts(fight, 'punch')).toEqual(all(OK));
    const toHit = calculatePhysicalToHit(simulatorInput(fight, 'punch'));
    expect(toHit.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Attacker is prone', value: 2 }),
      ]),
    );
    expect(declaredPayload(declare(fight, 'punch')).toHitNumber).toBe(
      toHit.finalToHit,
    );
  });

  it('gives a prone Mek no other punch', () => {
    const prone = 'attacker' as const;
    expect(verdicts(battle({ sameHex: true, prone }), 'punch')).toEqual(
      all('AttackerProne'),
    );
    expect(
      verdicts(battle({ targetType: UnitType.VEHICLE, prone }), 'punch')[1],
    ).not.toBe(OK);
    expect(verdicts(vehicle({ prone, oneArmed: true }), 'punch')[1]).toBe(
      'AttackerProne',
    );
  });

  it('refuses a standing Mek by elevation, not by range', () => {
    expect(verdicts(vehicle(), 'punch')).toEqual(all(OUT));
    expect(verdicts(battle({ sameHex: true }), 'punch')).toEqual(all(OK));
  });

  // PunchAttackAction.java:107-110: hull down the arms are a level lower.
  it('lets a hull-down Mek punch the vehicle', () => {
    expect(verdicts(vehicle({ hullDown: true }), 'punch')).toEqual(all(OK));
  });

  // PhysicalAttackAction.java:142-145
  it('locks a grappled Mek out of punches and kicks', () => {
    const fight = battle({ sameHex: true, grappled: true });
    expect(fight.units.attacker.grappledUnitId).toBe('target');
    expect(verdicts(fight, 'punch')).toEqual(all('AttackerAlreadyGrappled'));
    expect(verdicts(fight, 'kick')).toEqual(all('AttackerAlreadyGrappled'));
  });

  const input = (
    attackType: PhysicalAttackType,
    extra: Partial<IPhysicalAttackInput> = {},
  ): IPhysicalAttackInput => ({
    ...simulatorInput(battle({ sameHex: true }), attackType),
    tacOpsTripAttackEnabled: true,
    ...extra,
  });

  it('refuses a push because nothing is ahead of the feet', () => {
    // PushAttackAction.java:245-248
    expect(canPush(input('push')).reasonCode).toBe('TargetNotDirectlyAhead');
  });

  it('allows a trip unless the attacker is grappled', () => {
    // TripAttackAction.java:85-151
    expect(canTripPhysical(input('trip'))).toEqual({ allowed: true });
    expect(
      canTripPhysical(input('trip', { attackerGrappledTargetId: 'target' }))
        .allowed,
    ).toBe(false);
  });
});
