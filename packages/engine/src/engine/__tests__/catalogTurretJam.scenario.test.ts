/**
 * A jammed turret is not a locked one: the crew clears it by giving up the
 * vehicle's fire, and a second jam locks it (Tank.java:506,996,2395,
 * TWGameManager.java:11261,22590).
 */
import type { IGameEvent } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import { createUnitEjectedEvent } from '@/utils/gameplay/gameEvents';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { isPrimaryTurretLocked } from '@/utils/gameplay/vehicleFiringArc';
import { canClearTurretJam } from '@/utils/gameplay/vehicleTurretLifecycle';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';

const tank = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.target;

function turretLocked(battle: ICatalogBattle): boolean {
  const { combatState } = tank(battle);
  if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  return isPrimaryTurretLocked(combatState.state);
}

/** A medium laser hits the turret; the critical roll of 7 jams it. */
function jam(battle: ICatalogBattle) {
  const laser = battle.attacker.weapons.find((w) =>
    /medium laser/i.test(w.name),
  );
  if (!laser) throw new Error('No medium laser');
  battle.fire([laser.id], [6, 6, 6, 6, 3, 3, 4, 3]);
}

function jammedTank() {
  const battle = catalogBattle(ATLAS, 3, DEMOLISHER);
  jam(battle);
  expect(turretLocked(battle)).toBe(true);
  battle.nextWeaponPhase();
  return battle;
}

describe('a Demolisher with a jammed turret', () => {
  it('clears it in place of firing, and can turn it again', () => {
    const battle = jammedTank();
    battle.session.clearTurretJam('target');
    expect(turretLocked(battle)).toBe(false);
    battle.nextWeaponPhase();
    const from = battle.session.getSession().events.length;
    battle.session.pivotTurret('target', Facing.Southeast);
    expect(battle.session.getSession().events.length).toBe(from + 1);
  });

  it('is locked for good by a second jam', () => {
    const battle = jammedTank();
    battle.session.clearTurretJam('target');
    battle.nextWeaponPhase();
    jam(battle);
    expect(turretLocked(battle)).toBe(true);
    expect(canClearTurretJam(tank(battle))).toBe(false);
  });
});

describe('the computer, with a jammed turret and nothing to shoot at', () => {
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
    expect(turretLocked(battle)).toBe(false);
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
    const { combatState } = after.units.target;
    expect(
      combatState?.kind === 'vehicle' &&
        isPrimaryTurretLocked(combatState.state),
    ).toBe(false);
  });
});
