/**
 * An explosion inside a 'Mech without CASE fires the seat, in a session and in
 * the simulator. MegaMek 48fcb2f64 Game.java:1541-1549,
 * TWGameManager.java:24690-24712, TWDamageManager.java:780-787.
 */
import { applyExplosion } from '@/simulation/runner/phases/weaponAttackAmmoExplosions';
import {
  GameEventType,
  type IGameEvent,
  type IGameSession,
  type IPilotHitPayload,
  type IUnitEjectedPayload,
} from '@/types/gameplay';
import { AUTO_EJECT_OFF } from '@/utils/gameplay/autoEjectOff';
import { projectKillCredits } from '@/utils/gameplay/combatStatistics';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';

import { catalogBattle } from './catalogBattle';
import { ATLAS, find, plain, unit } from './catalogQuirks.test-helpers';

/** A Gauss rifle in the right torso: 8 armor, 8 structure, no CASE. */
const HOLLANDER = plain('Hollander BZK-F3');

/** The lasers open the torso and a critical finds the Gauss rifle. */
const OPEN = [6, 6, 3, 3, 6, 6, 3, 3, 4, 1, 4, 1, 1, 1, 3, 1];

function explode(rules: readonly string[] = [], source = HOLLANDER) {
  const battle = catalogBattle(plain('Atlas AS7-D'), 3, source, rules);
  const lasers = battle.attacker.weapons
    .filter(({ name }) => /medium laser/i.test(name))
    .slice(0, 2)
    .map(({ id }) => id);
  const { events } = battle.fire(lasers, OPEN);
  const session = battle.session.getSession();
  return { events, session, target: session.currentState.units.target! };
}

const order = (events: readonly IGameEvent[]) =>
  events
    .filter(
      ({ type, payload }) =>
        type === GameEventType.UnitEjected ||
        type === GameEventType.PilotHit ||
        (type === GameEventType.DamageApplied &&
          (payload as { damage: number }).damage > 5),
    )
    .map(({ type }) => type);

describe('an explosion in a session', () => {
  it('hurts the pilot, throws them clear and then wrecks the unit', () => {
    const { events, session, target } = explode();
    expect(order(events).slice(0, 3)).toEqual([
      GameEventType.PilotHit,
      GameEventType.UnitEjected,
      expect.any(String),
    ]);
    expect(
      events.find(({ type }) => type === GameEventType.UnitEjected)!.payload,
    ).toMatchObject({ unitId: 'target', reason: 'automatic' });
    expect(target.hasEjected).toBe(true);
    // One explosion, so its hits count once.
    expect(
      events.filter(
        ({ type, payload }) =>
          type === GameEventType.PilotHit &&
          (payload as IPilotHitPayload).source === 'ammo_explosion',
      ),
    ).toHaveLength(1);
    expect(deriveState(session.id, session.events).units).toEqual(
      session.currentState.units,
    );
  });

  it('is one kill for the shooter', () => {
    const { session } = explode();
    expect(projectKillCredits(session.events)).toMatchObject([
      { killerId: 'attacker', victimId: 'target', cause: 'ammo_explosion' },
    ]);
  });

  it.each([
    ['the campaign has it off', [AUTO_EJECT_OFF], HOLLANDER],
    ['the unit has no seat', [], { ...HOLLANDER, quirks: ['no_eject'] }],
  ])('leaves the pilot aboard when %s', (_name, rules, source) => {
    const { target } = explode(rules, source);
    expect(target.hasEjected).toBeFalsy();
    expect(target.pilotWounds).toBeGreaterThan(0);
  });
});

it.each([
  ["a 'Mech without CASE", ATLAS, true],
  ["a 'Mech with CASE", unit('Guillotine GLT-3N'), undefined],
  ["a Clan 'Mech", unit('Mad Cat Prime'), undefined],
  [
    'an IndustrialMech without a seat',
    unit('Peacekeeper PK-6 SecurityMech'),
    undefined,
  ],
  ['a vehicle', find('Goblin Medium Tank X', 'vehicles'), undefined],
])('the seat of %s', (_name, source, fires) => {
  const { session } = catalogBattle(source, 5, plain('Atlas AS7-D'));
  expect(session.getSession().currentState.units.attacker!.autoEject).toBe(
    fires,
  );
});

it('the simulator throws the pilot clear the same way', () => {
  const battle = catalogBattle(plain('Atlas AS7-D'), 3, HOLLANDER);
  const { events: before, currentState } = battle.session.getSession();
  const events = [...before];
  const after = applyExplosion(
    {
      events,
      gameId: currentState.gameId,
      targetId: 'target',
      unitId: 'attacker',
      d6Roller: () => 3,
    },
    currentState,
    { location: 'right_torso', damage: 4, equipmentName: 'Gauss Rifle' },
    'CritInduced',
  );
  const added = events.slice(before.length);
  expect(order(added)).toEqual([
    GameEventType.PilotHit,
    GameEventType.UnitEjected,
  ]);
  expect(
    added.find(({ type }) => type === GameEventType.UnitEjected)!
      .payload as IUnitEjectedPayload,
  ).toMatchObject({ reason: 'automatic', roll: 6 });
  expect(after.units.target).toMatchObject({
    hasEjected: true,
    destroyed: false,
  });
});

/**
 * A shot at a fighter whose armor is gone (TWDamageManager.java:1477-1483,
 * TWGameManager.java:24690-24712), after `si` points of structure are left.
 */
function shootAircraft(
  file: string,
  si: number,
  dice: readonly number[],
  rules: readonly string[] = [],
) {
  const battle = catalogBattle(
    'battlemechs/2-star-league/standard/Firestarter FS9-H',
    1,
    `aerospace/${file}`,
    rules,
  );
  const held = battle.session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const unit = currentState.units.target!;
  if (unit.combatState?.kind !== 'aero') throw new Error('not an aircraft');
  const { state } = unit.combatState;
  const armorByArc = { nose: 0, leftWing: 0, rightWing: 0, aft: 0 };
  const target = {
    ...unit,
    combatState: {
      kind: 'aero' as const,
      state: { ...state, currentSI: si, armorByArc },
    },
  };
  const posed = {
    ...currentState,
    units: { ...currentState.units, target },
  };
  stampFoldRevision(posed, events);
  held.session = { ...held.session, currentState: posed };
  const laser = battle.attacker.weapons.find(({ name }) => /laser/i.test(name));
  const shot = battle.fire([laser!.id], dice);
  return {
    events: shot.events,
    target: battle.session.getSession().currentState.units.target!,
  };
}

const HIT = [5, 6];
/** An aircraft's die takes two draws and keeps the first. */
const NOSE_GUN = [6, 6, 6, 6, 6, 6, 1, 1].flatMap((die, index) =>
  index < 2 ? [die] : [die, 3],
);
const kinds = (events: readonly IGameEvent[]) =>
  events
    .map(({ type }) => type)
    .filter((type) =>
      [
        GameEventType.UnitEjected,
        GameEventType.DamageApplied,
        GameEventType.UnitDestroyed,
      ].includes(type),
    );

describe('a fighter', () => {
  it('throws its pilot clear when its structure is gone', () => {
    const { events, target } = shootAircraft('Lightning LTN-G15b', 1, HIT);
    expect(kinds(events)).toEqual([
      GameEventType.UnitEjected,
      GameEventType.DamageApplied,
      GameEventType.UnitDestroyed,
    ]);
    expect(
      events.find(({ type }) => type === GameEventType.UnitEjected)!.payload,
    ).toMatchObject({ unitId: 'target', reason: 'automatic' });
    expect(target).toMatchObject({ hasEjected: true, destroyed: true });
  });

  it('throws its pilot clear when a gun explodes, though it still flies', () => {
    const { events, target } = shootAircraft(
      'Lightning LTN-G15b',
      40,
      NOSE_GUN,
    );
    expect(kinds(events)).toEqual([
      GameEventType.UnitEjected,
      GameEventType.DamageApplied,
    ]);
    expect(target).toMatchObject({ hasEjected: true, destroyed: false });
  });

  it.each([
    ['the campaign has it off', 'Lightning LTN-G15b', [AUTO_EJECT_OFF]],
    ['it is a small craft', 'Battle Taxi NL-42', []],
  ])('goes down with its pilot when %s', (_name, file, rules) => {
    const { events, target } = shootAircraft(file, 1, HIT, rules);
    expect(kinds(events)).toEqual([
      GameEventType.DamageApplied,
      GameEventType.UnitDestroyed,
    ]);
    expect(target.hasEjected).toBeFalsy();
  });
});
