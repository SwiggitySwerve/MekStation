/**
 * A unit does not both shoot and charge, or shoot and make a jump attack, in
 * one turn (MegaMek Entity.isEligibleForFiring).
 */
import type { IAIUnitState } from '@/simulation/ai/types';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  MovementType as Move,
  RangeBracket,
  type IAttackInvalidPayload,
  type IGameSession,
  type IWeaponAttack,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';

import {
  advancePhase,
  createGameSession,
  declareAttack,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockAttack,
  lockMovement,
  lockPhysicalAttack,
  requestSpot,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import { declarePhysicalAttack } from '../gameSessionPhysical';
import { getEligiblePhysicalAttacks } from '../physicalAttacks';
import { chooseFirstMover } from '../turnSequence';

const ctx = {
  attackerTonnage: 50,
  pilotingSkill: 5,
  targetMovementComplete: true,
  hexesMoved: 3,
};
const laser = {
  weaponId: 'medium-laser-1',
  weaponName: 'Medium Laser',
  damage: 5,
  heat: 3,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
} as unknown as IWeaponAttack;

function cold(s: IGameSession) {
  const restored = hydrateGameSessionFromEvents(
    s.id,
    JSON.parse(JSON.stringify(s.events)),
  );
  expect(restored.currentState).toEqual(s.currentState);
  return restored;
}

/** Unit p ends beside unit o after `type`; the session stands where moving left it. */
function moved(type: Move, sequencedTurns: boolean, spas: string[] = []) {
  const units = ['p', 'o'].map((id) =>
    turnUnit(id, { pilotSpas: id === 'p' ? spas : [] }),
  );
  const config = {
    mapRadius: 8,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
  const session = startGame(
    createGameSession(config, units, { id: 'charge', sequencedTurns }),
    Side.Player,
  );
  const rolled = rollInitiative(session, undefined, () => 4);
  let s = advancePhase(
    sequencedTurns
      ? chooseFirstMover(rolled, Side.Player, Side.Player)
      : rolled,
  );
  for (const { id } of units) {
    const actor = s.currentState.units[id];
    s = declareMovement(
      s,
      id,
      actor.position,
      { q: 0, r: id === 'p' ? 0 : -1 },
      id === 'p' ? Facing.North : Facing.South,
      id === 'p' ? type : Move.Walk,
      3,
      1,
    );
    s = lockMovement(s, id);
  }
  return advancePhase(s);
}

const shoot = (s: IGameSession) =>
  declareAttack(s, 'p', 'o', [laser], 1, RangeBracket.Short);

function toShooting(s: IGameSession) {
  return advancePhase(lockPhysicalAttack(s, 'p'));
}

describe.each([
  [Move.Run, 'charge'],
  [Move.Jump, 'dfa'],
] as const)('a unit that declared %s -> %s', (type, kind) => {
  const charged = () =>
    toShooting(declarePhysicalAttack(moved(type, true), 'p', 'o', kind, ctx));

  it('is refused its weapons, and the log folds to the same state', () => {
    const s = cold(charged());
    expect(s.currentState.phase).toBe(Phase.WeaponAttack);
    const after = cold(shoot(s));
    const added = after.events.slice(s.events.length);
    expect(added.map((e) => e.type)).toEqual([Event.AttackInvalid]);
    expect((added[0].payload as IAttackInvalidPayload).reason).toBe(
      'AttackerCharging',
    );
  });

  it('cannot spot for indirect fire', () => {
    expect(() => requestSpot(charged(), 'p', 'o')).toThrow(/charg/i);
  });

  it('shoots again the next turn', () => {
    let s = charged();
    s = advancePhase(lockAttack(lockAttack(s, 'p'), 'o'));
    while (s.currentState.turn === 1) {
      if (s.currentState.phase === Phase.PhysicalAttack)
        s = lockPhysicalAttack(lockPhysicalAttack(s, 'o'), 'p');
      s = advancePhase(s);
    }
    expect(s.currentState.units.p.madeMovementAttackThisTurn).toBeFalsy();
  });
});

it('a Street Fighter punch before shooting leaves the weapons usable', () => {
  const s = toShooting(
    declarePhysicalAttack(
      moved(Move.Walk, true, ['street_fighter']),
      'p',
      'o',
      'punch',
      { ...ctx, pilotAbilities: ['street_fighter'] },
    ),
  );
  expect(shoot(s).events.at(-1)?.type).toBe(Event.AttackDeclared);
});

describe('where melee follows shooting', () => {
  /** p has moved; `fires` says whether it shot before the melee phase. */
  function melee(type: Move, fires: boolean) {
    let s = moved(type, false);
    expect(s.currentState.phase).toBe(Phase.WeaponAttack);
    if (fires) s = shoot(s);
    s = advancePhase(lockAttack(lockAttack(s, 'p'), 'o'));
    expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
    return s;
  }

  it.each([
    [Move.Run, 'charge'],
    [Move.Jump, 'dfa'],
  ] as const)('refuses %s -> %s to a unit that fired', (type, kind) => {
    const s = melee(type, true);
    const after = declarePhysicalAttack(s, 'p', 'o', kind, {
      ...ctx,
      attackerRanThisTurn: type === Move.Run,
    });
    const added = after.events.slice(s.events.length);
    expect(added.map((e) => e.type)).not.toContain(
      Event.PhysicalAttackDeclared,
    );
    expect(JSON.stringify(added)).toContain('AttackerFiredThisTurn');
  });

  it('allows the charge to a unit that held fire', () => {
    const s = melee(Move.Run, false);
    const after = declarePhysicalAttack(s, 'p', 'o', 'charge', {
      ...ctx,
      attackerRanThisTurn: true,
    });
    expect(after.events.at(-1)?.type).toBe(Event.PhysicalAttackDeclared);
  });

  it('gives the melee panel the reason', () => {
    const s = melee(Move.Run, true);
    const options = getEligiblePhysicalAttacks(
      s.currentState.units.p,
      s.currentState.units.o,
      {
        attackerTonnage: 50,
        attackerPilotingSkill: 5,
        attackerRanThisTurn: true,
        attackerFiredThisTurn: true,
        targetMovementComplete: true,
      },
      s.currentState,
    );
    const charge = options.find((option) => option.attackType === 'charge');
    expect(JSON.stringify(charge)).toContain('AttackerFiredThisTurn');
  });
});

describe('the computer before shooting', () => {
  const unit = (unitId: string, r: number, damage: number): IAIUnitState =>
    ({
      unitId,
      position: { q: 0, r },
      facing: r === 0 ? Facing.North : Facing.South,
      heat: 0,
      gunnery: 4,
      hexesMoved: 3,
      movementType: Move.Run,
      ammo: {},
      destroyed: false,
      weapons: [
        {
          id: 'gun',
          name: 'Gun',
          damage,
          heat: 1,
          minRange: 0,
          shortRange: 3,
          mediumRange: 6,
          longRange: 9,
          ammoPerTon: -1,
          destroyed: false,
        },
      ],
    }) as unknown as IAIUnitState;
  const behavior = {
    retreatThreshold: 0.5,
    retreatEdge: 'nearest',
    safeHeatThreshold: 13,
  } as const;

  // A 50-ton unit that moved three hexes charges for 10.
  const choose = (volleyDamage: number) => {
    const attacker = unit('p', 0, volleyDamage);
    return new BotPlayer(
      new SeededRandom(1),
      behavior as never,
    ).playPhysicalAttackPhase(attacker, [unit('o', -1, 1)], {
      attackerTonnage: 50,
      attackTypes: ['charge'],
      toHitFor: () => 6,
      shootingStillAhead: attacker.weapons,
    });
  };

  it('charges when that beats its volley', () => {
    expect(choose(2)?.payload.attackType).toBe('charge');
  });

  it('keeps its volley when that does more', () => {
    expect(choose(40)).toBeNull();
  });
});
