/**
 * "Weapon jammed" on a vehicle jams one gun of the struck location. The gun
 * cannot fire until the crew clears it by giving up the vehicle's fire
 * (MegaMek 48fcb2f64a1b Tank.java:2083-2087,2386,
 * TWGameManager.java:22658-22679, WeaponMalfunctionRepairHandler.java:63-80).
 */
import type { ICriticalHitResolvedPayload, IGameEvent } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { GameEventType, GameSide } from '@/types/gameplay';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { createUnitEjectedEvent } from '@/utils/gameplay/gameEvents';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { mayOrderWeaponJamCleared } from '@/utils/gameplay/vehicleWeaponJam';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** PPC, LRM 10 and SRM 6 in the turret, a medium laser in front. */
const TANK = 'vehicles/Manticore Heavy Tank';

const tank = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.target;

const gun = ({ target }: ICatalogBattle, name: string) =>
  target.weapons.find((weapon) => weapon.name === name)!;

/** The names of the tank's guns that cannot fire. */
const silent = (battle: ICatalogBattle) =>
  battle.target.weapons
    .filter(
      (weapon) =>
        !getLiveWeaponLegality(weapon, tank(battle), {
          roster: battle.target.weapons,
        }).legal,
    )
    .map((weapon) => weapon.name);

/**
 * A medium laser hits the turret; the critical roll of 8 jams a gun, and two
 * more rolls pick which of them. Each die of a vehicle's critical takes the
 * first of two dice rolled.
 */
function jam(battle: ICatalogBattle, [first, second]: readonly number[]) {
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  )!;
  const { events } = battle.fire(
    [laser.id],
    [6, 6, 6, 6, 3, 3, 5, 3, first, 3, second],
  );
  return events
    .filter(({ type }) => type === GameEventType.CriticalHitResolved)
    .map(({ payload }) => payload as ICriticalHitResolvedPayload);
}

/** The tank fires at the Atlas with `name`; what the log says it fired. */
function tankFires(
  battle: ICatalogBattle,
  name: string,
): readonly IGameEvent[] {
  const from = battle.session.getSession().events.length;
  battle.session.applyAttack('target', 'attacker', [gun(battle, name).id]);
  return battle.session
    .getSession()
    .events.slice(from)
    .filter(({ type }) => type === GameEventType.AttackDeclared);
}

function jammedTank() {
  const battle = catalogBattle(ATLAS, 3, TANK);
  // The third gun by Battle Value: the SRM 6.
  const [hit] = jam(battle, [1, 3]);
  expect(hit).toMatchObject({
    effect: 'weapon_jammed',
    location: 'Turret',
    componentName: 'SRM 6',
    weaponId: gun(battle, 'SRM 6').id,
    destroyed: false,
  });
  battle.nextWeaponPhase();
  return battle;
}

describe('a Manticore with a jammed SRM 6', () => {
  it('cannot fire it, and fires its other guns', () => {
    const battle = jammedTank();
    expect(silent(battle)).toEqual(['SRM 6']);
    expect(tankFires(battle, 'SRM 6')).toEqual([]);
    expect(tankFires(battle, 'PPC')).toHaveLength(1);
  });

  it('clears it in place of firing, and fires it the turn after', () => {
    const battle = jammedTank();
    battle.session.clearWeaponJam('target', gun(battle, 'SRM 6').id);
    expect(silent(battle)).toEqual([]);
    expect(tank(battle).lockState).toBe('locked');
    battle.nextWeaponPhase();
    expect(tankFires(battle, 'SRM 6')).toHaveLength(1);
  });

  it('has another gun jammed by a second critical', () => {
    const battle = jammedTank();
    const [hit] = jam(battle, [1, 2]);
    expect(hit.componentName).toBe('LRM 10');
    expect(silent(battle)).toEqual(['LRM 10', 'SRM 6']);
  });

  it('may not clear it after firing', () => {
    const battle = jammedTank();
    tankFires(battle, 'PPC');
    expect(
      mayOrderWeaponJamCleared(
        battle.session.getSession(),
        'target',
        gun(battle, 'SRM 6').id,
      ),
    ).toBe(false);
  });
});

describe('the computer, with a jammed gun and nothing to shoot at', () => {
  /** The Atlas is destroyed for the tank's purposes: nothing to fire at. */
  function farOff() {
    const battle = jammedTank();
    recordEvent(
      battle.session,
      ({ id, currentState: { turn, phase } }, sequence) =>
        createUnitEjectedEvent(
          id,
          sequence,
          turn,
          phase,
          'attacker',
          'player_declared',
        ),
    );
    return battle;
  }

  it('clears it in a player battle', () => {
    const battle = farOff();
    battle.session.runAITurn(GameSide.Opponent);
    expect(silent(battle)).toEqual([]);
  });

  it('clears it in the simulator', () => {
    const battle = farOff();
    const live = battle.session.getSession();
    const events: IGameEvent[] = [];
    const after = runWeaponAttackForUnit({
      currentState: live.currentState,
      unitId: 'target',
      botPlayer: new BotPlayer(new SeededRandom(1)),
      allAIUnits: [toAIUnitState(live.currentState.units.target, [], 4)],
      events,
      gameId: live.id,
      d6Roller: () => 3,
      grid: createRecoveredGridFromSession(live),
      getOrSeedManifest: () => undefined as never,
    });
    expect(events.map(({ type }) => type)).toEqual([
      GameEventType.AttackLocked,
    ]);
    expect(after.units.target.jammedWeapons).toEqual([]);
  });
});
