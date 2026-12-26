import type {
  CombatLocation,
  IGameCreatedPayload,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';

import {
  applyDamageResultToState,
  buildDamageState,
} from '@/simulation/runner/SimulationRunnerState';
/**
 * A torso has one structure behind two arcs of armor. When it is destroyed,
 * from either side, both arcs are gone and a later hit on either goes on to
 * the center torso, keeping its side (MegaMek 48fcb2f64a1b
 * Entity.java:13881-13886, Mek.java:3153-3160).
 */
import { GamePhase } from '@/types/gameplay';
import { resolveDamage, resolveInternalDamage } from '@/utils/gameplay/damage';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { deriveState } from '@/utils/gameplay/gameState';

import { catalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const NO_CRITICALS = { rollCriticalHits: false } as const;

const CASES = [
  ['left_torso', 'left_torso_rear', 'center_torso_rear', 'left_arm'],
  ['left_torso_rear', 'left_torso', 'center_torso', 'left_arm'],
  ['right_torso', 'right_torso_rear', 'center_torso_rear', 'right_arm'],
  ['right_torso_rear', 'right_torso', 'center_torso', 'right_arm'],
] as const;

const battle = () => catalogBattle(ATLAS, 3).session;

/** Exactly the damage that takes `location`'s armor and all its structure. */
const lethal = (unit: IUnitGameState, location: CombatLocation) =>
  unit.armor[location] + unit.structure[location.replace('_rear', '')];

/** What a hit for 10 on `location` does to the unit, place by place. */
function nextHit(unit: IUnitGameState, location: CombatLocation) {
  return resolveDamage(
    buildDamageState(unit, GamePhase.WeaponAttack),
    location,
    10,
    () => 3,
    NO_CRITICALS,
  ).result.locationDamages.map((hit) => [
    hit.location,
    hit.armorDamage + hit.structureDamage,
  ]);
}

/** The unit after the battle's own events took `location`. */
function lostInBattle(location: CombatLocation): IUnitGameState {
  const session = battle();
  const unit = session.getState().units.target;
  const { result } = resolveDamage(
    buildDamageState(unit, GamePhase.WeaponAttack),
    location,
    lethal(unit, location),
    () => 3,
    NO_CRITICALS,
  );
  for (const hit of result.locationDamages)
    recordEvent(session, ({ id, currentState: { turn } }, sequence) =>
      createDamageAppliedEvent({
        gameId: id,
        sequence,
        turn,
        unitId: 'target',
        location: hit.location,
        damage: hit.damage,
        armorRemaining: hit.armorRemaining,
        structureRemaining: hit.structureRemaining,
        locationDestroyed: hit.destroyed,
      }),
    );
  return session.getState().units.target;
}

/** The unit after the automatic runner took `location`. */
function lostInRunner(location: CombatLocation): IUnitGameState {
  const state: IGameState = battle().getState();
  const unit = state.units.target;
  const { state: damaged, result } = resolveDamage(
    buildDamageState(unit, GamePhase.WeaponAttack),
    location,
    lethal(unit, location),
    () => 3,
    NO_CRITICALS,
  );
  return applyDamageResultToState(state, 'target', damaged, result).units
    .target;
}

describe.each(CASES)('%s destroyed', (lost, otherArc, inward, arm) => {
  it.each([
    ['a battle', lostInBattle],
    ['the runner', lostInRunner],
  ] as const)('takes both arcs and the arm in %s', (_name, lose) => {
    const unit = lose(lost);

    expect(new Set(unit.destroyedLocations)).toEqual(
      new Set([lost, otherArc, arm]),
    );
    expect(unit.armor).toMatchObject({ [lost]: 0, [otherArc]: 0, [arm]: 0 });
    expect(nextHit(unit, otherArc)).toEqual([
      [otherArc, 0],
      [inward, 10],
    ]);
  });

  it('takes both arcs within one volley', () => {
    const { target } = battle().getState().units;
    const { state } = resolveDamage(
      buildDamageState(target, GamePhase.WeaponAttack),
      lost,
      lethal(target, lost),
      () => 3,
      NO_CRITICALS,
    );
    const next = resolveDamage(state, otherArc, 10, () => 3, NO_CRITICALS);

    expect(next.result.locationDamages.at(-1)).toMatchObject({
      location: inward,
      armorDamage: 10,
    });
  });

  it('takes both arcs in an explosion inside it', () => {
    const { target } = battle().getState().units;
    const front = lost.replace('_rear', '') as 'left_torso' | 'right_torso';
    const { state } = resolveInternalDamage(
      buildDamageState(target, GamePhase.WeaponAttack),
      lost,
      target.structure[front],
      () => 3,
      NO_CRITICALS,
    );

    expect(state.destroyedLocations).toEqual(
      expect.arrayContaining([lost, otherArc, arm]),
    );
    expect([state.armor[front], state.rearArmor[front]]).toEqual([0, 0]);
  });
});

it('replays a battle recorded before the rule as it was', () => {
  const session = battle();
  const before = session.getState().units.target;
  recordEvent(session, ({ id, currentState: { turn } }, sequence) =>
    createDamageAppliedEvent({
      gameId: id,
      sequence,
      turn,
      unitId: 'target',
      location: 'left_torso',
      damage: lethal(before, 'left_torso'),
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
  );
  const { id, events } = session.getSession();
  const [opening, ...rest] = events;
  const old = { ...(opening.payload as IGameCreatedPayload) };
  Reflect.deleteProperty(old, 'wholeTorsoLoss');
  const { target } = deriveState(id, [
    { ...opening, payload: old },
    ...rest,
  ]).units;

  expect(target.destroyedLocations).toEqual(['left_torso', 'left_arm']);
  expect(target.armor.left_torso_rear).toBe(before.armor.left_torso_rear);
});

it('starts a unit without both arcs of a torso it lost in an earlier battle', () => {
  const { id, events } = battle().getSession();
  const [opening] = events;
  const payload = opening.payload as IGameCreatedPayload;
  const units = payload.units.map((unit) =>
    unit.id === 'target'
      ? {
          ...unit,
          campaignCondition: {
            pilotWounds: 0,
            heat: 0,
            armor: { ...unit.armorByLocation, left_torso: 0, left_arm: 0 },
            structure: {
              ...unit.structureByLocation,
              left_torso: 0,
              left_arm: 0,
            },
            ammo: Object.fromEntries(
              (unit.ammoConstruction ?? []).map(({ binId, maxRounds }) => [
                binId,
                maxRounds,
              ]),
            ),
            destroyedLocations: ['left_torso', 'left_arm'],
          },
        }
      : unit,
  );
  const { target } = deriveState(id, [
    { ...opening, payload: { ...payload, units } as IGameCreatedPayload },
  ]).units;

  expect(target.armor.left_torso_rear).toBe(0);
  expect(nextHit(target, 'left_torso_rear')).toEqual([
    ['left_torso_rear', 0],
    ['center_torso_rear', 10],
  ]);
});
