/**
 * A RISC laser pulse module in the simulator: the computer's chooser may pick
 * Pulse, and that shot is the player's: -2 to hit, +2 heat and a module that
 * blows up on an attack roll of 2 (PulseLaserWeaponHandler.java:72-82). A
 * prototype Ultra is lost there as in a player's battle
 * (PrototypeCLUltraWeaponHandler.java:77-84).
 */
import type { IAIUnitState } from '@/simulation/ai/IAIPlayer';
import type {
  IAttackResolvedPayload,
  ICriticalHitResolvedPayload,
  IGameEvent,
} from '@/types/gameplay';

import { selectWeaponMode } from '@/simulation/ai/AIWeaponModeSelector';
import {
  buildScenario,
  makeClearGrid,
  runPhase,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackIndirectFire.test-helpers';
import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const TEMPLAR = 'battlemechs/6-dark-age/standard/Templar TLR1-ORISC';

const of = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((e) => e.type === type).map((e) => e.payload as T);

/** One Large Laser shot; `toHit` is what the computer weighs the shot at. */
function simulate(
  toHit: number,
  dice: number[],
  abilities: readonly string[] = [],
) {
  const battle = catalogBattle(TEMPLAR, 6);
  const laser = battle.attacker.weapons.find((w) => w.name === 'Large Laser')!;
  const unit = battle.session.getSession().currentState.units.attacker;
  class Choosing extends ScriptedAttackAI {
    override playAttackPhase(attacker: IAIUnitState) {
      const attack = super.playAttackPhase(attacker);
      const weapon = attacker.weapons.find((w) => w.id === laser.id);
      if (!attack || !weapon) return attack;
      const { modeId } = selectWeaponMode(
        weapon,
        {
          distance: 6,
          toHit,
          heatHeadroom: 99,
          ammoTurnsRemaining: Infinity,
        },
        true,
      );
      return {
        ...attack,
        payload: { ...attack.payload, weaponModes: { [laser.id]: modeId } },
      };
    }
  }
  const events = runPhase({
    ...buildScenario({
      includeSpotter: false,
      attackerWeapon: laser,
      attackerOverrides: {
        gunnery: 4,
        criticalSlotManifest: unit.criticalSlotManifest,
        componentDamage: unit.componentDamage,
        abilities,
        edgePointsRemaining: abilities.length,
      },
    }),
    grid: makeClearGrid(),
    botPlayer: new Choosing(laser.id),
    random: new SequenceRandom(dice),
  });
  const [shot] = of<IAttackResolvedPayload>(
    events,
    GameEventType.AttackResolved,
  );
  const blown = of<ICriticalHitResolvedPayload>(
    events,
    GameEventType.CriticalHitResolved,
  ).filter((crit) => crit.unitId === 'player-1');
  return { events, shot, blown };
}

describe('a RISC laser pulse module in the simulator', () => {
  it('pulses a hard shot, 2 easier and 2 hotter', () => {
    const standard = simulate(2, [3, 3]).shot;
    const pulse = simulate(8, [3, 3]).shot;

    expect(pulse.toHitNumber).toBe(standard.toHitNumber - 2);
    expect(pulse.heat).toBe(standard.heat! + 2);
  });

  it('blows the module up on a 2', () => {
    expect(simulate(8, [1, 1]).blown).toEqual([
      expect.objectContaining({ explosionDamage: 2 }),
    ]);
    expect(simulate(2, [1, 1]).blown).toEqual([]);
  });

  it('lets Edge roll the 2 again', () => {
    const run = simulate(8, [1, 1, 3, 4], ['edge_when_risc_fail']);

    expect(run.blown).toEqual([]);
    expect(of(run.events, GameEventType.WeaponJamChanged)).toEqual([
      expect.objectContaining({ roll: 7, edgePointsRemaining: 0 }),
    ]);
  });
});

describe('a Clan prototype Ultra in the simulator', () => {
  const ENFIELD = 'battlemechs/3-succession-wars/standard/Enfield END-6J-EC';

  function burst(dice: number[]) {
    const battle = catalogBattle(ENFIELD, 4);
    const gun = battle.attacker.weapons.find((w) => w.name === 'Ultra AC/10')!;
    const { ammoState } =
      battle.session.getSession().currentState.units.attacker;
    class Twice extends ScriptedAttackAI {
      override playAttackPhase(attacker: IAIUnitState) {
        const attack = super.playAttackPhase(attacker);
        return (
          attack && {
            ...attack,
            payload: {
              ...attack.payload,
              weaponModes: { [gun.id]: 'Burst2' },
            },
          }
        );
      }
    }
    const events = runPhase({
      ...buildScenario({
        includeSpotter: false,
        attackerWeapon: gun,
        attackerOverrides: { gunnery: 0, ammoState: { ...ammoState } },
      }),
      grid: makeClearGrid(),
      botPlayer: new Twice(gun.id),
      random: new SequenceRandom(dice),
    });
    const [shot] = of<IAttackResolvedPayload>(
      events,
      GameEventType.AttackResolved,
    );
    return { events, shot };
  }

  it('is jammed, and misses, on a 3 with two shots', () => {
    const { events, shot } = burst([1, 2]);

    expect(shot.hit).toBe(false);
    expect(of(events, GameEventType.WeaponJamChanged)).toEqual([
      expect.objectContaining({ jammed: true, roll: 3 }),
    ]);
  });
});
