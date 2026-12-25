/** Weapons an aircraft takes on its bomb points (MegaMek 48fcb2f64). */
import type {
  IAttackDeclaredPayload,
  IBombLoad,
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import {
  bombBattleValue,
  bombPoints,
  carriedBombs,
} from '@/utils/gameplay/aerospace/bombs';
import { effectiveSafeThrust } from '@/utils/gameplay/aerospace/state';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import type { InteractiveSession } from '../InteractiveSession';

import { GameEngine } from '../GameEngine';
import { adapted, pilot } from './catalogBattle';
import { fighter, overflown, place } from './strafing.test-helpers';

const PLACES = {
  foe: { q: 0, r: 0 },
  friend: { q: 1, r: 0 },
  far: { q: 0, r: -7 },
};
const LOAD: IBombLoad = {
  he: 1,
  cluster: 0,
  rocketPod: 2,
  tagPod: 1,
  airToAirArrow: 1,
  lightAirToAir: 1,
};
const ROCKETS = 'fighter-rocket-pod-1';
const TAG = 'fighter-tag-pod-1';
const ARROW = 'fighter-air-to-air-arrow-1';
const LIGHT = 'fighter-light-air-to-air-1';

const armed = (altitude: number, foe?: string) =>
  overflown(altitude, PLACES, { bombs: LOAD, foe });

const plane = (session: IGameSession): IUnitGameState => {
  const unit = session.currentState.units.fighter;
  if (!unit) throw new Error('No fighter');
  return unit;
};

const aero = (session: IGameSession) => {
  const { combatState } = plane(session);
  if (combatState?.kind !== 'aero') throw new Error('No aircraft');
  return combatState.state;
};

const declared = ({ events }: IGameSession, weaponId: string) =>
  events
    .filter(({ type }) => type === GameEventType.AttackDeclared)
    .map(({ payload }) => payload as IAttackDeclaredPayload)
    .find(({ weapons }) => weapons.includes(weaponId));

/** Fire at the foe and play the phase to its end. */
function fired(
  battle: InteractiveSession,
  ...weaponIds: readonly string[]
): IGameSession {
  battle.applyAttack('fighter', 'foe', weaponIds);
  battle.advancePhase();
  return battle.getSession();
}

it('arms the aircraft with what it took aboard, for no heat', () => {
  const battle = armed(4);
  const pods = battle
    .getUnitWeapons('fighter')
    .filter(({ id }) => !fighter.weapons.some((own) => own.id === id));
  expect(pods.map(({ id, heat }) => [id, heat])).toEqual([
    [ROCKETS, 0],
    ['fighter-rocket-pod-2', 0],
    [TAG, 0],
    [ARROW, 0],
    [LIGHT, 0],
  ]);
  expect(battle.getUnitWeapons('foe')).toHaveLength(
    overflown(4, PLACES).getUnitWeapons('foe').length,
  );
  // 1 + 2 + 1 + 5 + 2 points, and MegaMek's values of each (BombType.java).
  expect(bombPoints(LOAD)).toBe(11);
  expect(bombBattleValue(LOAD)).toBe(12 + 2 * 18 + 0 + 57 + 17);
});

it('fires each pod once, which then weighs nothing', () => {
  const battle = armed(4);
  const before = effectiveSafeThrust(aero(battle.getSession()));
  const session = fired(battle, ROCKETS, 'fighter-rocket-pod-2');
  const spent = session.events.filter(
    ({ type }) => type === GameEventType.AmmoConsumed,
  );
  expect(spent).toHaveLength(2);
  expect(aero(session).bombs).toEqual({ ...LOAD, rocketPod: 0 });
  // Nine points are left of eleven: two thrust lost in place of three.
  expect(effectiveSafeThrust(aero(session))).toBe(before + 1);
  expect(battle.getUnitWeapons('fighter').map(({ id }) => id)).toContain(
    ROCKETS,
  );
});

it('refuses the second shot of a pod', () => {
  const battle = armed(4);
  fired(battle, ROCKETS);
  while (battle.getState().phase !== GamePhase.Movement) battle.advancePhase();
  place(battle, { fighter: { q: 0, r: 8 }, ...PLACES });
  battle.fly('fighter', { velocity: 1, altitude: 3, turns: [] });
  while (battle.getState().phase !== GamePhase.WeaponAttack)
    battle.advancePhase();
  const known = battle.getSession().events.length;
  const { events } = fired(battle, ROCKETS, 'fighter-rocket-pod-2');
  const later = events.slice(known);
  const shots = (kind: GameEventType) =>
    later
      .filter(({ type }) => type === kind)
      .map(({ payload }) => payload as { weaponId?: string; reason?: string });
  expect(shots(GameEventType.AttackInvalid)).toEqual([
    expect.objectContaining({ weaponId: ROCKETS, reason: 'OutOfAmmo' }),
  ]);
  expect(
    shots(GameEventType.AttackResolved).map(({ weaponId }) => weaponId),
  ).toEqual(['fighter-rocket-pod-2']);
});

it('adds 1 for rockets, and 4 and 3 for an air-to-air missile at the ground', () => {
  const needs = (altitude: number, weaponId: string, foe?: string) => {
    const battle = armed(altitude, foe);
    battle.applyAttack('fighter', 'foe', [weaponId]);
    return declared(battle.getSession(), weaponId)?.toHitNumber ?? 0;
  };
  const gun = fighter.weapons.find(({ name }) => name === 'Medium Laser');
  if (!gun) throw new Error('No laser');
  const plain = needs(4, gun.id);
  expect(needs(4, ROCKETS)).toBe(plain + 1);
  expect(needs(4, ARROW)).toBe(plain + 4);
  expect(needs(3, LIGHT)).toBe(plain + 7);
});

it('marks the target with TAG as often as it likes', () => {
  const battle = armed(4);
  battle.applyAttack('fighter', 'foe', [TAG]);
  const shot = declared(battle.getSession(), TAG);
  expect(shot?.weaponAttacks?.[0]).toMatchObject({ damage: 0, heat: 0 });
  battle.advancePhase();
  expect(aero(battle.getSession()).bombs).toEqual(LOAD);
});

it('never drops a weapon as a bomb', () => {
  const battle = armed(4);
  expect(carriedBombs(plane(battle.getSession()))).toEqual({
    he: 1,
    cluster: 0,
  });
  expect(() =>
    battle.bomb({
      attackerId: 'fighter',
      bombing: 'dive-bomb',
      drops: [{ hex: PLACES.foe, he: 0, cluster: 0, rocketPod: 1 }],
    }),
  ).toThrow(/that many/);
});

/** What the shots of one pod at an enemy aircraft do, over a few battles. */
const hitsInTheAir = (weaponId: string): readonly (number | undefined)[] =>
  [1, 2, 3, 4, 5, 6, 7, 8].flatMap((seed) => {
    const battle = new GameEngine({
      seed,
      mapRadius: 8,
      turnLimit: 8,
    }).createInteractiveSession(
      [fighter],
      [adapted('aerospace/Stuka STU-K5', GameSide.Opponent, 'foe')],
      [pilot('fighter', GameSide.Player), pilot('foe', GameSide.Opponent)],
    );
    while (battle.getState().phase !== GamePhase.Movement)
      battle.advancePhase();
    const places = { fighter: { q: 0, r: 8 }, foe: { q: 0, r: -8 } };
    place(battle, places);
    battle.fly('fighter', {
      velocity: 1,
      altitude: 5,
      turns: [],
      bombs: LOAD,
    });
    battle.advancePhase();
    place(battle, places);
    return fired(battle, weaponId).events.flatMap(({ type, payload }) => {
      const shot = payload as { hit?: boolean; damage?: number };
      return type === GameEventType.AttackResolved && shot.hit
        ? [shot.damage]
        : [];
    });
  });

it('hits with one missile of 20, or with 3 to 10 rockets of 1', () => {
  expect(new Set(hitsInTheAir(ARROW))).toEqual(new Set([20]));
  const rockets = hitsInTheAir(ROCKETS);
  expect(rockets.length).toBeGreaterThan(0);
  // The row of 10 on the cluster table.
  for (const damage of rockets) expect([3, 4, 6, 8, 10]).toContain(damage);
});

it('is stored and rebuilt with its weapons', () => {
  const session = fired(armed(4), ROCKETS, TAG);
  const lines = session.events.map((event) => JSON.stringify(event)).join('\n');
  expect(loadReplayLibraryNdjson(lines, 'pods').kind).toBe('loaded');
  const rebuilt = plane(
    hydrateGameSessionFromEvents(session.id, session.events),
  );
  expect(rebuilt.ammoState).toEqual(plane(session).ammoState);
  expect(rebuilt.combatState).toMatchObject({
    state: { bombs: { ...LOAD, rocketPod: 1 } },
  });
});
