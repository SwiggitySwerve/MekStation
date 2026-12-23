import { applyPhysicalDamage } from '@/simulation/runner/phases/physicalAttackDamageApplication';
/**
 * Version-4 physical damage records every critical, pilot and destruction
 * outcome it rolls, in the physical phase, with the injected dice.
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  MovementType as Move,
  type ICriticalHitResolvedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IPilotHitPayload,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';

import {
  advancePhase,
  createGameSession,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockMovement,
  lockPhysicalAttack,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '../gameSessionPhysical';
import { appendDfaMissFallDamage } from '../gameSessionPhysicalFalls';
import { createDiceRoll } from '../hitLocation';
import { chooseFirstMover } from '../turnSequence';

const ctx = {
  attackerTonnage: 50,
  pilotingSkill: 5,
  targetMovementComplete: true,
  hexesMoved: 3,
};
const bare = {
  head: 0,
  center_torso: 0,
  left_torso: 0,
  right_torso: 0,
  left_arm: 0,
  right_arm: 0,
  left_leg: 0,
  right_leg: 0,
};

function cold(session: IGameSession): IGameSession {
  const restored = hydrateGameSessionFromEvents(
    session.id,
    JSON.parse(JSON.stringify(session.events)),
  );
  expect(restored.currentState).toEqual(session.currentState);
  return restored;
}

/** A scripted die stream; every die the engine draws is counted. */
function script(values: readonly number[]) {
  const d6 = jest.fn((): number => {
    const value = values[d6.mock.calls.length - 1];
    if (value === undefined) throw new Error('unscripted die');
    return value;
  });
  return d6;
}

/** Both units moved; the physical window opens with `bareId` stripped of front armor. */
function physicalWindow(
  bareId: 'p' | 'o',
  overrides: Partial<IGameUnit> = {},
  attackerMove: Move = Move.Walk,
): IGameSession {
  const units = ['p', 'o'].map((id) =>
    turnUnit(id, {
      pilotSpas: ['street_fighter'],
      ...(id === bareId ? { armorByLocation: bare } : {}),
      ...(id === 'o' ? overrides : {}),
    }),
  );
  const config = {
    mapRadius: 8,
    turnLimit: 10,
    optionalRules: [],
    victoryConditions: ['elimination'],
    seed: 12,
  };
  const started = startGame(
    createGameSession(config, units, { id: 'crits', sequencedTurns: true }),
    Side.Player,
  );
  let s = advancePhase(
    chooseFirstMover(
      rollInitiative(started, undefined, () => 4),
      Side.Player,
      Side.Player,
    ),
  );
  for (const { id } of units) {
    s = declareMovement(
      s,
      id,
      s.currentState.units[id].position,
      { q: 0, r: id === 'p' ? 0 : -1 },
      id === 'p' ? Facing.North : Facing.South,
      id === 'p' ? attackerMove : Move.Walk,
      3,
      1,
    );
    s = lockMovement(s, id);
  }
  s = advancePhase(s);
  expect(s.currentState.phase).toBe(Phase.PhysicalAttack);
  return s;
}

/** p punches the bare o; the die stream starts at the to-hit roll. */
function punch(dice: readonly number[], overrides: Partial<IGameUnit> = {}) {
  const window = physicalWindow('o', overrides);
  const before = lockPhysicalAttack(
    lockPhysicalAttack(
      declarePhysicalAttack(window, 'p', 'o', 'punch', ctx),
      'p',
    ),
    'o',
  );
  const d6 = script(dice);
  const after = resolveAllPhysicalAttacks(
    before,
    new Map([
      ['p', ctx],
      ['o', ctx],
    ]),
    () => {
      const die = d6();
      return createDiceRoll(die, die);
    },
  );
  return { d6, after, added: after.events.slice(before.events.length) };
}

const ofType = (events: readonly IGameEvent[], type: Event) =>
  events.filter((event) => event.type === type);
const resolvedCriticals = (events: readonly IGameEvent[]) =>
  ofType(events, Event.CriticalHitResolved).map(
    (event) => event.payload as ICriticalHitResolvedPayload,
  );

// To-hit 4+4, punch location 3 = center torso, which takes 5 internal damage.
const CT_PUNCH = [4, 4, 3];

describe('version-4 physical critical determinations', () => {
  it('records each critical from an internal-structure breach once, in the physical phase', () => {
    // Trigger 6+6 = three criticals; slots (1,1) engine, (1,4) gyro, (2,1) gyro.
    const { d6, after, added } = punch([...CT_PUNCH, 6, 6, 1, 1, 1, 4, 2, 1]);

    expect(d6).toHaveBeenCalledTimes(11);
    expect(
      resolvedCriticals(added).map((critical) => [
        critical.location,
        critical.componentType,
      ]),
    ).toEqual([
      ['center_torso', 'engine'],
      ['center_torso', 'gyro'],
      ['center_torso', 'gyro'],
    ]);
    const critical = ofType(added, Event.CriticalHit);
    expect(critical).toHaveLength(3);
    expect(
      critical.every(
        (event) =>
          (event.payload as { sourceUnitId: string }).sourceUnitId === 'p',
      ),
    ).toBe(true);
    const outcomeEvents = added.filter(
      (event) => event.type !== Event.PhysicalAttackResolved,
    );
    expect(
      outcomeEvents.every((event) => event.phase === Phase.PhysicalAttack),
    ).toBe(true);
    const restored = cold(after);
    expect(restored.currentState.units.o.componentDamage).toMatchObject({
      engineHits: 1,
      gyroHits: 2,
    });
    expect(restored.currentState.units.o.destroyed).toBe(false);
  });

  it('draws one trigger roll and records nothing when it fails', () => {
    const { d6, after, added } = punch([...CT_PUNCH, 1, 1]);

    expect(d6).toHaveBeenCalledTimes(5);
    expect(ofType(added, Event.CriticalHit)).toHaveLength(0);
    expect(ofType(added, Event.CriticalHitResolved)).toHaveLength(0);
    expect(cold(after).currentState.units.o.componentDamage?.engineHits).toBe(
      0,
    );
  });

  it('rolls no critical when armor absorbs the punch', () => {
    const window = physicalWindow('p');
    const before = lockPhysicalAttack(
      lockPhysicalAttack(
        declarePhysicalAttack(window, 'p', 'o', 'punch', ctx),
        'p',
      ),
      'o',
    );
    const d6 = script([...CT_PUNCH]);
    const after = resolveAllPhysicalAttacks(
      before,
      new Map([
        ['p', ctx],
        ['o', ctx],
      ]),
      () => {
        const die = d6();
        return createDiceRoll(die, die);
      },
    );
    expect(d6).toHaveBeenCalledTimes(3);
    expect(ofType(after.events, Event.CriticalHitResolved)).toHaveLength(0);
    cold(after);
  });

  it('destroys the unit only after the engine criticals that justify it', () => {
    // Three criticals on engine slots 0, 1 and 2.
    const { d6, after, added } = punch([...CT_PUNCH, 6, 6, 1, 1, 1, 2, 1, 3]);

    expect(d6).toHaveBeenCalledTimes(11);
    const destroyed = ofType(added, Event.UnitDestroyed);
    expect(destroyed).toHaveLength(1);
    expect(destroyed[0].phase).toBe(Phase.PhysicalAttack);
    const destroyedAt = added.indexOf(destroyed[0]);
    expect(
      resolvedCriticals(added.slice(0, destroyedAt)).filter(
        (critical) => critical.componentType === 'engine',
      ),
    ).toHaveLength(3);
    const restored = cold(after);
    expect(restored.currentState.units.o.componentDamage?.engineHits).toBe(3);
    expect(restored.currentState.units.o.destroyed).toBe(true);
  });

  it('sets off ammunition that a critical hits, as the simulation runner does', () => {
    const magazine: Partial<IGameUnit> = {
      ammoConstruction: [
        {
          binId: 'bin',
          weaponType: 'LRM 10',
          location: 'center_torso',
          maxRounds: 2,
          damagePerRound: 1,
          isExplosive: true,
        },
      ],
      criticalSlotManifest: {
        center_torso: [
          {
            slotIndex: 0,
            componentType: 'ammo',
            componentName: 'LRM 10 Ammo',
            ammoBinId: 'bin',
            destroyed: false,
          },
        ],
      },
    };
    // One critical on the only slot; the blast scores none of its own; the
    // pilot stays awake through both wounds.
    const blast = [4, 4, 1, 1, 1, 1, 6, 6, 6, 6];
    const { d6, after, added } = punch([...CT_PUNCH, ...blast], magazine);

    expect(d6).toHaveBeenCalledTimes(CT_PUNCH.length + blast.length);
    expect(ofType(added, Event.AmmoExplosion)).toMatchObject([
      {
        phase: Phase.PhysicalAttack,
        payload: { unitId: 'o', location: 'center_torso', damage: 2 },
      },
    ]);
    const { o } = cold(after).currentState.units;
    // Five points from the punch, two from the bin.
    expect(o.structure.center_torso).toBe(9);
    expect(o.pilotWounds).toBe(2);

    const { currentState: state } = physicalWindow('o', magazine);
    const events: IGameEvent[] = [];
    const runner = applyPhysicalDamage({
      state,
      events,
      gameId: state.gameId,
      unitId: 'o',
      sourceUnitId: 'p',
      hitLocation: 'center_torso',
      damage: 5,
      d6Roller: script(blast),
      manifestsByUnit: new Map([['o', state.units.o.criticalSlotManifest!]]),
    }).units.o;
    expect(ofType(events, Event.AmmoExplosion)).toMatchObject([
      {
        phase: Phase.PhysicalAttack,
        payload: { unitId: 'o', location: 'center_torso', damage: 2 },
      },
    ]);
    expect(runner.structure.center_torso).toBe(o.structure.center_torso);
    expect(runner.pilotWounds).toBe(2);
    expect(runner.ammoState?.bin.remainingRounds).toBe(0);
  });

  it('records one destruction when a physical critical blows the unit up', () => {
    const { currentState: state } = physicalWindow('o', {
      ammoConstruction: [
        {
          binId: 'bin',
          weaponType: 'LRM 10',
          location: 'center_torso',
          maxRounds: 12,
          damagePerRound: 10,
          isExplosive: true,
        },
      ],
    });
    const events: IGameEvent[] = [];
    const manifest = {
      center_torso: [
        {
          slotIndex: 0,
          componentType: 'ammo' as const,
          componentName: 'LRM 10 Ammo',
          ammoBinId: 'bin',
          destroyed: false,
        },
      ],
    };
    const unit = applyPhysicalDamage({
      state,
      events,
      gameId: state.gameId,
      unitId: 'o',
      sourceUnitId: 'p',
      hitLocation: 'center_torso',
      damage: 5,
      d6Roller: script([4, 4, 1, 1, 6, 6, 6, 6]),
      manifestsByUnit: new Map([['o', manifest]]),
    }).units.o;
    expect(unit.destroyed).toBe(true);
    expect(ofType(events, Event.UnitDestroyed)).toMatchObject([
      { payload: { unitId: 'o', cause: 'ammo_explosion' } },
    ]);
  });

  it('records VDNI feedback rolled by the damage pipeline before the critical determination', () => {
    // Feedback 5+5 wounds, consciousness 6+6 passes, critical trigger 1+1 fails.
    const { d6, after, added } = punch([...CT_PUNCH, 5, 5, 6, 6, 1, 1], {
      abilities: ['vdni'],
    });

    expect(d6).toHaveBeenCalledTimes(9);
    const pilotHits = ofType(added, Event.PilotHit);
    expect(pilotHits).toHaveLength(1);
    expect(pilotHits[0].phase).toBe(Phase.PhysicalAttack);
    expect(pilotHits[0].payload as IPilotHitPayload).toMatchObject({
      unitId: 'o',
      wounds: 1,
      totalWounds: 1,
      source: 'neural_feedback',
    });
    expect(cold(after).currentState.units.o.pilotWounds).toBe(1);
  });

  it('applies DFA-miss fall criticals to the attacker with the injected dice', () => {
    const s = physicalWindow('p', {}, Move.Jump);
    // Locations (1,1) rear CT, (2,3) right leg, (4,5) left leg; the rear
    // location roll of 2 checks for a through-armor critical, 1+1 fails;
    // right-leg trigger 5+4 = one critical on slot pair (1,1); left-leg
    // trigger 1+1 fails; pilot-damage avoidance 6+6.
    const d6 = script([1, 1, 2, 3, 4, 5, 1, 1, 5, 4, 1, 1, 1, 1, 6, 6]);
    const after = appendDfaMissFallDamage(s, {
      attackerId: 'p',
      attackerTonnage: 50,
      attackerPilotingSkill: 5,
      d6Roller: d6,
    });
    const added = after.events.slice(s.events.length);

    expect(d6).toHaveBeenCalledTimes(16);
    expect(
      resolvedCriticals(added).map((critical) => [
        critical.unitId,
        critical.location,
      ]),
    ).toEqual([['p', 'right_leg']]);
    expect(added.every((event) => event.phase === Phase.PhysicalAttack)).toBe(
      true,
    );
    expect(ofType(added, Event.UnitFell)).toHaveLength(1);
    cold(after);
  });
});
