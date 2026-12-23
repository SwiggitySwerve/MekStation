/**
 * Natural Aptitude: the pilot rolls three dice and keeps the best two, for
 * weapon attacks (Gunnery) and for piloting rolls and physical attacks
 * (Piloting). MegaMek 48fcb2f64a1b, Crew.java:1674-1701; Compute.java:3601-3605
 * for the odds. A charge, a death from above and a push roll two dice whatever
 * the pilot (TWGameManager.java:29572-29576).
 */
import type {
  IAttackResolvedPayload,
  IGameEvent,
  IPhysicalAttackResolvedPayload,
  IPSRResolvedPayload,
  IStartupAttemptPayload,
} from '@/types/gameplay';

import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { applyRunnerStartupAttempt } from '@/simulation/runner/phases/heatStartup';
import { createWeaponAttackManifestResolver } from '@/simulation/runner/phases/weaponAttackManifest';
import { GameEventType, GamePhase, PSRTrigger } from '@/types/gameplay';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { resolveFallPilotDamageAvoidance } from '@/utils/gameplay/fallMechanics';
import {
  createHeatGeneratedEvent,
  createPSRTriggeredEvent,
} from '@/utils/gameplay/gameEvents';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSR';
import { resolvePhysicalAttack } from '@/utils/gameplay/physicalAttacks/resolution';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit';
import {
  buildToHitForecast,
  getTwoD6HitProbability,
  weaponToForecastInput,
} from '@/utils/gameplay/toHit/forecast';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';
import { hasFallen, hasShutDown } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const CATAPULT = 'battlemechs/1-age-of-war/standard/Catapult CPLT-C1';
/** Carries an anti-missile system. */
const EXTERMINATOR = 'battlemechs/2-star-league/standard/Exterminator EXT-4C';
const gunner = { abilities: ['aptitude_gunnery'] };
const piloting = { abilities: ['aptitude_piloting'] };

function dice(values: readonly number[]) {
  const queue = [...values];
  return () => queue.shift() ?? 3;
}

/** Best two of three dice reach `target`: counted over all 216 rolls. */
function bestTwoOfThree(target: number): number {
  let hits = 0;
  for (let a = 1; a <= 6; a++)
    for (let b = 1; b <= 6; b++)
      for (let c = 1; c <= 6; c++)
        if (a + b + c - Math.min(a, b, c) >= target) hits++;
  return hits / 216;
}

const payload = <T>(events: readonly IGameEvent[], type: GameEventType): T =>
  events.find((event) => event.type === type)?.payload as T;

function laserBattle(attackerPilot: object) {
  const battle = catalogBattle(ATLAS, 3, undefined, [], { attackerPilot });
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  );
  if (!laser) throw new Error('No medium laser');
  return { battle, laser };
}

describe('Natural Aptitude: Gunnery', () => {
  const attack = (pilot: object) => {
    const { battle, laser } = laserBattle(pilot);
    const { events, diceDrawn } = battle.fire([laser.id], [1, 2, 6]);
    const { roll, hit } = payload<IAttackResolvedPayload>(
      events,
      GameEventType.AttackResolved,
    );
    return { roll, hit, diceDrawn };
  };

  it('keeps the best two of three dice on an attack roll', () => {
    expect(attack({})).toMatchObject({ roll: 3, hit: false });
    expect(attack(gunner)).toMatchObject({ roll: 8, hit: true });
    // Piloting aptitude does not aim.
    expect(attack(piloting)).toMatchObject({ roll: 3, hit: false });
  });

  it('keeps them in the simulator too', () => {
    const { battle, laser } = laserBattle(gunner);
    const live = battle.session.getSession();
    const { units } = live.currentState;
    const events: IGameEvent[] = [];
    const shooter = new BotPlayer(new SeededRandom(1));
    shooter.playAttackPhase = () => ({
      type: GameEventType.AttackDeclared,
      payload: {
        attackerId: 'attacker',
        targetId: 'target',
        weapons: [laser.id],
      },
    });
    runWeaponAttackForUnit({
      unitId: 'attacker',
      events,
      gameId: live.id,
      grid: createRecoveredGridFromSession(live),
      currentState: live.currentState,
      botPlayer: shooter,
      allAIUnits: [toAIUnitState(units.attacker, battle.attacker.weapons, 4)],
      d6Roller: dice([1, 2, 6]),
      weaponsByUnit: new Map([['attacker', battle.attacker.weapons]]),
      getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
    });
    expect(
      payload<IAttackResolvedPayload>(events, GameEventType.AttackResolved),
    ).toMatchObject({ roll: 8, hit: true });
  });

  // The attack is rolled early, while the system still picks its target.
  it('keeps them for missiles an anti-missile system may stop', () => {
    const missiles = (pilot: object) => {
      const battle = catalogBattle(CATAPULT, 7, EXTERMINATOR, [], {
        attackerPilot: pilot,
      });
      const rack = battle.attacker.weapons.find((w) => /LRM 15/.test(w.name));
      if (!rack) throw new Error('No LRM 15');
      const live = battle.session.getSession();
      const { units } = live.currentState;
      const simulated: IGameEvent[] = [];
      const shooter = new BotPlayer(new SeededRandom(1));
      shooter.playAttackPhase = () => ({
        type: GameEventType.AttackDeclared,
        payload: {
          attackerId: 'attacker',
          targetId: 'target',
          weapons: [rack.id],
        },
      });
      runWeaponAttackForUnit({
        unitId: 'attacker',
        events: simulated,
        gameId: live.id,
        grid: createRecoveredGridFromSession(live),
        currentState: live.currentState,
        botPlayer: shooter,
        allAIUnits: [
          toAIUnitState(units.attacker, battle.attacker.weapons, 4),
          toAIUnitState(units.target, battle.target.weapons, 4),
        ],
        d6Roller: dice([1, 2, 6]),
        weaponsByUnit: new Map([
          ['attacker', battle.attacker.weapons],
          ['target', battle.target.weapons],
        ]),
        getOrSeedManifest: createWeaponAttackManifestResolver(new Map()),
      });
      const played = battle.fire([rack.id], [1, 2, 6]).events;
      return [played, simulated].map(
        (events) =>
          payload<IAttackResolvedPayload>(events, GameEventType.AttackResolved)
            .roll,
      );
    };
    expect(missiles({})).toEqual([3, 3]);
    expect(missiles(gunner)).toEqual([8, 8]);
  });

  it('shows the player and the computer the better odds', () => {
    const odds = (pilot: object) => {
      const { battle, laser } = laserBattle(pilot);
      const { units } = battle.session.getSession().currentState;
      const [row] = buildToHitForecast(
        buildWeaponAttackAttackerToHitState(units.attacker, 4, laser),
        buildWeaponAttackTargetToHitState(units.target, false),
        [weaponToForecastInput(laser)],
        3,
      );
      const computer = estimateAIAttackToHit(
        toAIUnitState(units.attacker, battle.attacker.weapons, 4),
        toAIUnitState(units.target, battle.target.weapons, 4),
        { weapon: laser },
      );
      return { row, computer };
    };
    const plain = odds({});
    const better = odds(gunner);
    const target = better.row.finalToHit;

    expect(better.row.finalToHit).toBe(plain.row.finalToHit);
    expect(plain.row.hitProbability).toBe(getTwoD6HitProbability(target));
    expect(better.row.hitProbability).toBe(
      Math.round(bestTwoOfThree(target) * 100),
    );
    expect(better.computer.probability2d6).toBeCloseTo(
      bestTwoOfThree(better.computer.finalToHit),
      2,
    );
    expect(better.computer.probability2d6).toBeGreaterThan(
      plain.computer.probability2d6,
    );
  });
});

describe('Natural Aptitude: Piloting', () => {
  /** The roll the pilot makes after 20 damage. */
  function damagePsr(pilot: object) {
    const { session, attacker } = catalogBattle(ATLAS, 3, undefined, [], {
      attackerPilot: pilot,
    });
    recordEvent(session, (game, sequence) =>
      createPSRTriggeredEvent({
        gameId: game.id,
        sequence,
        turn: game.currentState.turn,
        phase: game.currentState.phase,
        unitId: attacker.id,
        reason: '20+ damage this phase',
        additionalModifier: 0,
        triggerSource: PSRTrigger.PhaseDamage20Plus,
        reasonCode: PSRTrigger.PhaseDamage20Plus,
      }),
    );
    const { events } = resolvePendingPSRs(
      session.getSession(),
      // A single die of these rolls takes two draws and keeps the first.
      diceRollerFromD6(dice([1, 3, 2, 3, 6, 3])),
    );
    return payload<IPSRResolvedPayload>(events, GameEventType.PSRResolved).roll;
  }

  it('keeps the best two of three dice on a piloting roll', () => {
    expect(damagePsr({})).toBe(3);
    expect(damagePsr(piloting)).toBe(8);
    expect(damagePsr(gunner)).toBe(3);
  });

  it('keeps them on the roll to stand up', () => {
    const stand = (pilot: object) => {
      const { session, attacker, load } = catalogBattle(
        ATLAS,
        3,
        undefined,
        [],
        { attackerPilot: pilot },
      );
      while (session.getSession().currentState.phase !== GamePhase.Movement) {
        session.advancePhase();
      }
      hasFallen(session, attacker.id);
      const from = session.getSession().events.length;
      load([1, 2, 6]);
      session.attemptStandUp(attacker.id);
      return payload<IPSRResolvedPayload>(
        session.getSession().events.slice(from),
        GameEventType.PSRResolved,
      ).roll;
    };
    expect(stand({})).toBe(3);
    expect(stand(piloting)).toBe(8);
  });

  it('keeps them on the roll to avoid a wound in a fall', () => {
    const fall = (abilities: string[]) =>
      resolveFallPilotDamageAvoidance(8, 1, dice([1, 2, 6]), abilities).roll;
    expect(fall([])).toBe(3);
    expect(fall(['aptitude_piloting'])).toBe(8);
  });

  it.each([
    ['punch', 8],
    ['kick', 8],
    ['hatchet', 8],
    ['charge', 3],
    ['dfa', 3],
    ['push', 3],
  ] as const)('rolls %s with a roll of %i', (attackType, expected) => {
    const result = resolvePhysicalAttack(
      {
        attackType,
        limb: 'rightArm',
        attackerTonnage: 100,
        pilotingSkill: 5,
        componentDamage: {
          engineHits: 0,
          gyroHits: 0,
          sensorHits: 0,
          lifeSupport: 0,
          cockpitHit: false,
          actuators: {},
          weaponsDestroyed: [],
          heatSinksDestroyed: 0,
          jumpJetsDestroyed: 0,
        },
        heat: 0,
        pilotAbilities: ['aptitude_piloting'],
        hexesMoved: 3,
        attackerRanThisTurn: true,
        attackerJumpedThisTurn: attackType === 'dfa',
      },
      dice([1, 2, 6]),
    );
    expect(result.restrictionReasonCode).toBeUndefined();
    expect(result.roll).toBe(expected);
  });

  it('keeps them in a player battle kick', () => {
    const kick = (pilot: object) => {
      const { session, load } = catalogBattle(ATLAS, 1, undefined, [], {
        attackerPilot: pilot,
      });
      while (
        session.getSession().currentState.phase !== GamePhase.PhysicalAttack
      ) {
        session.advancePhase();
      }
      const from = session.getSession().events.length;
      session.completePhysicalAttack('target');
      session.applyPhysicalAttack('attacker', 'target', 'kick', 'rightLeg');
      // A single die of a physical attack takes two draws and keeps one.
      load([1, 3, 1, 3, 6, 3]);
      session.advancePhase();
      return payload<IPhysicalAttackResolvedPayload>(
        session.getSession().events.slice(from),
        GameEventType.PhysicalAttackResolved,
      ).roll;
    };
    expect(kick({})).toBe(2);
    expect(kick(piloting)).toBe(7);
  });

  it('keeps them on the roll to restart a shut-down reactor', () => {
    const player = (pilot: object) => {
      const { session, attacker, load } = catalogBattle(
        ATLAS,
        3,
        undefined,
        [],
        { attackerPilot: pilot },
      );
      hasShutDown(session, attacker.id);
      recordEvent(session, ({ id, currentState: { turn, phase } }, sequence) =>
        createHeatGeneratedEvent({
          gameId: id,
          sequence,
          turn,
          phase,
          unitId: attacker.id,
          amount: 42,
          source: 'external',
          newTotal: 42,
        }),
      );
      while (session.getSession().currentState.phase !== GamePhase.Heat) {
        session.advancePhase();
      }
      const from = session.getSession().events.length;
      load([1, 2, 6]);
      session.advancePhase();
      return payload<IStartupAttemptPayload>(
        session.getSession().events.slice(from),
        GameEventType.StartupAttempt,
      ).roll;
    };
    const runner = (pilot: object) => {
      const { session, attacker } = catalogBattle(ATLAS, 3, undefined, [], {
        attackerPilot: pilot,
      });
      const unit = session.getSession().currentState.units[attacker.id];
      const events: IGameEvent[] = [];
      applyRunnerStartupAttempt({
        d6Roller: dice([1, 2, 6]),
        events,
        gameId: 'g',
        heat: 22,
        turn: 2,
        unit: { ...unit, shutdown: true },
        unitId: attacker.id,
      });
      return payload<IStartupAttemptPayload>(
        events,
        GameEventType.StartupAttempt,
      ).roll;
    };
    expect(runner({})).toBe(3);
    expect(runner(piloting)).toBe(8);
    expect(player({})).toBe(3);
    expect(player(piloting)).toBe(8);
  });

  it('keeps them on the roll a hit VTOL pilot makes to hold height', () => {
    const height = (targetPilot: object) => {
      const { session, attacker, fire } = catalogBattle(
        ATLAS,
        7,
        'vehicles/Cobra VTOL Transport (Fusion)',
        [],
        { targetPilot },
      );
      session.applyRuntimeMovementState('target', {
        source: 'altitude_control_action',
        vehicleAltitude: 3,
      });
      const laser = attacker.weapons.find((w) => /medium laser/i.test(w.name));
      if (!laser) throw new Error('No medium laser');
      // Attack, location 2, critical 10 (pilot), then the driving dice. A die
      // of the battle takes two draws and keeps the first.
      fire([laser.id], [6, 6, 1, 1, 5, 3, 5, 3, 3, 3, 3, 3, 4, 3]);
      const { combatState } = session.getSession().currentState.units.target;
      return combatState?.kind === 'vehicle'
        ? combatState.state.altitude
        : undefined;
    };
    // 3 + 3 misses the 7; the third die, a 4, makes it.
    expect(height({})).toBe(2);
    expect(height(piloting)).toBe(3);
  });
});
