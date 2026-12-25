/**
 * A vehicle's turret guns fire into the forward arc of the turret's own facing,
 * so the turret has to be turned onto a target (Tank.java:565,1127,1259,1306,
 * TurretFacing.java:62-68).
 */
import { describe, expect, it } from '@jest/globals';

import type { IGameEvent } from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runWeaponAttackForUnit } from '@/simulation/runner/__tests__/unitWeaponFire';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

/** The turret facings with a target due North in their forward arc. */
const COVERS_NORTH = [Facing.Northwest, Facing.North, Facing.Northeast];
/** Front: Medium Laser. Turret: PPC, LRM 10, SRM 6. */
const MANTICORE = 'vehicles/Manticore Heavy Tank';
/** Front turret: Bombast Laser. Rear (main) turret: LB 5-X / Light AC/5. */
const VEDETTE = 'vehicles/Vedette Medium Tank V-G7X';

const unit = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.attacker;

const weapon = (battle: ICatalogBattle, name: RegExp): string => {
  const found = battle.attacker.weapons.find((w) => name.test(w.id));
  if (!found) throw new Error(`No weapon ${name}`);
  return found.id;
};

const fired = (events: readonly IGameEvent[]): readonly string[] =>
  events
    .filter((event) => event.type === GameEventType.AttackResolved)
    .map((event) => (event.payload as { weaponId: string }).weaponId);

/** The vehicle turns in place to `facing` and comes to its next weapon phase. */
function turnHull(battle: ICatalogBattle, facing: Facing): void {
  const phase = () => battle.session.getSession().currentState.phase;
  do battle.session.advancePhase();
  while (phase() !== GamePhase.Movement);
  battle.session.applyMovement(
    'attacker',
    unit(battle).position,
    facing,
    MovementType.Walk,
  );
  battle.nextWeaponPhase();
}

/** The hull faces South, so the target three hexes North is dead astern. */
function astern(source = MANTICORE): ICatalogBattle {
  const battle = catalogBattle(source, 3);
  turnHull(battle, Facing.South);
  expect(unit(battle).facing).toBe(Facing.South);
  return battle;
}

describe('a Manticore with its target dead astern', () => {
  it('cannot fire its turret guns until the turret is turned', () => {
    const battle = astern();
    expect(fired(battle.fire([weapon(battle, /ppc/)], [6, 6]).events)).toEqual(
      [],
    );
  });

  it('fires them once the turret is turned onto the target', () => {
    const battle = astern();
    const ppc = weapon(battle, /ppc/);
    battle.session.pivotTurret('attacker', Facing.North);
    expect(unit(battle).secondaryFacing).toBe(Facing.North);
    expect(fired(battle.fire([ppc], [6, 6]).events)).toEqual([ppc]);
  });

  it('turns the turret before its place in the order of a quick battle', () => {
    const battle = catalogBattle(MANTICORE, 3, 'infantry/foot-platoon-rifle');
    turnHull(battle, Facing.South);
    expect(battle.session.getActiveUnitId()).toBe('target');
    battle.session.pivotTurret('attacker', Facing.North);
    expect(unit(battle).secondaryFacing).toBe(Facing.North);
  });

  it('turns the turret with the order that twists a torso', () => {
    const battle = astern();
    battle.session.torsoTwist('attacker', Facing.North);
    expect(unit(battle).secondaryFacing).toBe(Facing.North);
  });

  it('loses the target when the turret is turned away', () => {
    const battle = catalogBattle(MANTICORE, 3);
    battle.session.pivotTurret('attacker', Facing.South);
    const laser = weapon(battle, /medium-laser/);
    expect(
      fired(
        battle.fire([weapon(battle, /ppc/), laser], [6, 6, 6, 6, 6, 6]).events,
      ),
    ).toEqual([laser]);
  });

  it('has its turret turned by the computer before it fires', () => {
    const battle = astern();
    const from = battle.session.getSession().events.length;
    battle.session.runAITurn(GameSide.Player);
    expect(COVERS_NORTH).toContain(unit(battle).secondaryFacing);
    battle.load([6, 6, 6, 6, 6, 6, 6, 6]);
    battle.session.advancePhase();
    // At the PPC's minimum range it keeps to the launcher.
    expect(fired(battle.session.getSession().events.slice(from))).toContain(
      weapon(battle, /srm/),
    );
  });

  it('has its turret turned in the simulator', () => {
    const battle = astern();
    const live = battle.session.getSession();
    const events: IGameEvent[] = [];
    const after = runWeaponAttackForUnit({
      currentState: live.currentState,
      unitId: 'attacker',
      botPlayer: new BotPlayer(new SeededRandom(1)),
      allAIUnits: (['attacker', 'target'] as const).map((id) =>
        toAIUnitState(live.currentState.units[id], battle[id].weapons, 4),
      ),
      events,
      gameId: live.id,
      d6Roller: () => 6,
      grid: createRecoveredGridFromSession(live),
      getOrSeedManifest: () => undefined as never,
      weaponsByUnit: new Map(
        (['attacker', 'target'] as const).map((id) => [id, battle[id].weapons]),
      ),
    });
    expect(COVERS_NORTH).toContain(after.units.attacker.secondaryFacing);
    expect(fired(events)).toContain(weapon(battle, /srm/));
  });
});

describe('a turned turret at the next turn', () => {
  it('returns to the hull before anyone moves', () => {
    const battle = catalogBattle(MANTICORE, 3);
    battle.session.pivotTurret('attacker', Facing.South);
    const turn = () => battle.session.getSession().currentState.turn;
    const from = turn();
    while (turn() === from) battle.session.advancePhase();
    expect(unit(battle).secondaryFacing).toBe(unit(battle).facing);
  });
});

describe('a locked turret', () => {
  it('cannot turn, and keeps its bearing on the hull as the hull turns', () => {
    const battle = catalogBattle(MANTICORE, 3);
    battle.session.pivotTurret('attacker', Facing.Northeast);
    recordEvent(
      battle.session,
      ({ id, currentState: { turn, phase } }, sequence) => ({
        id: `lock-${sequence}`,
        gameId: id,
        sequence,
        timestamp: '2026-01-01T00:00:00.000Z',
        type: GameEventType.CriticalHitResolved,
        turn,
        phase,
        payload: {
          unitId: 'attacker',
          location: 'Turret',
          slotIndex: 0,
          componentType: 'turret_lock',
          componentName: 'turret_lock',
          effect: 'turret_locked',
          destroyed: false,
        },
      }),
    );
    battle.session.pivotTurret('attacker', Facing.North);
    expect(unit(battle).secondaryFacing).toBe(Facing.Northeast);
    turnHull(battle, Facing.South);
    // One hexside clockwise of the hull, as before.
    expect(unit(battle).secondaryFacing).toBe(Facing.Southwest);
  });
});

describe('a Vedette with two turrets', () => {
  it('turns each turret by itself', () => {
    const battle = astern(VEDETTE);
    const front = weapon(battle, /bombast/);
    const main = weapon(battle, /light-auto-cannon/);
    battle.session.pivotTurret('attacker', Facing.North, 'front');
    expect(fired(battle.fire([front, main], [6, 6, 6, 6]).events)).toEqual([
      front,
    ]);
  });

  it('keeps the front turret on its bearing while the main one comes forward', () => {
    const battle = catalogBattle(VEDETTE, 3);
    battle.session.pivotTurret('attacker', Facing.Northeast);
    battle.session.pivotTurret('attacker', Facing.Southeast, 'front');
    turnHull(battle, Facing.Northwest);
    const { secondaryFacing, frontTurretOffset, facing } = unit(battle);
    expect(secondaryFacing).toBe(facing);
    expect(frontTurretOffset).toBe(2);

    const { currentState, events, id } = battle.session.getSession();
    expect(
      hydrateGameSessionFromEvents(id, events).currentState.units.attacker,
    ).toEqual(currentState.units.attacker);
  });

  it('has both turrets turned by the computer', () => {
    const battle = astern(VEDETTE);
    const from = battle.session.getSession().events.length;
    battle.session.runAITurn(GameSide.Player);
    battle.load(Array<number>(16).fill(6));
    battle.session.advancePhase();
    expect(fired(battle.session.getSession().events.slice(from))).toEqual(
      expect.arrayContaining([
        weapon(battle, /bombast/),
        weapon(battle, /light-auto-cannon/),
      ]),
    );
  });
});

describe('an anti-missile system in a turret', () => {
  const CATAPULT = 'battlemechs/1-age-of-war/standard/Catapult CPLT-C1';
  const TURHAN = 'vehicles/Turhan Urban Combat Vehicle (C3)';

  /** How many of the Catapult's LRMs the tank's system engaged. */
  function engaged(facing?: Facing): number {
    const battle = catalogBattle(CATAPULT, 7, TURHAN);
    if (facing !== undefined) battle.session.pivotTurret('target', facing);
    const { events } = battle.fire(
      [weapon(battle, /lrm-15/)],
      [6, 6, 6, 6, 6, 6],
    );
    return events.filter((e) => e.type === GameEventType.AMSInterception)
      .length;
  }

  it('engages missiles from the front', () => {
    expect(engaged()).toBe(1);
  });

  it('cannot engage them with the turret turned away', () => {
    expect(engaged(Facing.North)).toBe(0);
  });
});
