/**
 * A weapon critical on an aircraft destroys a working gun of the arc struck,
 * an explosive one into the structure (TWGameManager.java:21571-21843,
 * 24575-24583, MegaMek 48fcb2f64a1b). The Lightning's nose holds a Gauss Rifle
 * and a medium laser.
 */
import type {
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IPilotHitPayload,
} from '@/types/gameplay';

import {
  runnerConstruction,
  tryResolveNativeRunnerHit,
} from '@/simulation/runner/SimulationRunner.nativeUnits';
import {
  FiringArc,
  GameEventType,
  GameSide,
  MovementType,
  RangeBracket,
} from '@/types/gameplay';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { calculateToHit } from '@/utils/gameplay/toHit/calculate';
import { buildWeaponAttackAttackerToHitState } from '@/utils/gameplay/toHit/stateHydration';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const FIRESTARTER = 'battlemechs/2-star-league/standard/Firestarter FS9-H';
const LIGHTNING = 'aerospace/Lightning LTN-G15b';

/** A die of the hit takes two draws and keeps the first. */
const dice = (...values: number[]) => values.flatMap((die) => [die, 3]);
/**
 * To hit, then location 12 (the nose, through the armor), a critical roll of
 * 12, the first of the two nose guns and a consciousness roll of 12.
 */
const NOSE_GUN_HIT = [6, 6, ...dice(6, 6, 6, 6, 1, 1, 6, 6)];

const payloads = <T>(events: readonly IGameEvent[], type: GameEventType): T[] =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as T);

/** The Gauss Rifle is gone, the hull lost 2 and the pilot took a hit. */
function expectGaussGone(events: readonly IGameEvent[], gaussId: string): void {
  const [damage] = payloads<IDamageAppliedPayload>(
    events,
    GameEventType.DamageApplied,
  );
  expect(damage.aerospaceEvents).toEqual([
    expect.objectContaining({
      type: 'ComponentDestroyed',
      component: 'weapon',
      weaponId: gaussId,
    }),
    // 20 points of explosion, a tenth of it to the structure.
    expect.objectContaining({ type: 'SIReduced', damageApplied: 2 }),
  ]);
  expect(
    payloads<ICriticalHitResolvedPayload>(
      events,
      GameEventType.CriticalHitResolved,
    ),
  ).toEqual([
    expect.objectContaining({
      componentType: 'weapon',
      componentName: 'Gauss Rifle',
      weaponId: gaussId,
      destroyed: true,
      explosionDamage: 2,
    }),
  ]);
  expect(payloads<IPilotHitPayload>(events, GameEventType.PilotHit)).toEqual([
    expect.objectContaining({ wounds: 1, source: 'ammo_explosion' }),
  ]);
}

it("destroys a nose gun in a player's battle, and it fires no more", () => {
  const battle = catalogBattle(FIRESTARTER, 1, LIGHTNING);
  const { session, attacker, target } = battle;
  const laser = attacker.weapons.find(({ name }) => /laser/i.test(name))!;
  const gauss = target.weapons.find(({ name }) => /gauss/i.test(name))!;

  const { events } = battle.fire([laser.id], NOSE_GUN_HIT);

  expectGaussGone(events, gauss.id);
  const after = session.getSession();
  const unit = after.currentState.units.target;
  expect(unit.structure).toEqual({ si: 4 });
  expect(getLiveWeaponLegality(gauss, unit)).toMatchObject({
    legal: false,
    reason: 'WeaponDestroyed',
  });

  const replayed = hydrateGameSessionFromEvents(after.id, after.events);
  // Its place and flight are posed by hand; the hit is not.
  const again = replayed.currentState.units.target;
  expect({
    ...again,
    position: unit.position,
    combatState: unit.combatState,
  }).toEqual(unit);
  expect(again.combatState).toMatchObject({ state: { currentSI: 4 } });
});

it('destroys the same gun in the simulator', () => {
  const runner = (file: string, id: string, side: GameSide) =>
    runnerConstruction({
      fullUnit: readCatalogUnit(file),
      runnerUnitId: id,
      side,
      position: { q: 0, r: side === GameSide.Player ? 0 : -3 },
    });
  const shooter = runner(FIRESTARTER, 'attacker', GameSide.Player);
  const fighter = runner(LIGHTNING, 'target', GameSide.Opponent);
  const laser = shooter.weapons.find(({ name }) => /laser/i.test(name))!;
  const gauss = fighter.weapons.find(({ name }) => /gauss/i.test(name))!;
  // The same dice, one draw each.
  const queue = [6, 6, 6, 6, 1, 1, 6, 6];
  const events: IGameEvent[] = [];
  const start = catalogBattle(FIRESTARTER, 3, LIGHTNING).session.getSession();

  const next = tryResolveNativeRunnerHit({
    currentState: {
      ...start.currentState,
      units: { attacker: shooter.state, target: fighter.state },
    },
    events,
    gameId: 'simulated',
    unitId: 'attacker',
    targetId: 'target',
    weaponId: laser.id,
    weapon: laser,
    attackRoll: 12,
    toHitNumber: 4,
    firingArc: FiringArc.Front,
    partialCover: false,
    d6Roller: () => queue.shift() ?? 3,
    getOrSeedManifest: () => ({}),
  });

  expect(next).not.toBeNull();
  expectGaussGone(events, gauss.id);
  expect(getLiveWeaponLegality(gauss, next!.units.target)).toMatchObject({
    legal: false,
    reason: 'WeaponDestroyed',
  });
});

it('gives a Clan fighter the CASE its unit file does not list', () => {
  const protection = (file: string) =>
    runnerConstruction({
      fullUnit: readCatalogUnit(file),
      runnerUnitId: 'target',
      side: GameSide.Opponent,
      position: { q: 0, r: 0 },
    }).state.caseProtection;

  expect(protection('aerospace/Bashkir C')).toMatchObject({ nose: 'case' });
  expect(protection(LIGHTNING)).toBeUndefined();
});

// ComputeAeroAttackerToHitMods.java:301-319.
it.each([
  [{ sensorHits: 2 }, 2],
  [{ sensorHits: 3 }, 5],
  [{ fcsHits: 2 }, 4],
])('makes a fighter with %o shoot at +%i', (hits, penalty) => {
  const { attacker, session } = catalogBattle(LIGHTNING, 3, FIRESTARTER);
  const unit = session.getSession().currentState.units.attacker;
  if (unit.combatState?.kind !== 'aero') throw new Error('not an aircraft');
  const whole = unit.combatState.state;
  const toHit = (state: typeof whole) =>
    calculateToHit(
      buildWeaponAttackAttackerToHitState(
        { ...unit, combatState: { kind: 'aero', state } },
        4,
        attacker.weapons[0],
      ),
      {
        movementType: MovementType.Stationary,
        hexesMoved: 0,
        prone: false,
        immobile: false,
        partialCover: false,
      },
      RangeBracket.Short,
      3,
    ).finalToHit;

  expect(toHit({ ...whole, ...hits })).toBe(toHit(whole) + penalty);
});
