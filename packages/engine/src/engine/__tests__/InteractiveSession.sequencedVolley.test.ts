/**
 * Scenario "Both sides declare lethal shots" through the live
 * InteractiveSession commands: each shooter commits in its activation,
 * nothing resolves or ends early, the phase advance applies both shots,
 * and the mutual kill publishes exactly one draw outcome.
 */
import type { IWeapon } from '@/simulation/ai/types';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameStatus,
  LockState,
  MovementType,
  type IGameEndedPayload,
  type IGameSession,
} from '@/types/gameplay';
import {
  cold,
  startSequencedMovement,
} from '@/utils/gameplay/__tests__/sequenced.test-helpers';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  declareMovement,
  lockMovement,
} from '@/utils/gameplay/gameSessionCore';

import type { IAdaptedUnit } from '../types';

import {
  _resetCombatOutcomeBus,
  subscribeToCombatOutcome,
} from '../combatOutcomeBus';
import { InteractiveSession } from '../InteractiveSession';
import { decided } from './localRandomDrive.test-helpers';

const SHOOTERS = ['p', 'o'] as const;
const weaponId = (id: string) => `${id}-lethal`;

// The pure volley test's lethal shot: 20 damage clears the roster's
// 9 armor + 3 structure head. Energy, so no ammo bin is involved.
function lethalWeapon(id: string): IWeapon {
  return {
    id: weaponId(id),
    name: 'Lethal Laser',
    damage: 20,
    heat: 7,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    ammoPerTon: -1,
    destroyed: false,
  };
}

const tag: IWeapon = {
  ...lethalWeapon('p'),
  id: 'p-tag',
  name: 'TAG',
  damage: 0,
  heat: 0,
  // The enemy stands at long range, so a roll of 2 misses.
  shortRange: 0,
  mediumRange: 1,
};

function adapted(
  session: IGameSession,
  id: string,
  weapon = lethalWeapon(id),
): IAdaptedUnit {
  const unit = session.currentState.units[id];
  return {
    id,
    side: unit.side,
    position: unit.position,
    facing: unit.facing,
    heat: 0,
    movementThisTurn: MovementType.Walk,
    hexesMovedThisTurn: 1,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [weapon],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  } as unknown as IAdaptedUnit;
}

/** Same opening and moves as the pure sequencedVolley fixture: 2 hexes apart, facing. */
function shootingSession(): IGameSession {
  const units = SHOOTERS.map((id) => turnUnit(id, { gunnery: 1 }));
  let s = startSequencedMovement('live-volley', units);
  for (let id = getActivePhaseUnitId(s); id; id = getActivePhaseUnitId(s)) {
    s = declareMovement(
      s,
      id,
      s.currentState.units[id].position,
      { q: 0, r: id === 'p' ? 1 : -1 },
      id === 'p' ? Facing.North : Facing.South,
      MovementType.Walk,
      1,
      1,
    );
    s = lockMovement(s, id);
  }
  return advancePhase(s);
}

afterEach(() => _resetCombatOutcomeBus());

it('resolves both lethal shots from live activations and publishes one draw', () => {
  const opened = shootingSession();
  expect(opened.currentState.phase).toBe(Phase.WeaponAttack);
  const d6 = jest.fn(() => 6);
  const host = InteractiveSession.fromHydratedSession(cold(opened), {
    random: new SeededRandom(1),
    d6Roller: d6,
    playerUnits: [adapted(opened, 'p')],
    opponentUnits: [adapted(opened, 'o')],
  });
  const published = jest.fn();
  subscribeToCombatOutcome(published);
  const count = (type: Event) =>
    host.getSession().events.filter((e) => e.type === type).length;
  const expectNothingResolved = () => {
    expect(d6).not.toHaveBeenCalled();
    expect(count(Event.AttackResolved)).toBe(0);
    expect(count(Event.DamageApplied)).toBe(0);
    expect(count(Event.GameEnded)).toBe(0);
    expect(host.isGameOver()).toBe(false);
    expect(host.getResult()).toBeNull();
    expect(published).not.toHaveBeenCalled();
  };

  const first = host.getActiveUnitId()!;
  const second = first === 'p' ? 'o' : 'p';
  expect(() => host.applyAttack(second, first, [weaponId(second)])).toThrow(
    /active/,
  );
  host.applyAttack(first, second, [weaponId(first)]);
  expect(count(Event.AttackDeclared)).toBe(1);
  expect(host.getActiveUnitId()).toBe(second);
  expect(() => host.advancePhase()).toThrow(/pending/);
  expectNothingResolved();

  host.applyAttack(second, first, [weaponId(second)]);
  expect(count(Event.AttackDeclared)).toBe(2);
  expect(host.getActiveUnitId()).toBeNull();
  expectNothingResolved();

  host.advancePhase();
  const { events, currentState } = host.getSession();
  expect(
    events.filter((e) => e.type === Event.AttackResolved).map((e) => e.payload),
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ attackerId: 'p', targetId: 'o', hit: true }),
      expect.objectContaining({ attackerId: 'o', targetId: 'p', hit: true }),
    ]),
  );
  expect(count(Event.AttackResolved)).toBe(2);
  expect(currentState.units.p.destroyed).toBe(true);
  expect(currentState.units.o.destroyed).toBe(true);
  expect(currentState.status).toBe(GameStatus.Completed);
  const ended = events.filter((e) => e.type === Event.GameEnded);
  expect(ended).toHaveLength(1);
  expect(ended[0].payload as IGameEndedPayload).toEqual(
    expect.objectContaining({ winner: 'draw', reason: 'destruction' }),
  );
  expect(host.isGameOver()).toBe(true);
  expect(host.hasPublishedOutcome()).toBe(true);
  expect(published).toHaveBeenCalledTimes(1);

  // Re-entering the publication paths neither re-ends nor re-announces.
  host.resumeOutcomePublication();
  host.getOutcome();
  expect(count(Event.GameEnded)).toBe(1);
  expect(published).toHaveBeenCalledTimes(1);
});

it('charges the walk and shot once even after a reload before Heat', () => {
  const opened = shootingSession();
  const laser = { ...lethalWeapon('p'), damage: 1, heat: 12 };
  const host = InteractiveSession.fromHydratedSession(opened, {
    random: new SeededRandom(1),
    d6Roller: () => 4,
    playerUnits: [adapted(opened, 'p', laser)],
    opponentUnits: [adapted(opened, 'o')],
  });
  host.applyAttack('p', 'o', [laser.id]);
  host.passActivation('o');
  host.advancePhase();
  expect(host.getState().phase).toBe(Phase.PhysicalAttack);
  host.advancePhase();
  expect(host.getState().phase).toBe(Phase.Heat);
  expect(host.getState().units.p.heat).toBe(0);

  const saved = cold(host.getSession());
  const prefix = saved.events.length;
  const resumed = InteractiveSession.fromSession(saved, () => 4);
  host.advancePhase();
  resumed.advancePhase();

  // One for walking, twelve for firing, ten sunk (MegaMek 48fcb2f64
  // HeatResolver.java:91-95, 503-506, 565-566).
  expect(host.getState().phase).toBe(Phase.End);
  expect(host.getState().units.p.heat).toBe(3);
  expect(host.getState().units.o.heat).toBe(0);
  expect(resumed.getState().units).toEqual(host.getState().units);
  expect(decided(resumed.getSession().events.slice(prefix))).toEqual(
    decided(host.getSession().events.slice(prefix)),
  );
  cold(resumed.getSession());
});

it('rolls a TAG that misses only once', () => {
  const opened = shootingSession();
  // The first roll misses; any further roll would hit.
  const dice = [1, 1];
  const host = InteractiveSession.fromHydratedSession(opened, {
    random: new SeededRandom(1),
    d6Roller: () => dice.shift() ?? 6,
    playerUnits: [adapted(opened, 'p', tag)],
    opponentUnits: [adapted(opened, 'o')],
  });
  while (host.getActiveUnitId()) {
    if (host.getActiveUnitId() === 'p') host.applyAttack('p', 'o', [tag.id]);
    else host.passActivation('o');
  }
  host.advancePhase();

  const { events, currentState } = host.getSession();
  expect(
    events.filter((e) => e.type === Event.AttackResolved).map((e) => e.payload),
  ).toEqual([
    expect.objectContaining({ weaponId: tag.id, roll: 2, hit: false }),
  ]);
  expect(currentState.units.o.tagDesignated).not.toBe(true);
});
