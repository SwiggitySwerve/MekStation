/**
 * Hand weapons in a battle between catalog units: who is offered the attack,
 * and how it lands (ClubAttackAction.java:141-540 and
 * TWGameManager.java:14277-14665, MegaMek 48fcb2f64a1b).
 */
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runPhysicalAttackForUnit } from '@/simulation/runner/phases/physicalAttackTurn';
import {
  GameEventType,
  MovementType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import {
  closeQuarters,
  computerAttacks,
  type MeleeBattle,
  declared,
} from './meleeBattle';
import { recordEvent } from './recordEvent';
import { hasFallen, hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 50 tons, hatchet in the left arm. */
const CENTURION =
  "battlemechs/3-succession-wars/standard/Centurion CN9-YLW 'Yen Lo Wang'";
/** 60 tons, sword in the right arm. */
const SPATHA = 'battlemechs/4-clan-invasion/standard/Spatha SP1-X';
/** 80 tons, mace in the left arm. */
const CUDGEL = 'battlemechs/4-clan-invasion/experimental/Cudgel CDG-1B';
/** 50 tons, flail in the right arm. */
const AQUAGLADIUS = 'battlemechs/4-clan-invasion/standard/Aquagladius AQS-3';
/** 30 tons, lance in the right arm. */
const MANTIS = 'battlemechs/4-clan-invasion/standard/Mantis MTS-L';
/** 75 tons, medium vibroblade in the left arm. */
const URAEUS = 'battlemechs/6-dark-age/experimental/Uraeus UAE-7R';
/** 35 tons, wrecking ball in the left arm. */
const DEMOLITION = 'battlemechs/1-age-of-war/advanced/DemolitionMech WI-DM';

const WEAPONS: readonly string[] = [
  'hatchet',
  'sword',
  'mace',
  'lance',
  'retractable-blade',
  'flail',
  'wrecking-ball',
];

/** Adjacent, neither having moved, the target's activation passed. */
function duel(attacker: string, target = ATLAS): MeleeBattle {
  const battle = closeQuarters(attacker, target);
  for (const id of ['target', 'attacker']) {
    hasMoved(battle.session, id, MovementType.Stationary, 0);
  }
  battle.session.completePhysicalAttack('target');
  return battle;
}

/** The weapon rows the player's panel is built from. */
function offered({ session, attacker }: MeleeBattle) {
  const { units } = session.getSession().currentState;
  return getEligiblePhysicalAttacks(units.attacker, units.target, {
    attackerTonnage: attacker.tonnage ?? 0,
    attackerPilotingSkill: 5,
    targetTonnage: 100,
  })
    .filter((option) => WEAPONS.includes(option.attackType))
    .map((option) => ({
      attack: `${option.attackType}:${option.limb}`,
      toHit: option.toHit.finalToHit,
      damage: option.damage.targetDamage,
      refused: option.restrictionsFailed,
    }));
}

/** Declare, then resolve on `dice` (every die after them is a 3). */
function strike(
  { session, load }: MeleeBattle,
  attackType: PhysicalAttackType,
  dice: readonly number[] = [],
  limb?: 'leftArm' | 'rightArm',
) {
  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', attackType, limb);
  // The battle takes the first face of each pair of dice.
  load(dice.flatMap((die) => [die, 3]));
  session.advancePhase();
  const events = session.getSession().events.slice(from);
  const payloads = <T>(type: GameEventType) =>
    events
      .filter((event: IGameEvent) => event.type === type)
      .map((event) => event.payload as T);
  return {
    declared: payloads<IPhysicalAttackDeclaredPayload>(
      GameEventType.PhysicalAttackDeclared,
    )[0],
    resolved: payloads<IPhysicalAttackResolvedPayload>(
      GameEventType.PhysicalAttackResolved,
    )[0],
    damage: payloads<IDamageAppliedPayload>(GameEventType.DamageApplied),
    psrs: payloads<IPSRTriggeredPayload>(GameEventType.PSRTriggered),
  };
}

/** Destroy the first slot of the attacker's named equipment. */
function destroySlot(battle: MeleeBattle, name: string): void {
  const { units } = battle.session.getSession().currentState;
  const [location, slot] = Object.entries(
    units.attacker.criticalSlotManifest ?? {},
  )
    .flatMap(([place, slots]) => slots.map((entry) => [place, entry] as const))
    .find(([, entry]) => entry.componentName === name)!;
  recordEvent(battle.session, (game, sequence) =>
    createCriticalHitResolvedEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      phase: game.currentState.phase,
      unitId: 'attacker',
      location,
      slotIndex: slot.slotIndex,
      componentType: slot.componentType,
      componentName: slot.componentName,
      effect: `${name} destroyed`,
      destroyed: true,
    }),
  );
}

describe('the player is offered the weapon the Mek carries', () => {
  it.each([
    // Piloting 5: hatchet -1, sword -2, mace +1, flail 0, lance +1, ball +1.
    ['a hatchet', CENTURION, 'hatchet:leftArm', 4, 10],
    ['a sword', SPATHA, 'sword:rightArm', 3, 7],
    ['a mace', CUDGEL, 'mace:leftArm', 6, 20],
    ['a flail', AQUAGLADIUS, 'flail:rightArm', 5, 9],
    ['a lance', MANTIS, 'lance:rightArm', 6, 6],
    ['an inactive vibroblade, a sword', URAEUS, 'sword:leftArm', 3, 9],
    ['a wrecking ball', DEMOLITION, 'wrecking-ball:leftArm', 6, 8],
  ])('%s', (_name, unit, attack, toHit, damage) => {
    expect(offered(duel(unit))).toEqual([
      { attack, toHit, damage, refused: [] },
    ]);
  });

  it('offers nothing to a Mek without one, and refuses its declaration', () => {
    const battle = duel(ATLAS);
    expect(offered(battle)).toEqual([]);
    expect(strike(battle, 'hatchet').declared).toBeUndefined();
  });

  it('refuses the arm that does not hold it', () => {
    const battle = duel(CENTURION);
    expect(strike(battle, 'hatchet', [], 'rightArm').declared).toBeUndefined();
  });

  it('refuses a weapon whose slot is destroyed', () => {
    const battle = duel(CENTURION);
    destroySlot(battle, 'Hatchet');
    expect(offered(battle)).toMatchObject([{ refused: ['WeaponDamaged'] }]);
    expect(strike(battle, 'hatchet').declared).toBeUndefined();
  });

  it('refuses a hatchet in an arm that was built without a hand', () => {
    const battle = duel(CENTURION);
    const { units } = battle.session.getSession().currentState;
    const { left_arm: leftArm, ...slots } =
      units.attacker.criticalSlotManifest!;
    const [row] = getEligiblePhysicalAttacks(
      {
        ...units.attacker,
        criticalSlotManifest: {
          ...slots,
          left_arm: leftArm.filter(
            (slot) => !slot.componentName.startsWith('Hand'),
          ),
        },
      },
      units.target,
      { attackerTonnage: 50, attackerPilotingSkill: 5 },
    ).filter((option) => option.attackType === 'hatchet');
    expect(row.restrictionsFailed).toEqual(['MissingActuator']);
  });
});

describe('a hand weapon that lands', () => {
  it('takes the holding arm when the order names none', () => {
    const { declared, resolved, damage } = strike(
      duel(CENTURION),
      'hatchet',
      [2, 2],
    );
    expect(declared).toMatchObject({ limb: 'leftArm', toHitNumber: 4 });
    expect(resolved).toMatchObject({ hit: true, damage: 10 });
    expect(damage).toHaveLength(1);
  });

  it('rolls on the full location table between level units', () => {
    // Attack 6 + 6, then location 6 + 1 = 7, the center torso.
    const { resolved } = strike(duel(CENTURION), 'hatchet', [6, 6, 6, 1]);
    expect(resolved.location).toBe('center_torso');
  });

  it('adds a lance point of internal damage on a penetration roll of 10', () => {
    // Attack 6 + 6, location 6 + 1, penetration 6 + 4.
    const { damage } = strike(duel(MANTIS), 'lance', [6, 6, 6, 1, 6, 4]);
    expect(damage).toMatchObject([
      { location: 'center_torso', damage: 6, armorRemaining: 41 },
      {
        location: 'center_torso',
        damage: 1,
        armorRemaining: 41,
        structureRemaining: 30,
      },
    ]);
  });
});

describe('a hand weapon that misses', () => {
  it('makes a mace wielder roll to stand, at +2', () => {
    const { resolved, psrs } = strike(duel(CUDGEL), 'mace', [1, 2]);
    expect(resolved).toMatchObject({ hit: false });
    expect(psrs).toMatchObject([{ unitId: 'attacker', additionalModifier: 2 }]);
  });

  it('leaves a sword wielder standing', () => {
    expect(strike(duel(SPATHA), 'sword', [1, 1]).psrs).toEqual([]);
  });

  it.each([
    ['flail', AQUAGLADIUS, 5],
    ['wrecking-ball', DEMOLITION, 4],
  ] as const)(
    'turns a %s on its wielder on a natural 2, for half its damage',
    (attackType, unit, half) => {
      const { resolved, damage, psrs } = strike(duel(unit), attackType, [1, 1]);
      expect(resolved).toMatchObject({ hit: false, roll: 2 });
      expect(damage).toMatchObject([{ unitId: 'attacker', damage: half }]);
      expect(psrs).toMatchObject([
        { unitId: 'attacker', additionalModifier: 0 },
      ]);
    },
  );
});

describe('where a hand weapon cannot reach', () => {
  it('cannot strike a prone target on level ground', () => {
    const battle = duel(CENTURION);
    hasFallen(battle.session, 'target');
    expect(offered(battle)).toMatchObject([
      { refused: ['TargetElevationNotInRange'] },
    ]);
  });

  it("cannot strike outside the holding arm's arc", () => {
    const battle = duel(CENTURION);
    const { units } = battle.session.getSession().currentState;
    const attacker = units.attacker;
    const refusedTurnedBy = (hexsides: number) => {
      const facing = (attacker.facing + hexsides) % 6;
      return getEligiblePhysicalAttacks(
        { ...attacker, facing, secondaryFacing: facing },
        units.target,
        { attackerTonnage: 50, attackerPilotingSkill: 5 },
      ).find((row) => row.attackType === 'hatchet')?.restrictionsFailed;
    };
    // Turned left the target is on the right flank; turned right, on the left.
    expect([refusedTurnedBy(4), refusedTurnedBy(2)]).toEqual([
      ['TargetNotInArc'],
      [],
    ]);
  });
});

describe('the computer player', () => {
  it('swings the mace in a battle and in the simulator', () => {
    const { choice, simulated } = computerAttacks(duel(CUDGEL));
    expect(choice).toMatchObject({ attackType: 'mace', limb: 'leftArm' });
    expect(simulated).toMatchObject([{ attackType: 'mace', toHitNumber: 6 }]);
  });
});

/** The simulator's turn for the attacker on `dice`, then 3s. */
function simulate(
  { session }: MeleeBattle,
  dice: readonly number[],
  manifestsByUnit?: Map<string, CriticalSlotManifest>,
) {
  const live = session.getSession();
  const events: IGameEvent[] = [];
  let next = 0;
  runPhysicalAttackForUnit({
    currentState: live.currentState,
    unitId: 'attacker',
    botPlayer: new BotPlayer(new SeededRandom(1)),
    events,
    gameId: live.id,
    random: new SeededRandom(1),
    d6Roller: () => dice[next++] ?? 3,
    grid: createRecoveredGridFromSession(live),
    manifestsByUnit,
  });
  return events;
}

const damageIn = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload);

describe('the simulator', () => {
  it('pierces with a lance as a battle does', () => {
    const events = simulate(duel(MANTIS), [6, 6, 6, 1, 6, 4]);
    expect(damageIn(events)).toMatchObject([
      { unitId: 'target', location: 'center_torso', damage: 6 },
      { unitId: 'target', damage: 1, structureRemaining: 30 },
    ]);
  });

  it('turns a wrecking ball on its wielder on a natural 2', () => {
    const events = simulate(duel(DEMOLITION), [1, 1, 6, 1]);
    expect(damageIn(events)).toMatchObject([{ unitId: 'attacker', damage: 4 }]);
  });

  it('does not swing a weapon this run has destroyed', () => {
    const battle = duel(CENTURION);
    const { units } = battle.session.getSession().currentState;
    const slots = units.attacker.criticalSlotManifest!;
    const broken = {
      ...slots,
      left_arm: slots.left_arm.map((slot) =>
        slot.componentName === 'Hatchet' ? { ...slot, destroyed: true } : slot,
      ),
    };
    const attacks = (manifest: CriticalSlotManifest) =>
      declared(simulate(battle, [], new Map([['attacker', manifest]])))[0]
        ?.attackType;
    expect(attacks(slots)).toBe('hatchet');
    expect(attacks(broken)).not.toBe('hatchet');
  });
});
