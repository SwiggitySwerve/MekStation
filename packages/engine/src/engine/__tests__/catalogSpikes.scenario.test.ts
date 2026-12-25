import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
/**
 * Spikes: they soften a blow and hurt whoever struck them, add to the
 * wearer's charge, and break on 9 or more whenever their location is hit
 * (TWGameManager.java:16167-16185 and :16388-16450, TWDamageManager.java:3143-3146,
 * TWRulesPhysical.java:178-199, MegaMek 48fcb2f64a1b).
 */
import {
  GameEventType,
  MovementType,
  type IComponentDestroyedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { catalogBattle } from './catalogBattle';
import { closeQuarters, type MeleeBattle } from './meleeBattle';
import { runPhysicalAttackForUnit } from './runPhysicalAttackForUnit';
import { hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 20 tons; spikes in both arms, both side torsos and the head. */
const PORCUPINE = 'battlemechs/4-clan-invasion/standard/Porcupine PRC-1N';
/** Reflective armor, which a blow would hurt twice as much. */
const LEGIONNAIRE = 'battlemechs/5-civil-war/standard/Legionnaire LGN-2F';

/** Damage recorded from `from` on, as `[unit, location, damage]`. */
const damage = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload)
    .map((hit) => [hit.unitId, hit.location, hit.damage]);

const broken = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.ComponentDestroyed)
    .map(({ payload }) => payload as IComponentDestroyedPayload)
    .filter(({ componentName }) => componentName === 'Spikes')
    .map(({ unitId, location }) => [unitId, location]);

function ready(attacker = ATLAS): MeleeBattle {
  const battle = closeQuarters(attacker, PORCUPINE);
  for (const id of ['target', 'attacker']) {
    hasMoved(battle.session, id, MovementType.Stationary, 0);
  }
  battle.session.completePhysicalAttack('target');
  return battle;
}

/** The attacker's right arm punches; `dice` follow the attack roll. */
function punch(
  dice: readonly number[],
  attacker = ATLAS,
): readonly IGameEvent[] {
  const { session, load } = ready(attacker);
  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', 'punch', 'rightArm');
  load([6, 6, ...dice].flatMap((die) => [die, 3]));
  session.advancePhase();
  return session.getSession().events.slice(from);
}

describe('spikes', () => {
  it('take 4 off a punch, hit the arm for 2 and break on a 9', () => {
    // Location 2 is the left torso; then the break dice.
    const events = punch([2, 4, 5]);
    expect(damage(events).slice(0, 2)).toEqual([
      ['attacker', 'right_arm', 2],
      ['target', 'left_torso', 6],
    ]);
    expect(broken(events)).toEqual([['target', 'left_torso']]);
  });

  it('cost reflective armor their 2 points and no more', () => {
    const armor =
      ready(LEGIONNAIRE).session.getSession().currentState.units.attacker.armor
        .right_arm;
    const [spiked] = punch([2, 4, 4], LEGIONNAIRE)
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => payload as IDamageAppliedPayload);
    expect(spiked).toMatchObject({
      unitId: 'attacker',
      location: 'right_arm',
      armorRemaining: armor - 2,
    });
  });

  it('hold on an 8', () => {
    expect(broken(punch([2, 4, 4]))).toEqual([]);
  });

  it('change nothing where the location has none', () => {
    // Location 3 is the centre torso.
    const events = punch([3, 6, 6]);
    expect(damage(events)[0]).toEqual(['target', 'center_torso', 10]);
    expect(damage(events).some(([unit]) => unit === 'attacker')).toBe(false);
    expect(broken(events)).toEqual([]);
  });

  it('break under weapon fire too', () => {
    const { attacker, fire } = catalogBattle(ATLAS, 1, PORCUPINE);
    const laser = attacker.weapons.find((w) => w.name === 'Medium Laser');
    // Attack 12, location 4 + 4 (left torso); the break dice are both 5s.
    const { events } = fire([laser?.id ?? ''], [6, 6, 4, 4, 5, 5, 5]);
    expect(broken(events)).toContainEqual(['target', 'left_torso']);
  });

  it('cost a push 1 damage to each arm', () => {
    const { session, load } = ready();
    const from = session.getSession().events.length;
    session.applyPhysicalAttack('attacker', 'target', 'push');
    // The punch location rolled for the spikes: 2, the left torso.
    load([6, 6, 2].flatMap((die) => [die, 3]));
    session.advancePhase();
    const events = session.getSession().events.slice(from);
    expect(damage(events).slice(0, 2)).toEqual([
      ['attacker', 'left_arm', 1],
      ['attacker', 'right_arm', 1],
    ]);
  });

  it('add 2 damage a torso to the wearer’s charge', () => {
    const { session, attacker } = closeQuarters(PORCUPINE, ATLAS);
    hasMoved(session, 'attacker', MovementType.Run, 4);
    hasMoved(session, 'target', MovementType.Stationary, 0);
    const { units } = session.getSession().currentState;
    const charge = (manifest: typeof units.attacker.criticalSlotManifest) =>
      getEligiblePhysicalAttacks(
        { ...units.attacker, criticalSlotManifest: manifest },
        units.target,
        {
          attackerTonnage: attacker.tonnage ?? 0,
          attackerPilotingSkill: 5,
        },
      ).find((row) => row.attackType === 'charge')?.damage.targetDamage ?? 0;
    expect(charge(units.attacker.criticalSlotManifest) - charge({})).toBe(4);
  });

  it('show in the preview what reaches a spiked location', () => {
    const { session, attacker } = ready();
    hasMoved(session, 'attacker', MovementType.Run, 4);
    const { units } = session.getSession().currentState;
    const options = getEligiblePhysicalAttacks(units.attacker, units.target, {
      attackerTonnage: attacker.tonnage ?? 0,
      attackerPilotingSkill: 5,
    });
    const damageOf = (type: string) =>
      options.find((row) => row.attackType === type && !row.arms)?.damage;
    expect(damageOf('punch')?.damageOnSpikes).toBe(6);
    // No spikes on the legs.
    expect(damageOf('kick')?.damageOnSpikes).toBeUndefined();
    // Reduced a cluster at a time: 4 off each 5.
    for (const type of ['charge', 'dfa'])
      expect(damageOf(type)).toMatchObject({
        damageOnSpikes: 1,
        spikesPerCluster: 5,
      });
  });

  it('work the same in the simulator', () => {
    const { session } = ready();
    const live = session.getSession();
    const events: IGameEvent[] = [];
    runPhysicalAttackForUnit({
      currentState: live.currentState,
      unitId: 'attacker',
      botPlayer: new BotPlayer(new SeededRandom(1)),
      events,
      gameId: live.id,
      manifestsByUnit: new Map(
        Object.values(live.currentState.units).map((unit) => [
          unit.id,
          unit.criticalSlotManifest ?? {},
        ]),
      ),
      random: new SeededRandom(1),
      // All sixes: the head is struck and the spikes break.
      d6Roller: () => 6,
      grid: createRecoveredGridFromSession(live),
      attackTypes: ['punch'],
    });
    const [first, second] = damage(events);
    expect(first).toEqual(['attacker', expect.stringMatching(/_arm$/), 2]);
    expect(second).toEqual(['target', 'head', 6]);
    expect(broken(events)).toContainEqual(['target', 'head']);
  });
});
