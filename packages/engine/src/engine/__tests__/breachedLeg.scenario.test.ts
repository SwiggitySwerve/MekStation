/**
 * A leg breached in a vacuum, without and with the Core house rule that it
 * counts as lost: Entity.isLocationBad (Entity.java:4757-4762) and
 * TWGameManager.breachLocation (TWGameManager.java:23800-23925), MegaMek
 * 48fcb2f64.
 */
import type {
  IGameEvent,
  IGameSession,
  IPSRResolvedPayload,
  IUnitFellPayload,
} from '@/types/gameplay';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { CORE_BREACHED_LEG } from '@/utils/gameplay/coreRules';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createDamageAppliedEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSRResolution';
import { deriveState } from '@/utils/gameplay/gameState';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import { withHullBreaches } from '@/utils/gameplay/hullBreach';
import { lostLocations } from '@/utils/gameplay/legDamage';
import {
  getMaxMP,
  resolveRuntimeMovementCapability,
} from '@/utils/gameplay/movement';
import { rollChainWhipSnare } from '@/utils/gameplay/physicalAttacks/chainWhip';
import { calculatePSRModifiers } from '@/utils/gameplay/pilotingSkillRolls';
import { groundUnder } from '@/utils/gameplay/pilotingSkillRolls/ground';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';
import { destroyedLegAndArmsStandBlock } from '@/utils/gameplay/standUpRules';

import { catalogBattle } from './catalogBattle';
import { duel } from './meleeBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SCORPION = 'battlemechs/1-age-of-war/standard/Scorpion SCP-1N';
const conditions = createEnvironmentalConditions({ atmosphere: 'vacuum' });

/** The target after a hit that left `armor` there, and the breach check. */
function hit(
  session: IGameSession,
  location: string,
  armor = 0,
  unitId = 'target',
): IGameSession {
  const from = session.events.length;
  return withHullBreaches(
    appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: from,
        turn: session.currentState.turn,
        phase: GamePhase.WeaponAttack,
        unitId,
        location,
        damage: 5,
        armorRemaining: armor,
        structureRemaining: 5,
        locationDestroyed: false,
      }),
    ),
    from,
    () => 5,
  );
}

function battle(
  rules: readonly string[],
  target = ATLAS,
  setting: Parameters<typeof catalogBattle>[4] = {},
) {
  const { session, attacker, fire } = catalogBattle(ATLAS, 3, target, rules, {
    conditions,
    ...setting,
  });
  return {
    session,
    log: session.getSession(),
    fire,
    weapons: attacker.weapons,
    capability: session.getMovementCapability('target')!,
  };
}

const ON = [CORE_BREACHED_LEG];
const unitOf = (session: IGameSession) => session.currentState.units.target;
const phaseEnd = (session: IGameSession) =>
  resolvePendingPSRs(session, () => createDiceRoll(3, 4));
const falls = (events: readonly IGameEvent[]) =>
  events.flatMap(({ type, payload }) =>
    type === GameEventType.UnitFell ? [payload as IUnitFellPayload] : [],
  );
const checks = (events: readonly IGameEvent[]) =>
  events.flatMap(({ type, payload }) =>
    type === GameEventType.PSRResolved ? [payload as IPSRResolvedPayload] : [],
  );

/** What the leg damage adds to a piloting roll. */
const legModifiers = (session: IGameSession) => {
  const unit = unitOf(session);
  const ground = { terrain: 'clear' } as unknown as Parameters<
    typeof groundUnder
  >[1];
  return calculatePSRModifiers({
    ...buildPsrUnitModifierInputs(unit, ground),
    psr: {
      entityId: unit.id,
      reason: 'test',
      additionalModifier: 0,
      triggerSource: 'test',
    } as Parameters<typeof calculatePSRModifiers>[0]['psr'],
    componentDamage: unit.componentDamage!,
    pilotWounds: 0,
  })
    .filter(({ source }) =>
      ['leg', 'actuator', 'quad'].includes(source as string),
    )
    .map(({ name, value }) => [name, value]);
};

describe('a breached leg', () => {
  it('costs its actuators and a roll for each under Total Warfare', () => {
    const { log } = battle([]);
    const after = hit(log, 'left_leg');
    expect(unitOf(after).pendingPSRs).toHaveLength(4);
    expect(lostLocations(unitOf(after))).toEqual([]);
    expect(legModifiers(after)).toEqual([
      ['Left leg: hip actuator destroyed', 2],
    ]);
    const rolled = checks(phaseEnd(after).events);
    expect(rolled).toHaveLength(4);
    expect(rolled.some(({ automaticFailure }) => automaticFailure)).toBe(false);
    expect(rolled.map(({ reason }) => reason)).not.toContain('Leg breached');
  });

  it('fells the unit without a roll under the house rule, once', () => {
    const { log } = battle(ON);
    const after = hit(log, 'left_leg');
    expect(unitOf(after).pendingPSRs ?? []).toEqual([]);

    const fallen = phaseEnd(after);
    expect(checks(fallen.events)).toMatchObject([
      { automaticFailure: true, reason: 'Leg breached', roll: 0 },
    ]);
    expect(falls(fallen.events)).toHaveLength(1);
    expect(unitOf(fallen).prone).toBe(true);
    expect(falls(phaseEnd(fallen).events)).toHaveLength(1);
    expect(
      deriveState(fallen.id, JSON.parse(JSON.stringify(fallen.events))).units
        .target,
    ).toEqual(unitOf(fallen));
  });

  it('stays on the unit, but moves and rolls as a lost one', () => {
    const { log, capability } = battle(ON);
    const after = hit(log, 'left_leg');
    const unit = unitOf(after);
    expect(unit.destroyedLocations).toEqual([]);
    expect(lostLocations(unit)).toEqual(['left_leg']);
    expect(legModifiers(after)).toEqual([['Left leg destroyed', 5]]);
    const mp = (type: MovementType) =>
      getMaxMP(resolveRuntimeMovementCapability(unit, capability)!, type);
    expect([mp(MovementType.Walk), mp(MovementType.Run)]).toEqual([1, 1]);
  });

  it('keeps it down when both arms are gone too', () => {
    const block = (rules: readonly string[]) =>
      destroyedLegAndArmsStandBlock(
        {
          ...unitOf(hit(battle(rules).log, 'left_leg')),
          destroyedLocations: ['left_arm', 'right_arm'],
        },
        UnitType.BATTLEMECH,
      );
    expect(block([])).toBeUndefined();
    expect(block(ON)).toMatch(/Cannot stand/);
  });

  it('is no lost leg while Edge or the armor holds', () => {
    const edge = battle(ON, ATLAS, {
      targetPilot: { abilities: ['edge_when_breach'], edgePointsRemaining: 1 },
    }).log;
    const faces = [5, 5, 1, 1];
    const from = edge.events.length;
    const struck = appendEvent(
      edge,
      createDamageAppliedEvent({
        gameId: edge.id,
        sequence: from,
        turn: edge.currentState.turn,
        phase: GamePhase.WeaponAttack,
        unitId: 'target',
        location: 'left_leg',
        damage: 5,
        armorRemaining: 20,
        structureRemaining: 5,
        locationDestroyed: false,
      }),
    );
    const held = withHullBreaches(struck, from, () => faces.shift() ?? 1);
    expect(held.events.at(-1)?.type).toBe(GameEventType.LocationBreached);
    expect(falls(phaseEnd(held).events)).toEqual([]);
  });

  it('does not count an arm, except as the front leg of four', () => {
    const biped = hit(battle(ON).log, 'left_torso');
    expect(lostLocations(unitOf(biped))).toEqual([]);
    expect(falls(phaseEnd(biped).events)).toEqual([]);

    // The breach of the side torso opens the front leg on that side.
    const quad = hit(battle(ON, SCORPION).log, 'left_torso');
    expect(lostLocations(unitOf(quad))).toEqual(['left_arm']);
    expect(legModifiers(quad)).toEqual([]);
    expect(checks(phaseEnd(quad).events)).toMatchObject([
      { automaticFailure: true, reason: 'Leg breached' },
    ]);
  });

  it('fells it again in a later turn only when the leg comes off', () => {
    const fallen = phaseEnd(hit(battle(ON).log, 'left_leg'));
    const { turn, phase } = fallen.currentState;
    const up = appendEvent(
      fallen,
      createUnitStoodEvent(
        fallen.id,
        fallen.events.length,
        turn,
        phase,
        'target',
        12,
        10,
      ),
    );
    expect(falls(phaseEnd(up).events)).toHaveLength(1);
    const off = appendEvent(
      up,
      createDamageAppliedEvent({
        gameId: up.id,
        sequence: up.events.length,
        turn,
        phase,
        unitId: 'target',
        location: 'left_leg',
        damage: 30,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
    expect(checks(phaseEnd(off).events).at(-1)).toMatchObject({
      reason: 'Leg destroyed',
    });
  });

  it('falls in a live battle, whose log replays to the same state', () => {
    const { session, fire, weapons } = battle(ON);
    const laser = weapons.find(({ name }) => /medium laser/i.test(name))!;
    // Hit, left leg, breach.
    const { events } = fire([laser.id], [6, 6, 4, 5, 6, 6]);
    expect(checks(events)).toMatchObject([{ reason: 'Leg breached' }]);
    expect(falls(events)).toHaveLength(1);
    const { id, events: log, currentState } = session.getSession();
    expect(
      deriveState(id, JSON.parse(JSON.stringify(log))).units.target,
    ).toEqual(currentState.units.target);
  });

  it('counts when a critical hit on HarJel opens the leg', () => {
    const { log } = battle(ON);
    const after = appendEvent(log, {
      ...createEventBase(
        log.id,
        log.events.length,
        GameEventType.CriticalHitResolved,
        log.currentState.turn,
        log.currentState.phase,
        'target',
      ),
      payload: {
        unitId: 'target',
        location: 'left_leg',
        slotIndex: 4,
        componentType: 'equipment',
        componentName: 'HarJel',
        effect: 'HarJel destroyed',
        destroyed: true,
        breached: true,
      },
    });
    expect(lostLocations(unitOf(after))).toEqual(['left_leg']);
    expect(checks(phaseEnd(after).events)).toMatchObject([
      { reason: 'Leg breached' },
    ]);
  });

  // Under Total Warfare its broken hip forbids the kick.
  it.each([
    [[], 'HipDestroyed'],
    [ON, 'LimbMissing'],
  ])('kicks no more, with the rules %j', (rules, refusal) => {
    const fight = duel(ATLAS, ATLAS, { conditions }, rules);
    const live = fight.session as unknown as { session: IGameSession };
    live.session = hit(live.session, 'left_leg', 0, 'attacker');
    fight.session.applyPhysicalAttack('attacker', 'target', 'kick', 'rightLeg');
    expect(live.session.events.at(-1)?.payload).toMatchObject({
      hit: false,
      location: refusal,
    });
  });
});

it('keeps a chain whip from snaring a breached leg only with the rule', () => {
  const snared = (rules: readonly string[], struck: 'left_leg' | 'right_leg') =>
    rollChainWhipSnare(
      { attackType: 'chain-whip' } as Parameters<typeof rollChainWhipSnare>[0],
      { hit: true, toHitNumber: 7, hitLocation: struck },
      unitOf(hit(battle(rules).log, 'left_leg')),
      () => 6,
    );
  expect(snared([], 'left_leg')).toBe(true);
  expect(snared(ON, 'left_leg')).toBe(false);
  expect(snared(ON, 'right_leg')).toBe(true);
});
