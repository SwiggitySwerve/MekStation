/**
 * Native ProtoMech hit resolution against pinned MegaMek
 * (`goalPins.megamek` 48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * `ProtoMek.java:661-757`, `TWDamageManager.java:318-329,577-751`,
 * `TWGameManager.java:21110-21356,23315-23479`.
 */
import {
  GameEventType,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameState,
  type IGameUnit,
  type IPilotHitPayload,
  type ITransferDamagePayload,
  type IUnitGameState,
  GamePhase,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import type { INativeAttackHit } from '../nativeAttackHitEvents';
import type { IProtoMechCombatState } from '../protomech/state';

import {
  buildProtoMechLiveState,
  emitProtoMechAttackHit,
} from '../gameSessionProtoMechAttackResolution';
import {
  POSITION,
  baseGameUnit,
} from '../gameState/__tests__/initialization.combatState.fixtures';
import { applyEvent } from '../gameState/eventDispatch';
import {
  DEFAULT_COMPONENT_DAMAGE,
  createInitialGameState,
  createInitialUnitState,
} from '../gameState/initialization';
import { createDiceRoll } from '../hitLocation';

const BIPED_INIT = {
  chassisType: ProtoChassis.BIPED,
  hasMainGun: false,
  armorByLocation: {
    [ProtoLocation.HEAD]: 2,
    [ProtoLocation.TORSO]: 6,
    [ProtoLocation.LEFT_ARM]: 2,
    [ProtoLocation.RIGHT_ARM]: 2,
    [ProtoLocation.LEGS]: 4,
  },
  structureByLocation: {
    [ProtoLocation.HEAD]: 2,
    [ProtoLocation.TORSO]: 5,
    [ProtoLocation.LEFT_ARM]: 2,
    [ProtoLocation.RIGHT_ARM]: 2,
    [ProtoLocation.LEGS]: 3,
  },
} as const;

function protoUnitState(
  init: NonNullable<IGameUnit['protoMechInit']> = BIPED_INIT,
): IUnitGameState {
  return createInitialUnitState(
    baseGameUnit({
      id: 'target',
      unitType: UnitType.PROTOMECH,
      protoMechInit: init,
    }),
    POSITION,
  );
}

function protoState(unit: IUnitGameState): IProtoMechCombatState {
  if (unit.combatState?.kind !== 'proto') throw new Error('not a proto');
  return unit.combatState.state;
}

/** d6 roller that fails on any roll the test did not script. */
function scriptedD6(values: readonly number[]): {
  readonly roller: () => number;
  readonly used: () => number;
} {
  let index = 0;
  return {
    roller: () => {
      const value = values[index];
      index += 1;
      if (value === undefined) {
        throw new Error(`unexpected d6 roll #${index}`);
      }
      return value;
    },
    used: () => index,
  };
}

interface IRun {
  readonly events: readonly IGameEvent[];
  readonly cause: ReturnType<typeof emitProtoMechAttackHit>;
  readonly d6Used: number;
  readonly state: IUnitGameState;
}

function run(options: {
  readonly target: IUnitGameState;
  readonly location: readonly [number, number];
  readonly damage: number;
  readonly d6?: readonly number[];
}): IRun {
  const d6 = scriptedD6(options.d6 ?? []);
  const events: IGameEvent[] = [];
  const input: INativeAttackHit = {
    attackerId: 'attacker',
    targetId: 'target',
    targetState: options.target,
    weaponId: 'weapon',
    weaponData: {
      weaponId: 'weapon',
      weaponName: 'Test Weapon',
      damage: options.damage,
      heat: 0,
    },
    attackRollTotal: 9,
    toHitNumber: 6,
    attackDirection: 'front',
    diceRoller: () => createDiceRoll(options.location[0], options.location[1]),
    d6Roller: d6.roller,
  };
  const cause = emitProtoMechAttackHit(input, protoState(options.target), {
    gameId: 'game',
    turn: 1,
    phase: GamePhase.WeaponAttack,
    history: [],
    get nextSequence() {
      return events.length;
    },
    emit: (event) => {
      events.push(event);
    },
  });
  return {
    events,
    cause,
    d6Used: d6.used(),
    state: fold(options.target, events),
  };
}

function fold(unit: IUnitGameState, events: readonly IGameEvent[]) {
  let state: IGameState = {
    ...createInitialGameState('game'),
    units: { [unit.id]: unit },
  };
  for (const event of events) state = applyEvent(state, event);
  return state.units[unit.id] as IUnitGameState;
}

function ofType<T>(events: readonly IGameEvent[], type: GameEventType): T[] {
  return events.filter((e) => e.type === type).map((e) => e.payload as T);
}

describe('emitProtoMechAttackHit — hit table', () => {
  it('hits the torso on 7 with no critical roll while armor holds', () => {
    const result = run({
      target: protoUnitState(),
      location: [3, 4],
      damage: 3,
    });
    const damage = ofType<IDamageAppliedPayload>(
      result.events,
      GameEventType.DamageApplied,
    );
    expect(damage).toEqual([
      expect.objectContaining({
        location: ProtoLocation.TORSO,
        damage: 3,
        armorRemaining: 3,
        structureRemaining: 5,
        locationDestroyed: false,
      }),
    ]);
    expect(result.d6Used).toBe(0);
    expect(result.cause).toBeUndefined();
  });

  it('deals no damage on a near miss (3 and 11)', () => {
    for (const dice of [
      [1, 2],
      [5, 6],
    ] as const) {
      const result = run({
        target: protoUnitState(),
        location: dice,
        damage: 5,
      });
      expect(result.events.map((e) => e.type)).toEqual([
        GameEventType.AttackResolved,
      ]);
    }
  });

  it('sends a main-gun roll of 2 to the torso when there is no main gun', () => {
    const result = run({
      target: protoUnitState(),
      location: [1, 1],
      damage: 2,
    });
    const [damage] = ofType<IDamageAppliedPayload>(
      result.events,
      GameEventType.DamageApplied,
    );
    expect(damage.location).toBe(ProtoLocation.TORSO);
  });

  it('hits the single Legs location on an arm roll for a quad', () => {
    const quad = protoUnitState({
      chassisType: ProtoChassis.QUAD,
      hasMainGun: false,
      armorByLocation: {
        [ProtoLocation.HEAD]: 2,
        [ProtoLocation.TORSO]: 6,
        [ProtoLocation.LEGS]: 6,
      },
      structureByLocation: {
        [ProtoLocation.HEAD]: 2,
        [ProtoLocation.TORSO]: 5,
        [ProtoLocation.LEGS]: 3,
      },
    });
    const result = run({ target: quad, location: [2, 2], damage: 2 });
    const [damage] = ofType<IDamageAppliedPayload>(
      result.events,
      GameEventType.DamageApplied,
    );
    expect(damage.location).toBe(ProtoLocation.LEGS);
  });

  it('rejects a quad keyed with Front/Rear Legs', () => {
    const splitQuad = protoUnitState({
      chassisType: ProtoChassis.QUAD,
      hasMainGun: false,
      armorByLocation: {
        [ProtoLocation.HEAD]: 2,
        [ProtoLocation.TORSO]: 6,
        [ProtoLocation.FRONT_LEGS]: 3,
        [ProtoLocation.REAR_LEGS]: 3,
      },
      structureByLocation: {
        [ProtoLocation.HEAD]: 2,
        [ProtoLocation.TORSO]: 5,
        [ProtoLocation.FRONT_LEGS]: 3,
        [ProtoLocation.REAR_LEGS]: 3,
      },
    });
    expect(() =>
      run({ target: splitQuad, location: [3, 4], damage: 1 }),
    ).toThrow(/isSupportedProtoMechDamageState/);
  });

  it('refuses a present main gun with no structure before rolling or emitting', () => {
    const target = protoUnitState({
      ...BIPED_INIT,
      hasMainGun: true,
      armorByLocation: {
        ...BIPED_INIT.armorByLocation,
        [ProtoLocation.MAIN_GUN]: 2,
      },
    });
    const events: IGameEvent[] = [];
    let rolled = false;
    expect(() =>
      emitProtoMechAttackHit(
        {
          attackerId: 'attacker',
          targetId: 'target',
          targetState: target,
          weaponId: 'weapon',
          weaponData: {
            weaponId: 'weapon',
            weaponName: 'Test Weapon',
            damage: 5,
            heat: 0,
          },
          attackRollTotal: 9,
          toHitNumber: 6,
          attackDirection: 'front',
          diceRoller: () => {
            rolled = true;
            return createDiceRoll(1, 1);
          },
          d6Roller: () => {
            rolled = true;
            return 1;
          },
        },
        protoState(target),
        {
          gameId: 'game',
          turn: 1,
          phase: GamePhase.WeaponAttack,
          history: [],
          nextSequence: 0,
          emit: (event) => {
            events.push(event);
          },
        },
      ),
    ).toThrow(/isSupportedProtoMechDamageState/);
    expect(events).toEqual([]);
    expect(rolled).toBe(false);
  });

  it('a main-gun hit fills main-gun armor and structure, wounds nobody, rolls once, and overflows to the torso', () => {
    const target = protoUnitState({
      ...BIPED_INIT,
      hasMainGun: true,
      armorByLocation: {
        ...BIPED_INIT.armorByLocation,
        [ProtoLocation.MAIN_GUN]: 2,
      },
      structureByLocation: {
        ...BIPED_INIT.structureByLocation,
        [ProtoLocation.MAIN_GUN]: 1,
      },
    });
    // 5 damage: 2 armor + 1 structure on the main gun, 2 to torso armor.
    // POSSIBLE_PILOT_DAMAGE[MAIN_GUN] = 0; the crit roll (12) is consumed but
    // the main gun has no slots (`ProtoMek.java:129,334-343`).
    const result = run({ target, location: [1, 1], damage: 5, d6: [6, 6] });
    expect(result.events.map((e) => e.type)).toEqual([
      GameEventType.AttackResolved,
      GameEventType.DamageApplied,
      GameEventType.LocationDestroyed,
      GameEventType.TransferDamage,
      GameEventType.DamageApplied,
    ]);
    expect(
      ofType<IDamageAppliedPayload>(result.events, GameEventType.DamageApplied),
    ).toEqual([
      expect.objectContaining({
        location: ProtoLocation.MAIN_GUN,
        damage: 3,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
      expect.objectContaining({
        location: ProtoLocation.TORSO,
        damage: 2,
        armorRemaining: 4,
        structureRemaining: 5,
      }),
    ]);
    expect(
      ofType<ITransferDamagePayload>(
        result.events,
        GameEventType.TransferDamage,
      ),
    ).toEqual([
      expect.objectContaining({
        fromLocation: ProtoLocation.MAIN_GUN,
        toLocation: ProtoLocation.TORSO,
        damage: 2,
      }),
    ]);
    expect(result.d6Used).toBe(2);
    expect(result.cause).toBeUndefined();
    expect(result.state.destroyedLocations).toEqual([ProtoLocation.MAIN_GUN]);
  });

  it('damage beyond the torso is wasted: no transfer past a destroyed torso', () => {
    const result = run({
      target: protoUnitState(),
      location: [3, 4],
      damage: 20,
      // One consciousness roll for each of the three pilot hits.
      d6: [4, 4, 4, 4, 4, 4],
    });
    expect(
      ofType<IDamageAppliedPayload>(result.events, GameEventType.DamageApplied),
    ).toEqual([
      expect.objectContaining({
        location: ProtoLocation.TORSO,
        damage: 11,
        locationDestroyed: true,
      }),
    ]);
    expect(ofType(result.events, GameEventType.TransferDamage)).toEqual([]);
    expect(result.cause).toBe('damage');
  });

  it('a glider near miss costs it a wing hit, with no damage and no dice', () => {
    const glider = protoUnitState({
      ...BIPED_INIT,
      chassisType: ProtoChassis.GLIDER,
    });
    for (const dice of [
      [1, 2],
      [5, 6],
    ] as const) {
      const result = run({ target: glider, location: dice, damage: 5 });
      // `TWDamageManager.java:322-325`.
      expect(result.events.map((e) => e.type)).toEqual([
        GameEventType.AttackResolved,
        GameEventType.CriticalHitResolved,
      ]);
      expect(protoState(result.state)).toMatchObject({ wingHits: 1 });
      expect(result.state.structure).toEqual(glider.structure);
      expect(
        (result.events[0].payload as { location?: string }).location,
      ).toBeUndefined();
      expect(result.d6Used).toBe(0);
      expect(result.cause).toBeUndefined();
    }
  });
});

describe('emitProtoMechAttackHit — head sensors and pilot', () => {
  it('first head critical is a sensor hit with no pilot wound', () => {
    // 3 damage: 2 armor + 1 structure. Crit roll 4+4 = 8 -> one critical.
    const result = run({
      target: protoUnitState(),
      location: [6, 6],
      damage: 3,
      d6: [4, 4],
    });
    const crits = ofType<ICriticalHitResolvedPayload>(
      result.events,
      GameEventType.CriticalHitResolved,
    );
    expect(crits).toEqual([
      expect.objectContaining({
        location: ProtoLocation.HEAD,
        slotIndex: 0,
        componentType: 'sensor',
        componentName: 'Head',
        destroyed: true,
      }),
    ]);
    expect(ofType(result.events, GameEventType.PilotHit)).toEqual([]);
    expect(result.cause).toBeUndefined();
    expect(result.state.componentDamage?.sensorHits).toBe(1);
    expect(result.state.pilotWounds).toBe(0);
    expect(result.state.destroyedLocations).toEqual([]);
    expect(result.state.structure[ProtoLocation.HEAD]).toBe(1);
  });

  // TWGameManager.java:23254-23259.
  it.each([
    [['prototype'], 2],
    [['poor_work'], 1],
    [['prototype', 'poor_work'], 3],
  ])('adds the quirks %j to the critical roll', (unitQuirks, bonus) => {
    const criticals = (total: number) =>
      run({
        target: { ...protoUnitState(), unitQuirks },
        location: [6, 6],
        damage: 3,
        d6: [1, total - 1],
      }).events.filter(
        ({ type }) => type === GameEventType.CriticalHitResolved,
      );
    expect(criticals(7 - bonus)).toHaveLength(0);
    expect(criticals(8 - bonus)).toHaveLength(1);
  });

  it('second head critical destroys the head, wounds the pilot once, and the ProtoMech survives', () => {
    const first = run({
      target: protoUnitState(),
      location: [6, 6],
      damage: 3,
      d6: [4, 4],
    });
    // Live state: head armor 0, structure 1, one prior sensor crit.
    const second = run({
      target: first.state,
      location: [6, 6],
      damage: 1,
      d6: [3, 3, 4, 5],
    });
    // 1 damage takes structure 1 -> 0: head destroyed by damage, pilot hit
    // (consciousness 3+3 vs target 4 passes), then crit roll 4+5 = 9 -> 2nd
    // head crit: shaded, but the head already dealt its one pilot hit.
    const pilot = ofType<IPilotHitPayload>(
      second.events,
      GameEventType.PilotHit,
    );
    expect(pilot).toHaveLength(1);
    expect(pilot[0]).toEqual(
      expect.objectContaining({
        wounds: 1,
        totalWounds: 1,
        source: 'head_hit',
      }),
    );
    expect(second.cause).toBeUndefined();
    expect(second.state.destroyed).toBe(false);
    expect(second.state.destroyedLocations).toEqual([ProtoLocation.HEAD]);
    expect(second.state.componentDamage?.sensorHits).toBe(2);
    expect(second.state.pilotWounds).toBe(1);
  });

  it('a second head critical without structure loss destroys the head by critical', () => {
    // Head armor 2, structure 2 (fresh) but one prior head crit in history.
    const target = protoUnitState();
    const priorCrit = run({ target, location: [6, 6], damage: 3, d6: [4, 4] });
    // Repair structure back to 2 in the live view to isolate the crit path:
    // 1 armor already gone, so give the head 1 more structure point first.
    const live = {
      ...priorCrit.state,
      structure: { ...priorCrit.state.structure, [ProtoLocation.HEAD]: 2 },
    };
    const result = run({
      target: live,
      location: [6, 6],
      damage: 1,
      d6: [4, 4, 3, 3],
    });
    const types = result.events.map((e) => e.type);
    expect(types).toEqual([
      GameEventType.AttackResolved,
      GameEventType.DamageApplied,
      GameEventType.CriticalHitResolved,
      GameEventType.DamageApplied,
      GameEventType.LocationDestroyed,
      GameEventType.PilotHit,
    ]);
    const [, secondDamage] = ofType<IDamageAppliedPayload>(
      result.events,
      GameEventType.DamageApplied,
    );
    expect(secondDamage).toEqual(
      expect.objectContaining({
        location: ProtoLocation.HEAD,
        damage: 0,
        locationDestroyed: true,
      }),
    );
    expect(result.state.destroyed).toBe(false);
    expect(result.state.pilotWounds).toBe(1);
    expect(result.state.componentDamage?.sensorHits).toBe(2);
  });

  it('a critical roll of 12 takes the head with two criticals, one pilot hit, no pilot death', () => {
    const result = run({
      target: protoUnitState(),
      location: [6, 6],
      damage: 3,
      d6: [6, 6, 2, 2],
    });
    const crits = ofType<ICriticalHitResolvedPayload>(
      result.events,
      GameEventType.CriticalHitResolved,
    );
    expect(crits.map((c) => c.slotIndex)).toEqual([0, 1]);
    expect(ofType(result.events, GameEventType.PilotHit)).toHaveLength(1);
    expect(result.cause).toBeUndefined();
    expect(result.state.destroyed).toBe(false);
    expect(result.state.destroyedLocations).toEqual([ProtoLocation.HEAD]);
    expect(result.state.componentDamage?.sensorHits).toBe(2);
  });

  it('head structure reaching 0 wounds once, transfers the excess to the torso, and the ProtoMech survives', () => {
    // 6 damage: head 2 armor + 2 structure, 2 transfer to torso armor.
    const result = run({
      target: protoUnitState(),
      location: [6, 6],
      damage: 6,
      d6: [3, 3, 2, 3],
    });
    const damage = ofType<IDamageAppliedPayload>(
      result.events,
      GameEventType.DamageApplied,
    );
    expect(damage).toEqual([
      expect.objectContaining({
        location: ProtoLocation.HEAD,
        damage: 4,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
      expect.objectContaining({
        location: ProtoLocation.TORSO,
        damage: 2,
        armorRemaining: 4,
        structureRemaining: 5,
      }),
    ]);
    expect(
      ofType<ITransferDamagePayload>(
        result.events,
        GameEventType.TransferDamage,
      ),
    ).toEqual([
      expect.objectContaining({
        fromLocation: ProtoLocation.HEAD,
        toLocation: ProtoLocation.TORSO,
        damage: 2,
      }),
    ]);
    expect(ofType(result.events, GameEventType.UnitDestroyed)).toEqual([]);
    expect(result.cause).toBeUndefined();
    expect(result.state.destroyed).toBe(false);
    expect(result.state.pilotWounds).toBe(1);
    // Consciousness 3+3, then a missed 2+3 critical roll on the head.
    expect(result.d6Used).toBe(4);
  });

  it('a hit on a destroyed head goes whole to the torso with no roll or wound', () => {
    const destroyed = run({
      target: protoUnitState(),
      location: [6, 6],
      damage: 4,
      d6: [3, 3, 2, 3],
    });
    const result = run({
      target: destroyed.state,
      location: [6, 6],
      damage: 3,
    });
    const damage = ofType<IDamageAppliedPayload>(
      result.events,
      GameEventType.DamageApplied,
    );
    expect(damage).toEqual([
      expect.objectContaining({ location: ProtoLocation.TORSO, damage: 3 }),
    ]);
    expect(result.d6Used).toBe(0);
    expect(result.state.pilotWounds).toBe(1);
  });
});

describe('emitProtoMechAttackHit — live state and other locations', () => {
  it('reads armor and structure from reduced state, not the stale proto envelope', () => {
    const target = protoUnitState();
    const live = {
      ...target,
      armor: { ...target.armor, [ProtoLocation.TORSO]: 0 },
      structure: { ...target.structure, [ProtoLocation.TORSO]: 4 },
    };
    const result = run({
      target: live,
      location: [3, 4],
      damage: 2,
      d6: [1, 1],
    });
    const [damage] = ofType<IDamageAppliedPayload>(
      result.events,
      GameEventType.DamageApplied,
    );
    expect(damage).toEqual(
      expect.objectContaining({ armorRemaining: 0, structureRemaining: 2 }),
    );
    expect(result.d6Used).toBe(2);
  });

  it('an arm overflow wounds the pilot once and continues into the torso', () => {
    // Right arm (4): 2 armor + 2 structure, 1 to torso.
    const result = run({
      target: protoUnitState(),
      location: [2, 2],
      damage: 5,
      d6: [3, 3, 1, 2],
    });
    const damage = ofType<IDamageAppliedPayload>(
      result.events,
      GameEventType.DamageApplied,
    );
    expect(damage.map((d) => [d.location, d.damage])).toEqual([
      [ProtoLocation.RIGHT_ARM, 4],
      [ProtoLocation.TORSO, 1],
    ]);
    const [pilot] = ofType<IPilotHitPayload>(
      result.events,
      GameEventType.PilotHit,
    );
    expect(pilot.source).toBe('mech_destruction');
    expect(result.state.destroyed).toBe(false);
  });

  it('a pilot knocked out by one wound of a hit makes no roll for the next', () => {
    // Arm: check fails on 2, then its critical roll of 3 is nothing. Torso: a
    // critical (10), its mount roll, and dice that would pass a second check.
    const result = run({
      target: protoUnitState(),
      location: [2, 2],
      damage: 11,
      d6: [1, 1, 1, 2, 5, 5, 1, 6, 6, 6, 6, 6],
    });
    const pilot = ofType<IPilotHitPayload>(
      result.events,
      GameEventType.PilotHit,
    );
    // The arm's wound, then one for each torso critical.
    expect(pilot.map((hit) => hit.consciousnessCheckRequired)).toEqual([
      true,
      false,
      false,
    ]);
    expect(result.state.pilotConscious).toBe(false);
  });

  it('torso destruction destroys the ProtoMech and wounds the pilot three times', () => {
    const result = run({
      target: protoUnitState(),
      location: [3, 4],
      damage: 11,
      d6: [6, 6, 6, 6, 6, 6],
    });
    const [pilot] = ofType<IPilotHitPayload>(
      result.events,
      GameEventType.PilotHit,
    );
    expect(pilot).toEqual(
      expect.objectContaining({ wounds: 3, totalWounds: 3 }),
    );
    expect(result.cause).toBe('damage');
  });

  it('the third torso critical destroys the ProtoMech', () => {
    let target = protoUnitState();
    // Torso armor 6 gone, structure 5. Two prior torso criticals.
    target = {
      ...target,
      armor: { ...target.armor, [ProtoLocation.TORSO]: 0 },
    };
    const first = run({
      target,
      location: [3, 4],
      damage: 1,
      d6: [5, 5, 1, 6, 6, 1, 6, 6],
    });
    expect(
      buildProtoMechLiveState(first.state, protoState(first.state)).critsHit[
        ProtoLocation.TORSO
      ],
    ).toBe(2);
    expect(first.state.pilotWounds).toBe(2);
    const second = run({
      target: first.state,
      location: [3, 4],
      damage: 1,
      d6: [4, 4, 6, 6],
    });
    expect(second.cause).toBe('damage');
    expect(second.state.pilotWounds).toBe(3);
  });

  it('counts head criticals kept by the ProtoMech, never from sensorHits', () => {
    const base = protoUnitState();
    const target: IUnitGameState = {
      ...base,
      componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, sensorHits: 1 },
    };
    const live = buildProtoMechLiveState(target, protoState(target));
    expect(live.critsHit[ProtoLocation.HEAD]).toBe(0);
  });
});

describe('emitProtoMechAttackHit — criticals carried across hits', () => {
  it('a torso critical on one hit reduces the pilot damage of the later torso destruction', () => {
    // Hit 1: 7 damage = 6 armor + 1 structure (5 -> 4). Crit roll 4+4 = 8:
    // one torso critical, shaded, one wound (consciousness 3+3 passes).
    const first = run({
      target: protoUnitState(),
      location: [3, 4],
      damage: 7,
      d6: [4, 4, 1, 3, 3],
    });
    expect(first.state.pilotWounds).toBe(1);
    // Hit 2: 4 damage takes torso structure 4 -> 0. Pilot damage is
    // POSSIBLE_PILOT_DAMAGE[TORSO] 3 less the 1 already taken
    // (`TWDamageManager.java:619-627`), consciousness 4+4 for each.
    const second = run({
      target: first.state,
      location: [3, 4],
      damage: 4,
      d6: [4, 4, 4, 4],
    });
    expect(
      ofType<IPilotHitPayload>(second.events, GameEventType.PilotHit),
    ).toEqual([expect.objectContaining({ wounds: 2, totalWounds: 3 })]);
    expect(second.cause).toBe('damage');
    expect(second.state.pilotWounds).toBe(3);
  });

  it('a second arm critical on a later hit destroys the arm and wounds once', () => {
    const target = protoUnitState({
      ...BIPED_INIT,
      structureByLocation: {
        ...BIPED_INIT.structureByLocation,
        [ProtoLocation.RIGHT_ARM]: 4,
      },
    });
    // Hit 1: 3 damage = 2 armor + 1 structure (4 -> 3); crit 4+4 = 8: first
    // arm critical, not shaded.
    const first = run({ target, location: [2, 2], damage: 3, d6: [4, 4] });
    expect(ofType(first.events, GameEventType.PilotHit)).toEqual([]);
    expect(ofType(first.events, GameEventType.LocationDestroyed)).toEqual([]);
    // Hit 2: 1 structure (3 -> 2); crit 4+4 = 8: second arm critical destroys
    // the arm (`TWGameManager.java:21136-21142`) and is shaded (one wound,
    // consciousness 3+3).
    const second = run({
      target: first.state,
      location: [2, 2],
      damage: 1,
      d6: [4, 4, 3, 3],
    });
    expect(
      ofType<ICriticalHitResolvedPayload>(
        second.events,
        GameEventType.CriticalHitResolved,
      ),
    ).toEqual([
      expect.objectContaining({
        location: ProtoLocation.RIGHT_ARM,
        slotIndex: 1,
        effect: 'proto_location_destroyed',
      }),
    ]);
    expect(
      ofType<{ location: string }>(
        second.events,
        GameEventType.LocationDestroyed,
      ),
    ).toEqual([expect.objectContaining({ location: ProtoLocation.RIGHT_ARM })]);
    expect(
      ofType<IPilotHitPayload>(second.events, GameEventType.PilotHit),
    ).toEqual([expect.objectContaining({ wounds: 1, totalWounds: 1 })]);
    expect(second.state.destroyedLocations).toEqual([ProtoLocation.RIGHT_ARM]);
  });

  it('the third torso critical records torso destruction even when its pilot hit kills', () => {
    let target = protoUnitState();
    target = {
      ...target,
      armor: { ...target.armor, [ProtoLocation.TORSO]: 0 },
    };
    // Crit roll 5+5 = 10: two torso criticals, two wounds (6+6, 6+6 pass).
    const first = run({
      target,
      location: [3, 4],
      damage: 1,
      d6: [5, 5, 1, 6, 6, 1, 6, 6],
    });
    const wounded: IUnitGameState = { ...first.state, pilotWounds: 5 };
    // Crit roll 4+4 = 8: the third torso critical destroys the ProtoMech
    // first (`TWGameManager.java:21152-21153`), then its shaded pilot hit
    // applies (`:21346-21356`); at 6 wounds no consciousness roll is made.
    const second = run({
      target: wounded,
      location: [3, 4],
      damage: 1,
      d6: [4, 4],
    });
    expect(second.events.map((e) => e.type)).toEqual([
      GameEventType.AttackResolved,
      GameEventType.DamageApplied,
      GameEventType.CriticalHitResolved,
      GameEventType.PilotHit,
    ]);
    expect(
      ofType<ICriticalHitResolvedPayload>(
        second.events,
        GameEventType.CriticalHitResolved,
      ),
    ).toEqual([expect.objectContaining({ effect: 'proto_torso_destroyed' })]);
    expect(
      ofType<IPilotHitPayload>(second.events, GameEventType.PilotHit),
    ).toEqual([expect.objectContaining({ wounds: 1, totalWounds: 6 })]);
    expect(second.cause).toBe('damage');
  });
});
