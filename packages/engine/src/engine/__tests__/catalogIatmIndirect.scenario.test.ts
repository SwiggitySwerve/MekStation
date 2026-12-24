/**
 * An improved ATM over an obstacle (CLIATMWeapon.java:75,128-140, MegaMek
 * 48fcb2f64a1b): the player switches the launcher to Indirect, and that shot
 * has no lock, so it rolls on the cluster table and a miss spends its round
 * (CLIATMHandler.java:412-511).
 */
import type { IAIUnitState } from '@/simulation/ai/IAIPlayer';
import type { IDamageAppliedPayload, IGameEvent } from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { INERT_RESOURCE_PARAMETERS } from '@/simulation/ai/AITierRegistry';
import { AttackAI } from '@/simulation/ai/AttackAI';
import { planVolley } from '@/simulation/ai/BotPlayerVolley';
import { DEFAULT_BEHAVIOR } from '@/simulation/ai/types';
import {
  buildScenario,
  makeBlockedGrid,
  makeClearGrid,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import { GameEventType } from '@/types/gameplay';
import { resolveIndirectFire } from '@/utils/gameplay/indirectFire';
import {
  fireModeLabel,
  weaponFireModes,
} from '@/utils/gameplay/weaponAttackBuilder';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle } from './catalogBattle';

const KOSHI = 'battlemechs/5-civil-war/standard/Koshi Z';

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((e) => e.type === type).map((e) => e.payload as T);

const damage = (events: readonly IGameEvent[]) =>
  of<IDamageAppliedPayload>(events, GameEventType.DamageApplied).reduce(
    (sum, hit) => sum + hit.damage,
    0,
  );

function fire(
  dice: readonly number[],
  shot: { woods?: boolean; mode?: WeaponFireMode } = {},
) {
  const battle = catalogBattle(KOSHI, 8, undefined, [], {
    friend: 'battlemechs/2-star-league/standard/Atlas AS7-D',
    woods: shot.woods
      ? [
          { q: -2, r: 1 },
          { q: -2, r: 2 },
        ]
      : [],
  });
  battle.nextWeaponPhase();
  const launcher = battle.attacker.weapons.find((w) => /iatm/i.test(w.name))!;
  const { events } = battle.fire(
    [launcher.id],
    dice,
    shot.mode && { [launcher.id]: shot.mode },
  );
  return {
    events,
    launcher,
    refused: of(events, GameEventType.AttackInvalid).length > 0,
    spent: of(events, GameEventType.AmmoConsumed).length,
  };
}

// An attack roll of 12, then a cluster roll of 3: one missile of three.
const ONE_MISSILE = [6, 6, 1, 2];
const MISS = [1, 1];

describe('iATM 3 indirect fire', () => {
  it('is offered to the player', () => {
    const { id, name } = fire(ONE_MISSILE).launcher;
    const modes = weaponFireModes(id, name);

    expect(modes).toEqual(['Direct', 'Indirect']);
    expect(modes.map((mode) => fireModeLabel(mode, id, name, modes))).toEqual(
      modes,
    );
  });

  it('rolls on the cluster table over the woods', () => {
    const shot = fire(ONE_MISSILE, { woods: true, mode: 'Indirect' });

    expect(shot.refused).toBe(false);
    expect(damage(shot.events)).toBe(2);
  });

  it('locks on with every missile in the open', () => {
    expect(damage(fire(ONE_MISSILE).events)).toBe(6);
  });

  it('spends its round on an indirect miss, not on a direct one', () => {
    expect(fire(MISS, { woods: true, mode: 'Indirect' }).spent).toBe(1);
    expect(fire(MISS).spent).toBe(0);
  });

  it('cannot fire over the woods without being told to', () => {
    expect(fire(ONE_MISSILE, { woods: true }).refused).toBe(true);
  });

  // Half the estimate of a lock on: the rack of 3 averages 2 missiles of 2.
  it.each([
    [true, 4],
    [false, 6],
  ])('is counted by the computer (over woods: %s)', (woods, expected) => {
    const battle = catalogBattle(KOSHI, 8, undefined, [], {
      friend: 'battlemechs/2-star-league/standard/Atlas AS7-D',
      woods: woods
        ? [
            { q: -2, r: 1 },
            { q: -2, r: 2 },
          ]
        : [],
    });
    battle.nextWeaponPhase();
    const { currentState, events, units } = battle.session.getSession();
    const { units: now } = currentState;
    const enemy = toAIUnitState(now.target, battle.target.weapons, 4);
    const shooter = withAttackSight(
      toAIUnitState(
        now.attacker,
        battle.attacker.weapons.filter((w) => /iatm/i.test(w.name)),
        4,
      ),
      [enemy],
      battle.session.getGrid(),
      { currentState, events, rosterUnits: units },
    );
    const { weapons } = planVolley(shooter, enemy, {
      attackAI: new AttackAI(),
      behavior: DEFAULT_BEHAVIOR,
      resource: INERT_RESOURCE_PARAMETERS,
    });

    // The Koshi carries two launchers.
    expect(weapons.map(({ damage }) => damage)).toEqual([expected, expected]);
  });

  it('does the same in the simulator', () => {
    const battle = catalogBattle(KOSHI, 8);
    const { ammoState } =
      battle.session.getSession().currentState.units.attacker;
    const launcher = battle.attacker.weapons.find((w) => /iatm/i.test(w.name))!;
    class Lobbing extends ScriptedAttackAI {
      override playAttackPhase(attacker: IAIUnitState) {
        const attack = super.playAttackPhase(attacker);
        return (
          attack && {
            ...attack,
            payload: { ...attack.payload, indirectWeaponIds: [launcher.id] },
          }
        );
      }
    }
    const run = (dice: number[]) =>
      runPhase({
        ...buildScenario({
          includeSpotter: true,
          attackerWeapon: launcher,
          attackerOverrides: { gunnery: 0, ammoState: { ...ammoState } },
        }),
        grid: makeBlockedGrid(),
        botPlayer: new Lobbing(launcher.id),
        random: new SequenceRandom(dice),
      });

    expect(damage(run(ONE_MISSILE))).toBe(2);
    expect(of(run([1, 1, 1, 1]), GameEventType.AmmoConsumed)).toHaveLength(1);
  });

  // Its ammunition is not Narc-capable (AmmoType.java createCLIATM3Ammo,
  // ComputeToHit.java:363-372).
  it('gets no indirect shot from a Narc pod', () => {
    const beacon = (weaponId: string, weaponName: string) =>
      resolveIndirectFire({
        attackerEntityId: 'attacker',
        attackerTeamId: 'player',
        attackerPosition: { q: 0, r: 5 },
        targetPosition: { q: 0, r: 0 },
        grid: makeClearGrid(),
        attackerHasLOS: false,
        weaponId,
        weaponName,
        spotterCandidates: [],
        targetNarcMarkedByTeam: true,
      }).permitted;

    expect(beacon('lrm-10', 'LRM 10')).toBe(true);
    expect(beacon('iatm-3', 'iATM 3')).toBe(false);
  });
});
