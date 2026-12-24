/**
 * Battle armor and platoons swarm a ground vehicle, and its driver shakes them
 * off (MegaMek 48fcb2f64).
 */
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { acceptAttributedReplayEvent } from '@/lib/events/replay/ReplayEventAcceptance';
import { bindLegacyJsonImage } from '@/lib/events/replay/ReplayLegacySourceAdapters';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { swarmDamage } from '@/utils/gameplay/battlearmor/swarm';
import {
  appendShakeOffSwarm,
  shakeOffSwarmBlockedReason,
  shakeOffSwarmMove,
  shakeOffSwarmOffer,
} from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { createUnitDestroyedEvent } from '@/utils/gameplay/gameEvents';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { calculatePhysicalToHit } from '@/utils/gameplay/physicalAttacks';

import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const TANK = 'vehicles/Manticore Heavy Tank';
const TANK_MP = { walkMP: 4, runMP: 6, jumpMP: 0 };

const session = ({ session: battle }: ICatalogBattle): IGameSession =>
  battle.getSession();
const units = (battle: ICatalogBattle) => session(battle).currentState.units;
const rearArmor = (battle: ICatalogBattle): number => {
  const { combatState } = units(battle).target;
  if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  const armor: Partial<Record<string, number>> = combatState.state.armor;
  return armor.Rear ?? 0;
};
const since = (log: IGameSession, from: number, type: GameEventType) =>
  log.events.slice(from).find((event) => event.type === type)?.payload;

/** A battle in which the squad has just attached to the tank. */
function attached(): ICatalogBattle {
  const battle = catalogBattle(SQUAD, 0, TANK);
  battle.session.advancePhase();
  // The tank, first to act, gives no order.
  battle.session.completePhysicalAttack('target');
  battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  return battle;
}

/** The same battle in its next movement phase. */
function driving(): ICatalogBattle {
  const battle = attached();
  for (let step = 0; step < 10; step += 1) {
    battle.session.advancePhase();
    if (session(battle).currentState.phase === GamePhase.Movement) break;
  }
  return battle;
}

function shakeOff(
  battle: ICatalogBattle,
  dice: readonly number[],
  to = units(battle).target.position,
): IGameSession {
  battle.load(dice);
  battle.session.applyMovement(
    'target',
    to,
    units(battle).target.facing,
    MovementType.Run,
    undefined,
    undefined,
    { shakeOffSwarm: true },
  );
  return session(battle);
}

/** The battle's events read back as a saved log and folded again. */
function expectReloads(battle: ICatalogBattle): void {
  const { id, events, currentState } = session(battle);
  const stored = events.map(
    (event) =>
      JSON.parse(
        JSON.stringify(prepareEventForSerialization(event)),
      ) as IGameEvent,
  );
  expect(deriveState(id, stored)).toEqual(currentState);
  for (const event of stored) {
    expect(() =>
      acceptAttributedReplayEvent(
        bindLegacyJsonImage('match-log-idb', 2, event),
        'match-log-idb',
      ),
    ).not.toThrow();
  }
}

// Compute.java:6139 (vehicles), 5984-5987 (airborne).
it('may swarm a vehicle on the ground, not one in the air', () => {
  const swarm = {
    activeTroopers: 5,
    magneticClaws: false,
    cannotClimb: false,
    swims: false,
    targetSwarmed: false,
    attachedToTarget: false,
    burdened: false,
    jumpedOnBooster: false,
    swarming: false,
    targetQuirks: [],
    targetVehicle: true as const,
  };
  const input = {
    attackType: 'swarm' as const,
    attackerTonnage: 5,
    pilotingSkill: 5,
    componentDamage: DEFAULT_COMPONENT_DAMAGE,
    targetUnitType: 'Vehicle',
    targetDistance: 0,
    swarm,
  };
  expect(calculatePhysicalToHit(input).finalToHit).toBe(7);
  expect(
    calculatePhysicalToHit({
      ...input,
      swarm: { ...swarm, targetAirborne: true },
    }).restrictionReasonCode,
  ).toBe('TargetAirborne');
});

// ComputeToHit.java:1239-1256, Tank.java:1463-1466.
it('hits a side of the vehicle every turn and rolls a critical', () => {
  const battle = attached();
  expect(units(battle).target.swarmedByUnitId).toBe('attacker');
  battle.nextWeaponPhase();
  const damage = swarmDamage(units(battle).attacker);
  const before = rearArmor(battle);
  const from = session(battle).events.length;
  // Dice 1 and 2 pick the rear; 3 and 4 are a plain 7 there.
  battle.load([1, 2, 3, 4, 6, 6]);
  battle.session.advancePhase();
  const log = session(battle);
  expect(since(log, from, GameEventType.SwarmDamage)).toMatchObject({
    damage,
    locationLabel: 'Rear',
  });
  expect(rearArmor(battle)).toBe(before - damage);
  // Armor held, so only the swarm itself earns the critical roll, a 12.
  expect(since(log, from, GameEventType.CriticalHitResolved)).toMatchObject({
    unitId: 'target',
  });
  expectReloads(battle);
});

// MovePathHandler.java:1457-1540, ShakeOffSwarmersStep.java:60-64.
it('is shaken off by a flank move, a point to each trooper', () => {
  const battle = driving();
  const offer = shakeOffSwarmOffer(session(battle), 'target', undefined);
  expect(offer).toEqual({ targetNumber: 9 });
  const from = session(battle).events.length;
  const log = shakeOff(battle, [6, 6]);
  // A Manticore walks 4 and runs 6: the order costs 2 MP where it stands.
  expect(since(log, from, GameEventType.MovementDeclared)).toMatchObject({
    shakeOffSwarm: true,
    movementType: MovementType.Run,
    mpUsed: 2,
  });
  expect(since(log, from, GameEventType.SwarmDismounted)).toMatchObject({
    cause: 'dismount_roll',
    dismountDamage: 1,
  });
  expect(units(battle).target.swarmedByUnitId).toBeUndefined();
  expect(
    log.events
      .slice(from)
      .filter(({ type }) => type === GameEventType.DamageApplied),
  ).toHaveLength(5);
  expectReloads(battle);
});

it('holds on through a failed roll', () => {
  const battle = driving();
  const from = session(battle).events.length;
  const log = shakeOff(battle, [4, 4]);
  expect(since(log, from, GameEventType.PSRResolved)).toMatchObject({
    targetNumber: 9,
    roll: 8,
    passed: false,
  });
  expect(units(battle).target.swarmedByUnitId).toBe('attacker');
});

it('drowns a squad shaken off into water', () => {
  const battle = driving();
  const { position } = units(battle).target;
  const grid = createMinimalGrid(20);
  const key = `${position.q},${position.r}`;
  const hex = grid.hexes.get(key);
  if (!hex) throw new Error(`No hex ${key}`);
  const wet = appendShakeOffSwarm(session(battle), {
    unitId: 'target',
    d6Roller: () => 6,
    grid: {
      ...grid,
      hexes: new Map(grid.hexes).set(key, {
        ...hex,
        terrain: TerrainType.Water + ':1',
      }),
    },
  });
  expect(wet.currentState.units.attacker.destroyed).toBe(true);
  expect(wet.currentState.units.target.swarmedByUnitId).toBeUndefined();
});

it('leaves only cruise MP to drive', () => {
  const battle = driving();
  const { position, facing } = units(battle).target;
  const ahead = { q: position.q, r: position.r + (facing === 0 ? -5 : 5) };
  const from = session(battle).events.length;
  const log = shakeOff(battle, [6, 6], ahead);
  expect(since(log, from, GameEventType.MovementInvalid)).toBeDefined();
  expect(since(log, from, GameEventType.MovementDeclared)).toBeUndefined();
});

it('is ordered by a computer driver', () => {
  const battle = driving();
  const from = session(battle).events.length;
  battle.session.runAITurn(GameSide.Opponent);
  expect(
    since(session(battle), from, GameEventType.MovementDeclared),
  ).toMatchObject({ unitId: 'target', shakeOffSwarm: true });
  expect(since(session(battle), from, GameEventType.PSRResolved)).toMatchObject(
    { unitId: 'target' },
  );
});

it('is what a computer squad does to a tank in its hex', () => {
  const battle = catalogBattle(SQUAD, 0, TANK);
  battle.session.advancePhase();
  battle.session.completePhysicalAttack('target');
  const from = session(battle).events.length;
  battle.session.runAITurn(GameSide.Player);
  expect(
    since(session(battle), from, GameEventType.PhysicalAttackDeclared),
  ).toMatchObject({ targetId: 'target', attackType: 'swarm' });
});

it('moves at flank speed however the draft stood', () => {
  const unit = { position: { q: 1, r: 2 }, facing: Facing.South };
  const stays = { destination: unit.position, path: [unit.position] };
  expect(shakeOffSwarmMove(null, unit)).toMatchObject({
    ...stays,
    movementType: MovementType.Run,
  });
  expect(
    shakeOffSwarmMove(
      { ...stays, facing: Facing.North, movementType: MovementType.Stationary },
      unit,
    ),
  ).toMatchObject({ facing: Facing.North, movementType: MovementType.Run });
});

// MoveStep.java:1111-1113: a stunned crew cannot flank.
it('cannot be ordered by a stunned crew', () => {
  const battle = driving();
  const state = session(battle).currentState;
  const { target } = state.units;
  if (target.combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  const { motive } = target.combatState.state;
  const stunned = {
    ...target,
    combatState: {
      kind: 'vehicle' as const,
      state: {
        ...target.combatState.state,
        motive: { ...motive, crewStunnedPhases: 1 },
      },
    },
  };
  expect(shakeOffSwarmBlockedReason(stunned, TANK_MP)).toMatch(/stunned/);
  expect(shakeOffSwarmBlockedReason(target, TANK_MP)).toBeNull();
});

it('falls off unharmed when the vehicle is destroyed', () => {
  const battle = driving();
  const now = session(battle);
  const before = now.currentState.units.attacker.armor;
  const wrecked = appendEvent(
    now,
    createUnitDestroyedEvent(
      now.id,
      now.events.length,
      now.currentState.turn,
      GamePhase.Movement,
      'target',
      'damage',
    ),
  ).currentState.units;
  expect(wrecked.attacker.combatState).not.toHaveProperty(
    'state.swarmingUnitId',
  );
  expect(wrecked.attacker.armor).toEqual(before);
});

// A platoon's fire has no extra critical roll (InfantryWeaponHandler.java:100-119).
it('takes a platoon on its back in groups of 2', () => {
  const battle = catalogBattle(
    'infantry/clan-foot-point-anti-mech-flamer',
    0,
    TANK,
    [],
    { attackerPilot: { piloting: 0 } },
  );
  battle.session.advancePhase();
  battle.session.completePhysicalAttack('target');
  battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  battle.nextWeaponPhase();
  const from = session(battle).events.length;
  const total = swarmDamage(units(battle).attacker);
  battle.session.advancePhase();
  const hits = session(battle)
    .events.slice(from)
    .filter(({ type }) => type === GameEventType.SwarmDamage);
  expect(hits).toHaveLength(Math.ceil(total / 2));
  expectReloads(battle);
});
