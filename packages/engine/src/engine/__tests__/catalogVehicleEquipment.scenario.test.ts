/**
 * Vehicles and fighters fight with their supercharger and stealth armor.
 * MegaMek 48fcb2f64a1b Tank.java:1569-1576, 2794-2845; Entity.java:16526-16640;
 * TWGameManager.java:6618-6705; Aero.java:2030-2130; HeatResolver.java:1033.
 */
import type {
  IAttackDeclaredPayload,
  IPSRResolvedPayload,
} from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { createMotiveDamagedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { stealthArmorHeat } from '@/utils/gameplay/heat';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { computeEffectiveMP } from '@/utils/gameplay/motiveDamage';
import { hasWorkingSupercharger } from '@/utils/gameplay/movement/movementBoosterState';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { mayOrderStealthArmorSwitch } from '@/utils/gameplay/stealthArmorSwitch';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Tracked, cruise 4, supercharger. */
const HANSE = 'vehicles/Hanse MBT';
/** Support wheeled vehicle, cruise 10, supercharger. */
const TRIKE = 'vehicles/Death Trike';
const PIXIU = 'vehicles/Pixiu Heavy Tank';
const CHEETAH = 'aerospace/Cheetah OF-17';
const DRAKE = 'aerospace/Drake Medium Strike Fighter';

/** A battle in its Movement phase, the vehicle ten hexes from an Atlas. */
function drive(file: string) {
  const battle = catalogBattle(file, 10);
  const { session, load } = battle;
  const state = () => session.getSession().currentState;
  for (let i = 0; state().phase !== GamePhase.Movement; i++) {
    if (i > 10) throw new Error('No movement phase');
    session.advancePhase();
  }
  const unit = () => state().units.attacker;
  /** Turn one hexside and drive ahead, `mp` MP in all. */
  function run(
    mp: number,
    dice: readonly number[] = [],
    movementType = MovementType.Run,
  ) {
    const { position, facing } = unit();
    const heading = (facing + 1) % 6;
    const path = [position];
    while (path.length < mp)
      path.push(hexNeighbor(path[path.length - 1], heading));
    const from = session.getSession().events.length;
    load(dice);
    session.applyMovement(
      'attacker',
      path[path.length - 1],
      heading,
      movementType,
      path,
    );
    const events = session.getSession().events.slice(from);
    return {
      moved: events.some((e) => e.type === GameEventType.MovementDeclared),
      checks: events
        .filter((e) => e.type === GameEventType.PSRResolved)
        .map((e) => e.payload as IPSRResolvedPayload)
        .filter((p) => p.reasonCode === PSRTrigger.SuperchargerFailure)
        .map((p) => [(p.targetNumber ?? 0) - p.modifiers, p.roll, p.passed]),
    };
  }
  const motive = () => {
    const { combatState } = unit();
    if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
    return combatState.state.motive;
  };
  const arm = () =>
    session.activateMovementEnhancement('attacker', 'Supercharger');
  return { ...battle, unit, run, arm, motive };
}

describe("a Hanse MBT's supercharger", () => {
  it('doubles its cruise MP once ordered, after a check', () => {
    const plain = drive(HANSE);
    expect(plain.run(8).moved).toBe(false);

    const { run, arm } = drive(HANSE);
    arm();
    expect(run(9, [], MovementType.Sprint).moved).toBe(false);
    expect(run(8, [2, 2])).toEqual({ moved: true, checks: [[3, 4, true]] });
  });

  it('is destroyed by a failed check, and one hit on the table damages the drive', () => {
    const { run, arm, unit, motive } = drive(HANSE);
    arm();

    // Check 2, then 9 on the hits table: one hit.
    expect(run(8, [1, 1, 4, 5])).toEqual({
      moved: false,
      checks: [[3, 2, false]],
    });
    expect(hasWorkingSupercharger(unit())).toBe(false);
    expect(motive()).toMatchObject({
      engineHits: 0,
      steeringDamage: ['minor'],
    });
    expect(computeEffectiveMP(motive()).cruiseMP).toBe(4);
    expect(run(8).moved).toBe(false);
    expect(run(6)).toEqual({ moved: true, checks: [] });
  });

  it('takes a step up the motive ladder with each of three hits', () => {
    const { run, arm, motive } = drive(HANSE);
    arm();
    run(8, [1, 1, 6, 6]);

    expect(motive()).toMatchObject({
      engineHits: 0,
      immobilized: false,
      steeringDamage: ['minor', 'moderate', 'heavy'],
    });
    expect(computeEffectiveMP(motive()).cruiseMP).toBe(2);
  });

  it('takes the engine with a hit past heavy motive damage', () => {
    const { session, arm } = drive(HANSE);
    arm();
    const now = session.getSession();
    const hurt = appendEvent(
      now,
      createMotiveDamagedEvent({
        gameId: now.id,
        sequence: now.events.length,
        turn: now.currentState.turn,
        phase: GamePhase.Movement,
        unitId: 'attacker',
        severity: 'heavy',
        mpPenalty: 2,
      }),
    );
    const dice = [1, 1, 4, 5];
    const after = appendMovementBoosterChecks(
      hurt,
      {
        unit: hurt.currentState.units.attacker,
        capability: session.getMovementCapability('attacker') ?? undefined,
        movementType: MovementType.Run,
        mpUsed: 8,
        heatPenalty: 0,
      },
      () => () => dice.shift() ?? 3,
    ).session.currentState.units.attacker;

    expect(
      after.combatState?.kind === 'vehicle' && after.combatState.state.motive,
    ).toMatchObject({ engineHits: 1, immobilized: true });
  });

  it('does not stop a computer turn when its check fails', () => {
    const { session, arm, load, unit } = drive(HANSE);
    arm();
    load(Array<number>(400).fill(1));
    session.runAITurn(GameSide.Player, 'attacker');
    expect(unit().lockState).toBe('locked');
  });

  it('breaks without damage on a low roll on the hits table', () => {
    const { run, arm, unit, motive } = drive(HANSE);
    arm();
    run(8, [1, 1, 3, 4]);

    expect(hasWorkingSupercharger(unit())).toBe(false);
    expect(motive().steeringDamage).toBeUndefined();
  });
});

describe('a support vehicle with a supercharger', () => {
  it('takes 1 off its check roll', () => {
    const { run, arm } = drive(TRIKE);
    arm();
    expect(run(16, [1, 2, 3, 4])).toEqual({
      moved: false,
      checks: [[3, 3, false]],
    });
  });
});

/** The Atlas shoots `file` once and the turn's heat is taken. */
function shootStealth(file: string, distance: number) {
  const battle = catalogBattle(ATLAS, distance, file);
  const { session, attacker: atlas } = battle;
  const unit = () => session.getSession().currentState.units.target;
  const mayOrder = mayOrderStealthArmorSwitch(session.getSession(), 'target');
  const { turn } = session.getSession().currentState;
  const laser = atlas.weapons.find(({ name }) => name === 'Medium Laser');
  if (!laser) throw new Error('The Atlas has no Medium Laser');
  session.applyAttack('target', 'attacker', []);
  session.applyAttack('attacker', 'target', [laser.id]);
  battle.nextWeaponPhase();
  const events = session.getSession().events.filter((e) => e.turn === turn);
  const shot = events
    .filter((e) => e.type === GameEventType.AttackDeclared)
    .map((e) => e.payload as IAttackDeclaredPayload)
    .find((p) => p.attackerId === 'attacker');
  return {
    mayOrder,
    stealthToHit: shot?.modifiers.find((m) => m.name === 'Stealth Armor')
      ?.value,
    heat: stealthArmorHeat(unit()),
  };
}

describe('stealth armor beyond Meks', () => {
  it('hides a Pixiu Heavy Tank at medium range and costs it no heat', () => {
    expect(shootStealth(PIXIU, 6)).toEqual({
      mayOrder: true,
      stealthToHit: 1,
      heat: 0,
    });
  });

  it('hides a Cheetah fighter and heats it by 10', () => {
    expect(shootStealth(CHEETAH, 1)).toEqual({
      mayOrder: true,
      // One hex and altitude 4 make long range.
      stealthToHit: 2,
      heat: 10,
    });
  });

  it('costs a conventional fighter no heat', () => {
    expect(shootStealth(DRAKE, 1)).toEqual({
      mayOrder: true,
      stealthToHit: 2,
      heat: 0,
    });
  });
});
