/** Battle armor swarms a 'Mech in its own hex. */
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { acceptAttributedReplayEvent } from '@/lib/events/replay/ReplayEventAcceptance';
import { bindLegacyJsonImage } from '@/lib/events/replay/ReplayLegacySourceAdapters';
import { requestAIMovement, type IAIPlayer } from '@/simulation/ai/IAIPlayer';
import {
  Facing,
  GameEventType,
  GamePhase,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  swarmHitLocation,
  holdStatusLines,
} from '@/utils/gameplay/battlearmor/swarm';
import { swarmDamage } from '@/utils/gameplay/battlearmor/swarmDamage';
import { dislodgeByFall } from '@/utils/gameplay/battlearmor/swarmDislodge';
import { resolveJumpShakeOff } from '@/utils/gameplay/battlearmor/swarmSession';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { movementStackingDecision } from '@/utils/gameplay/movement/stacking';
import {
  calculatePhysicalToHit,
  type IPhysicalAttackInput,
} from '@/utils/gameplay/physicalAttacks';
import { type ISwarmFacts } from '@/utils/gameplay/physicalAttacks/swarmAttack';
import { isPhaseActivationEligible } from '@/utils/gameplay/unitOperability';

import { createMinimalGrid, toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';

const facts: ISwarmFacts = {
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
};
const attack = (
  squad: Partial<ISwarmFacts> = {},
  rest: Partial<IPhysicalAttackInput> = {},
): IPhysicalAttackInput => ({
  attackType: 'swarm',
  attackerTonnage: 5,
  pilotingSkill: 5,
  componentDamage: DEFAULT_COMPONENT_DAMAGE,
  targetUnitType: 'BattleMech',
  targetDistance: 0,
  swarm: { ...facts, ...squad },
  ...rest,
});

// Compute.java:6172-6216, ComputeToHit.java:1210-1220.
it.each<[number, Partial<ISwarmFacts>, Partial<IPhysicalAttackInput>]>([
  [7, {}, {}],
  [10, { activeTroopers: 3 }, {}],
  [6, { magneticClaws: true }, {}],
  [8, { targetQuirks: ['protected_actuators'] }, {}],
  [6, { targetQuirks: ['exposed_actuators'] }, {}],
  [9, {}, { targetMovementModifier: 2, attackerMovementModifier: 3 }],
  [1, {}, { targetProne: true, targetImmobile: true }],
])('needs %i with %j and %j', (needed, squad, rest) => {
  expect(calculatePhysicalToHit(attack(squad, rest)).finalToHit).toBe(needed);
});

it.each<[string, Partial<ISwarmFacts>, Partial<IPhysicalAttackInput>]>([
  ['TargetNotSameHex', {}, { targetDistance: 1 }],
  ['TargetNotMek', {}, { targetUnitType: 'Vehicle' }],
  ['TargetSwarming', { targetSwarmed: true }, {}],
  ['SquadFiredThisTurn', {}, { weaponsFiredFromArm: ['laser'] }],
  ['SquadCannotClimb', { swims: true }, {}],
  ['SquadSwarming', { swarming: true }, {}],
])('is refused as %s', (reason, squad, rest) => {
  expect(
    calculatePhysicalToHit(attack(squad, rest)).restrictionReasonCode,
  ).toBe(reason);
});

it('rolls on the swarm table (Mek.java:3036-3058)', () => {
  expect([2, 3, 4, 7, 10, 11, 12].map(swarmHitLocation)).toEqual([
    'head',
    'center_torso_rear',
    'right_torso_rear',
    'center_torso',
    'left_torso_rear',
    'center_torso_rear',
    'head',
  ]);
});

const session = ({ session: battle }: ICatalogBattle): IGameSession =>
  battle.getSession();
const units = (battle: ICatalogBattle) => session(battle).currentState.units;

/** A battle in which the squad has just attached to the Atlas. */
function attached(): ICatalogBattle {
  const battle = catalogBattle(SQUAD, 0);
  battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
  // An attack roll of 12; each die is the first of a pair.
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  return battle;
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

it('attaches, cannot be shot, and damages its host every turn', () => {
  const battle = attached();
  expect(units(battle).attacker.combatState).toMatchObject({
    state: { swarmingUnitId: 'target' },
  });
  expect(units(battle).target.swarmedByUnitId).toBe('attacker');
  expect(holdStatusLines(units(battle).target, session(battle).units)).toEqual([
    expect.stringMatching(/^Swarmed by /),
  ]);

  battle.nextWeaponPhase();
  const damage = swarmDamage(units(battle).attacker);
  expect(damage).toBeGreaterThan(0);
  const before = units(battle).target.armor.center_torso;
  const from = session(battle).events.length;
  // The Atlas cannot shoot the squad on its back.
  const [{ id: weapon }] = battle.target.weapons ?? [];
  battle.session.applyAttack('target', 'attacker', [weapon]);
  // A 7 on the swarm table is the center torso.
  battle.load([3, 4]);
  battle.session.advancePhase();
  const events = session(battle).events.slice(from);
  expect(
    events.find(({ type }) => type === GameEventType.SwarmDamage)?.payload,
  ).toMatchObject({ damage, locationLabel: 'center_torso' });
  expect(events.some(({ type }) => type === GameEventType.AttackDeclared)).toBe(
    false,
  );
  expect(units(battle).target.armor.center_torso).toBe(before - damage);
  expectReloads(battle);
});

it('rides its host and has a turn in the weapon phase only, to let go', () => {
  const battle = attached();
  battle.nextWeaponPhase();
  const { attacker, target } = units(battle);
  expect(attacker.position).toEqual(target.position);
  expect(isPhaseActivationEligible(attacker, GamePhase.Movement)).toBe(false);
  expect(isPhaseActivationEligible(attacker, GamePhase.PhysicalAttack)).toBe(
    false,
  );
  expect(isPhaseActivationEligible(attacker, GamePhase.WeaponAttack)).toBe(
    true,
  );
  const now = session(battle);
  const moved = appendEvent(
    now,
    createMovementDeclaredEvent(
      now.id,
      now.events.length,
      now.currentState.turn,
      'target',
      target.position,
      { q: target.position.q + 1, r: target.position.r },
      Facing.South,
      MovementType.Walk,
      1,
      1,
    ),
  );
  expect(moved.currentState.units.attacker.position).toEqual(
    moved.currentState.units.target.position,
  );
});

// The rider travels with its host, so it blocks no hex the host ends in.
it('does not stop its host ending a turn where the squad is', () => {
  const { attacker, target } = units(attached());
  expect(
    movementStackingDecision({ unit: target }, [
      { unit: target },
      { unit: attacker },
    ]).canEndGround,
  ).toBe(true);
});

// ComputeToHitIsImpossible.java:489: the rider is no enemy of its own.
it('does not draw the computer to move toward, face or flee the rider', () => {
  const { attacker, target } = units(attached());
  const player = { playMovementPhase: jest.fn(() => null) };
  requestAIMovement(
    player as unknown as IAIPlayer,
    toAIUnitState(target, [], 4),
    createMinimalGrid(3),
    { walkMP: 3, runMP: 5, jumpMP: 0 },
    [toAIUnitState(attacker, [], 4)],
    {},
  );
  expect(player.playMovementPhase).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.anything(),
    [],
  );
});

it('lets go when ordered, and does no damage that turn', () => {
  const battle = attached();
  battle.nextWeaponPhase();
  expect(session(battle).currentState.phase).toBe(GamePhase.WeaponAttack);
  battle.session.applyPhysicalAttack('attacker', 'target', 'stop-swarm');
  battle.session.advancePhase();
  expect(
    session(battle).events.some(
      ({ type }) => type === GameEventType.SwarmDamage,
    ),
  ).toBe(false);
  expect(units(battle).target.swarmedByUnitId).toBeUndefined();
  expect(units(battle).attacker.combatState).not.toHaveProperty(
    'state.swarmingUnitId',
  );
  expectReloads(battle);
});

it('is brushed off by an arm', () => {
  const battle = catalogBattle(SQUAD, 0);
  battle.session.applyPhysicalAttack('attacker', 'target', 'swarm');
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  battle.nextWeaponPhase();
  battle.session.advancePhase();
  battle.session.applyPhysicalAttack(
    'target',
    'attacker',
    'brush-off',
    'rightArm',
  );
  battle.load([6, 3, 6, 3]);
  battle.session.advancePhase();
  expect(units(battle).target.swarmedByUnitId).toBeUndefined();
  expect(units(battle).attacker.isSwarming).toBe(false);
});

it('is shaken off by a jump, a point a jump MP to each trooper', () => {
  const battle = attached();
  const now = session(battle);
  const from = now.currentState.units.target.position;
  const jumped = appendEvent(
    now,
    createMovementDeclaredEvent(
      now.id,
      now.events.length,
      now.currentState.turn,
      'target',
      from,
      from,
      Facing.South,
      MovementType.Jump,
      3,
      3,
    ),
  );
  const held = resolveJumpShakeOff(jumped, { d6Roller: () => 1 });
  expect(held.currentState.units.target.swarmedByUnitId).toBe('attacker');
  const thrown = resolveJumpShakeOff(jumped, { d6Roller: () => 6 });
  expect(thrown.currentState.units.target.swarmedByUnitId).toBeUndefined();
  expect(
    thrown.events.filter(
      ({ type, actorId }) =>
        type === GameEventType.DamageApplied && actorId === 'attacker',
    ),
  ).toHaveLength(5);
  expect(
    thrown.events.find(({ type }) => type === GameEventType.SwarmDismounted)
      ?.payload,
  ).toMatchObject({ cause: 'host_jumped', dismountDamage: 3 });
});

// MovePathHandler.java:1710, Terrain.java:310-384: ice is +4 on the 9.
it('is held harder on by a host that jumps onto ice', () => {
  const now = session(attached());
  const at = now.currentState.units.target.position;
  const jumped = appendEvent(
    now,
    createMovementDeclaredEvent(
      now.id,
      now.events.length,
      now.currentState.turn,
      'target',
      at,
      at,
      Facing.South,
      MovementType.Jump,
      3,
      3,
    ),
  );
  const grid = createMinimalGrid(20);
  const key = `${at.q},${at.r}`;
  const hex = grid.hexes.get(key);
  if (!hex) throw new Error(`No hex ${key}`);
  const rolled = resolveJumpShakeOff(jumped, {
    d6Roller: () => 6,
    grid: {
      ...grid,
      hexes: new Map(grid.hexes).set(key, { ...hex, terrain: TerrainType.Ice }),
    },
  });
  expect(
    rolled.events.find(({ type }) => type === GameEventType.PSRResolved)
      ?.payload,
  ).toMatchObject({ targetNumber: 13, passed: false });
});

it('takes one 2D6 hit when its host falls, and drowns in water', () => {
  const battle = attached();
  const armor = (log: IGameSession) =>
    Object.values(log.currentState.units.attacker.armor).reduce(
      (sum, points) => sum + points,
      0,
    );
  const before = armor(session(battle));
  const fell = dislodgeByFall(session(battle), 'target', {
    d6Roller: () => 2,
    waterDepth: 0,
  });
  expect(fell.currentState.units.target.swarmedByUnitId).toBeUndefined();
  expect(before - armor(fell)).toBe(4);
  const drowned = dislodgeByFall(session(battle), 'target', {
    d6Roller: () => 2,
    waterDepth: 1,
  });
  expect(drowned.currentState.units.attacker.destroyed).toBe(true);
});
