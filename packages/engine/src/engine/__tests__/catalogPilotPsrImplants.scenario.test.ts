/**
 * Enhanced imaging and VDNI in a player's battle and in the simulator: the -1
 * on piloting rolls (MegaMek 48fcb2f64 Mek.java:4147-4165) and the pilot damage
 * when internal structure is hit (TWDamageManager.java:424-550).
 */
import type { IGameEvent, IGameUnit } from '@/types/gameplay';

import { applyPhysicalDamage } from '@/simulation/runner/phases/physicalAttackDamageApplication';
import { GamePhase } from '@/types/gameplay';
import { AUTO_EJECT_OFF } from '@/utils/gameplay/autoEjectOff';
import { appendAmmoBinExplosionEvents } from '@/utils/gameplay/gameSessionAttackResolution.ammoExplosions';

import { catalogBattle } from './catalogBattle';
import {
  bare,
  damagePsrTarget,
  pilotHits,
  scriptedShot,
} from './catalogSupport.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** An Atlas with no armor on its centre torso, so a hit reaches structure. */
const bareChest = () => bare(ATLAS, 'CENTER_TORSO');

/** A weapon hit takes each die of its damage rolls from two draws. */
const drawn = (dice: readonly number[]) => dice.flatMap((die) => [die, die]);

/** One medium laser into the bare chest: hit, location 7. */
function chestHit(targetPilot: Partial<IGameUnit>) {
  const battle = catalogBattle(ATLAS, 3, bareChest(), [], { targetPilot });
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  );
  if (!laser) throw new Error('No medium laser');
  return { battle, laser, dice: [6, 6, 3, 4] };
}

function played(
  targetPilot: Partial<IGameUnit>,
  after: readonly number[] = [],
) {
  const { battle, laser, dice } = chestHit(targetPilot);
  const { events, diceDrawn } = battle.fire(
    [laser.id],
    [...dice, ...drawn(after)],
  );
  const wounds =
    battle.session.getSession().currentState.units.target.pilotWounds;
  return { events, diceDrawn, wounds };
}

const ei = { abilities: ['ei_implant'] };
const vdni = { abilities: ['vdni'] };

describe('Enhanced imaging feedback', () => {
  const plain = () => played({}, []);

  it('wounds the pilot when structure is hit and the roll is under 7', () => {
    const { events, wounds } = played(ei, [3, 3, 6, 6]);
    expect(pilotHits(events)).toEqual([
      expect.objectContaining({
        unitId: 'target',
        source: 'neural_feedback',
        wounds: 1,
        totalWounds: 1,
      }),
    ]);
    expect(wounds).toBe(1);
  });

  it('does nothing on 7 or more, after drawing the two dice', () => {
    const { events, diceDrawn, wounds } = played(ei, [3, 4]);
    expect(pilotHits(events)).toEqual([]);
    expect(wounds).toBe(0);
    expect(diceDrawn).toBe(plain().diceDrawn + 4);
  });

  it.each([
    ['a pain shunt', ['ei_implant', 'artificial_pain_shunt'], undefined],
    ['the interface switched off', ['ei_implant'], false],
  ])('draws no die with %s', (_name, abilities, neuralInterfaceActive) => {
    const result = played({ abilities, neuralInterfaceActive }, []);
    expect(pilotHits(result.events)).toEqual([]);
    expect(result.diceDrawn).toBe(plain().diceDrawn);
  });

  it('is not stopped by pain resistance or a buffered VDNI', () => {
    for (const other of ['pain_resistance', 'bvdni']) {
      const { wounds } = played(
        { abilities: ['ei_implant', other] },
        [1, 1, 6, 6],
      );
      expect(wounds).toBe(1);
    }
  });

  it('rolls after VDNI feedback when the pilot has both', () => {
    // VDNI 8 wounds, consciousness 12, EI 2 wounds, consciousness 12.
    const { events, wounds } = played(
      { abilities: ['vdni', 'ei_implant'] },
      [4, 4, 6, 6, 1, 1, 6, 6],
    );
    expect(pilotHits(events).map((hit) => hit.totalWounds)).toEqual([1, 2]);
    expect(wounds).toBe(2);
  });

  it('records VDNI feedback from a weapon hit', () => {
    const { events, wounds } = played(vdni, [4, 4, 6, 6]);
    expect(pilotHits(events)).toEqual([
      expect.objectContaining({ source: 'neural_feedback', totalWounds: 1 }),
    ]);
    expect(wounds).toBe(1);
  });

  it('rolls for an ammunition explosion too', () => {
    const { session, target } = catalogBattle(
      ATLAS,
      3,
      undefined,
      // An automatic seat takes the pilot out before the damage.
      [AUTO_EJECT_OFF],
      { targetPilot: ei },
    );
    const game = session.getSession();
    const bin = Object.values(
      game.currentState.units[target.id].ammoState ?? {},
    )[0];
    const { events } = appendAmmoBinExplosionEvents({
      session: game,
      unitId: target.id,
      bin: { ...bin, damagePerRound: 1, remainingRounds: 1 },
      source: 'HeatInduced',
      phase: GamePhase.Heat,
      d6Roller: () => 3,
    });
    expect(pilotHits(events).map((hit) => hit.source)).toContain(
      'neural_feedback',
    );
  });

  it('wounds in the simulator too', () => {
    const { battle, laser, dice } = chestHit(ei);
    // The simulator rolls the critical first: no critical, then feedback.
    const queue = [...dice, 1, 1, 3, 3, 6, 6];
    const { events } = scriptedShot(battle, laser.id, queue);
    expect(pilotHits(events)).toEqual([
      expect.objectContaining({ source: 'neural_feedback', totalWounds: 1 }),
    ]);
  });

  it('wounds from a physical blow in the simulator', () => {
    const { battle } = chestHit(ei);
    const events: IGameEvent[] = [];
    const after = applyPhysicalDamage({
      state: battle.session.getSession().currentState,
      events,
      gameId: 'sim',
      unitId: 'target',
      hitLocation: 'center_torso',
      damage: 5,
      // No critical, then feedback and consciousness.
      d6Roller: (() => {
        const queue = [1, 1, 3, 3, 6, 6];
        return () => queue.shift() ?? 3;
      })(),
    });
    expect(pilotHits(events)).toEqual([
      expect.objectContaining({ source: 'neural_feedback', totalWounds: 1 }),
    ]);
    expect(after.units.target.pilotWounds).toBe(1);
  });
});

describe('Enhanced imaging on piloting rolls', () => {
  const damageTarget = (targetPilot: Partial<IGameUnit>) =>
    damagePsrTarget(catalogBattle(ATLAS, 3, undefined, [], { targetPilot }));

  it('takes 1 off, and stacks with Prototype DNI', () => {
    const plain = damageTarget({}) as number;
    expect(damageTarget(ei)).toBe(plain - 1);
    expect(damageTarget({ abilities: ['ei_implant', 'proto_dni'] })).toBe(
      plain - 4,
    );
    expect(damageTarget({ ...ei, neuralInterfaceActive: false })).toBe(plain);
  });
});
