/**
 * MegaMek 48fcb2f64a1b, ProtoMek.java:685-748,786-799,
 * TWDamageManager.java:614-655 and TWGameManager.java:21128-21156,21346-21356.
 */
import type { IGameUnit } from '@/types/gameplay';

import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { SAMPLE_PROTO_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';
import { effectiveSensorHits } from '@/utils/gameplay/protomech/sensorRestrictions';

import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import {
  buildWeaponAttackSession,
  makeMediumLaser,
  newEvents,
} from './attackSessionFixtures';
import {
  expectRebuild,
  inputFor,
  payloads,
  plan,
  resolveBoth,
  resolveRecoveredPhase,
  simulate,
} from './rangedAttackAgreementFixtures';

const proto = {
  ...SAMPLE_PROTO_INIT,
  armorByLocation: {
    ...SAMPLE_PROTO_INIT.armorByLocation,
    Head: 0,
    Torso: 0,
    'Left Arm': 0,
  },
  structureByLocation: {
    ...SAMPLE_PROTO_INIT.structureByLocation,
    Head: 3,
    Torso: 10,
    'Left Arm': 3,
  },
};
function battle(init: IGameUnit['protoMechInit'] = proto) {
  return buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -2 },
        facing: Facing.South,
        details: { unitType: UnitType.PROTOMECH, protoMechInit: init },
      },
    ],
  });
}

const first = makeMediumLaser('first', { damage: 1 });
const second = makeMediumLaser('second', { damage: 1 });
const goodHit = [4, 5];
const oneCritical = [4, 4];
const consciousness = [5, 5];

function volley(dice: readonly number[], weapons = [first]) {
  const session = battle();
  const { live, events, runner, die } = resolveBoth(session, dice, weapons);
  const resolved = new Set([
    GameEventType.AttackResolved,
    GameEventType.DamageApplied,
    GameEventType.CriticalHitResolved,
    GameEventType.TransferDamage,
    GameEventType.LocationDestroyed,
    GameEventType.PilotHit,
    GameEventType.UnitDestroyed,
  ]);
  const effects = (log: typeof events) =>
    log
      .filter((e) => resolved.has(e.type))
      .map(({ type, payload }) => ({ type, payload }));
  // The simulator's log also says how often each weapon fired: once here.
  expect(effects(runner.events)).toEqual(
    effects(events).map(({ type, payload }) => ({
      type,
      payload:
        type === GameEventType.AttackResolved
          ? { ...payload, shotsFired: 1 }
          : payload,
    })),
  );
  expect(die).toHaveBeenCalledTimes(dice.length);
  expect(runner.d6Roller).toHaveBeenCalledTimes(dice.length);
  expect(runner.state.units.e1).toEqual(live.currentState.units.e1);
  expectRebuild(live.events, live, 'e1');
  expectRebuild([...session.events, ...runner.events], live, 'e1');
  return { unit: live.currentState.units.e1, events, live };
}

describe('native ProtoMech shots in the session, runner and Replay Library', () => {
  it('records one sensor hit with no automatic head wound', () => {
    const { unit, events } = volley([...goodHit, 6, 6, ...oneCritical]);
    expect(payloads(events, GameEventType.DamageApplied)).toEqual([
      expect.objectContaining({
        unitId: 'e1',
        sourceUnitId: 'p1',
        location: ProtoLocation.HEAD,
        structureRemaining: 2,
      }),
    ]);
    expect(payloads(events, GameEventType.CriticalHitResolved)).toEqual([
      expect.objectContaining({
        componentType: 'sensor',
        location: 'Head',
        slotIndex: 0,
      }),
    ]);
    expect(unit.componentDamage?.sensorHits).toBe(1);
    expect(unit.pilotWounds).toBe(0);
    expect(unit.destroyedLocations).toEqual([]);
  });

  it('carries the first sensor hit across weapons and wounds the pilot only on the second', () => {
    const shot = [...goodHit, 6, 6, ...oneCritical];
    const dice = [...shot, ...shot, ...consciousness];
    const { unit, events } = volley(dice, [first, second]);
    expect(unit.componentDamage?.sensorHits).toBe(2);
    expect(unit.destroyedLocations).toContain('Head');
    expect(unit.destroyed).toBe(false);
    expect(payloads(events, GameEventType.PilotHit)).toEqual([
      expect.objectContaining({ wounds: 1, totalWounds: 1 }),
    ]);
    const initial = battle();
    const declared = applyInteractiveSessionAttack(
      inputFor(initial, [first, second]),
    );
    const { engine, die } = resolveRecoveredPhase(declared, dice);
    expect(die).toHaveBeenCalledTimes(dice.length);
    expect(engine.getState().units.e1.componentDamage?.sensorHits).toBe(2);
    expectRebuild(engine.getSession().events, engine.getSession(), 'e1');
  });

  it('stops at two critical slots on boxcars and survives loss of the head', () => {
    const { unit, events } = volley([...goodHit, 6, 6, 6, 6, ...consciousness]);
    expect(payloads(events, GameEventType.CriticalHitResolved)).toHaveLength(2);
    expect(unit.destroyed).toBe(false);
    expect(unit.pilotWounds).toBe(1);
    expect(effectiveSensorHits(unit)).toBe(2);
  });

  it('transfers excess head damage into the torso and counts loss even without a sensor critical', () => {
    const { unit, events } = volley(
      [...goodHit, 6, 6, ...consciousness, 1, 2, 1, 2],
      [makeMediumLaser('hard')],
    );
    expect(payloads(events, GameEventType.TransferDamage)).toEqual([
      expect.objectContaining({
        fromLocation: 'Head',
        toLocation: 'Torso',
        damage: 2,
      }),
    ]);
    expect(unit.structure.Torso).toBe(8);
    expect(unit.destroyed).toBe(false);
    expect(unit.pilotWounds).toBe(1);
    expect(unit.componentDamage?.sensorHits ?? 0).toBe(0);
    expect(effectiveSensorHits(unit)).toBe(2);
  });

  it('uses prior arm criticals to destroy the location on the second hit', () => {
    const shot = [...goodHit, 5, 5, ...oneCritical];
    const { unit, events } = volley(
      [...shot, ...shot, ...consciousness],
      [first, second],
    );
    expect(payloads(events, GameEventType.LocationDestroyed)).toEqual([
      expect.objectContaining({ location: 'Left Arm' }),
    ]);
    expect(unit.pilotWounds).toBe(1);
  });

  it('deducts a previous torso wound before destruction and credits one kill', () => {
    const dice = [
      ...goodHit,
      3,
      4,
      ...oneCritical,
      // What the torso critical hits among its mounts.
      1,
      ...consciousness,
      ...goodHit,
      3,
      4,
      // Two more hits, one roll each.
      ...consciousness,
      ...consciousness,
    ];
    const { unit, events, live } = volley(dice, [
      first,
      makeMediumLaser('destroy', { damage: 12 }),
    ]);
    expect(payloads(events, GameEventType.PilotHit)).toMatchObject([
      { wounds: 1, totalWounds: 1 },
      { wounds: 2, totalWounds: 3 },
    ]);
    expect(payloads(events, GameEventType.UnitDestroyed)).toEqual([
      expect.objectContaining({
        unitId: 'e1',
        killerUnitId: 'p1',
        cause: 'damage',
      }),
    ]);
    expect(unit.destroyed).toBe(true);
    expect(
      derivePostBattleReport(live).units.find((u) => u.unitId === 'p1'),
    ).toMatchObject({ damageDealt: 10, kills: 1 });
  });

  it.each([3, 11])('records a near miss on %i without damage', (roll) => {
    const { events } = volley([
      ...goodHit,
      Math.floor(roll / 2),
      Math.ceil(roll / 2),
    ]);
    expect(payloads(events, GameEventType.AttackResolved)).toHaveLength(1);
    expect(payloads(events, GameEventType.DamageApplied)).toEqual([]);
  });

  it('refuses a sparse historical target before firing, with no new declaration or draws', () => {
    const session = battle({
      ...proto,
      structureByLocation: { Head: 3, Torso: 10 },
    });
    const runner = simulate(session, first, plan(first), 4);
    for (const log of [
      newEvents(
        session,
        applyInteractiveSessionAttack(inputFor(session, [first])),
      ),
      runner.events,
    ]) {
      expect(payloads(log, GameEventType.AttackDeclared)).toEqual([]);
      expect(payloads(log, GameEventType.AttackInvalid)).toEqual([
        expect.objectContaining({ reason: 'InvalidTarget' }),
      ]);
      expect(payloads(log, GameEventType.AmmoConsumed)).toEqual([]);
    }
    expect(runner.d6Roller).not.toHaveBeenCalled();
  });
});
