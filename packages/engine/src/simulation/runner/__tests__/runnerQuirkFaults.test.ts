/**
 * Ammo Feed Problem in the automatic simulator, between catalog units
 * (MegaMek 48fcb2f64a1b AmmoWeaponHandler.java:149-213).
 */
import {
  readCatalogUnit,
  type CatalogUnitFile,
} from '@/engine/__tests__/catalogBattle';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameState,
} from '@/types/gameplay';

import type { IAttackEvent } from '../../ai/AIPlayerEvents';
import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IAIUnitState } from '../../ai/types';

import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase } from '../phases';
import { createGameEvent } from '../phases/utils';
import { runnerConstruction } from '../SimulationRunner.nativeUnits';
import {
  createInitialState,
  synthesizeGameUnits,
} from '../SimulationRunnerState';
import { SequenceRandom } from './weaponAttackEvents.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SWORDSMAN = 'battlemechs/1-age-of-war/standard/Swordsman SWD-1';
const VEDETTE = 'vehicles/Vedette Medium Tank (AC-10)';
const GAME = 'sim-1';
const P1 = 'player-1';
const O1 = 'opponent-1';

const config = {
  seed: 1,
  turnLimit: 6,
  unitCount: { player: 1, opponent: 1 },
  mapRadius: 6,
};

function hydrationOf(player: CatalogUnitFile, opponent: CatalogUnitFile) {
  return new Map(
    (
      [
        [P1, player, GameSide.Player, 3],
        [O1, opponent, GameSide.Opponent, 0],
      ] as const
    ).map(([id, fullUnit, side, r]) => [
      id,
      {
        runnerUnitId: id,
        side,
        position: { q: 0, r },
        fullUnit,
        gunnery: 4,
        piloting: 5,
      },
    ]),
  );
}

/** The player fires the named gun at an Atlas three hexes off, with `dice`. */
function fire(player: CatalogUnitFile, gunName: RegExp, dice: number[]) {
  const hydration = hydrationOf(player, readCatalogUnit(ATLAS));
  const roster = synthesizeGameUnits(config, hydration);
  const initial = createInitialState(config, hydration, roster);
  const state: IGameState = {
    ...initial,
    units: {
      [P1]: { ...initial.units[P1], position: { q: 0, r: 3 } },
      [O1]: { ...initial.units[O1], position: { q: 0, r: 0 } },
    },
  };
  const { weapons } = runnerConstruction(hydration.get(P1)!);
  const gun = weapons.find(({ name }) => gunName.test(name))!;
  const bot: IAIPlayer = {
    evaluateRetreat: () => null,
    playMovementPhase: () => null,
    playPhysicalAttackPhase: () => null,
    playAttackPhase: (unit: IAIUnitState): IAttackEvent | null =>
      unit.unitId === P1
        ? {
            type: GameEventType.AttackDeclared,
            payload: { attackerId: P1, targetId: O1, weapons: [gun.id] },
          }
        : null,
  };
  const events: IGameEvent[] = [
    createGameEvent(
      GAME,
      0,
      GameEventType.GameCreated,
      0,
      GamePhase.Initiative,
      {
        config: { ...config, optionalRules: [], victoryConditions: [] },
        units: roster,
      },
    ),
  ];
  const random = new SequenceRandom([
    ...dice,
    ...new Array<number>(60).fill(3),
  ]);
  const next = runAttackPhase({
    state,
    botPlayer: bot,
    events,
    gameId: GAME,
    random,
    weaponsByUnit: new Map([[P1, weapons]]),
    invariantRunner: new InvariantRunner(),
    violations: [],
  });
  const unit = next.units[P1];
  return {
    jammed: unit.jammedWeapons?.includes(gun.id) ?? false,
    gone: unit.componentDamage?.weaponsDestroyed.includes(gun.id) ?? false,
    lost: unit.destroyed,
    hit: events.some(
      (event) =>
        event.type === GameEventType.DamageApplied &&
        (event.payload as { unitId: string }).unitId === O1,
    ),
    rounds: Object.values(unit.ammoState ?? {}).reduce(
      (sum, bin) => sum + bin.remainingRounds,
      0,
    ),
    nextDie: random.next(),
  };
}

describe('a simulated weapon with an Ammo Feed Problem', () => {
  const quirked = (file: string, mount: string) =>
    ({
      ...readCatalogUnit(file),
      weaponQuirks: { [mount]: ['ammo_feed_problems'] },
    }) as CatalogUnitFile;
  const mek = quirked(SWORDSMAN, 'LT:1:Autocannon/5');
  // The catalog's SWD-1 has the quirk itself.
  const plain = { ...readCatalogUnit(SWORDSMAN), weaponQuirks: {} };
  const shoot = (unit: CatalogUnitFile, check: readonly number[]) =>
    fire(unit, /ac\/5/i, [1, 1, ...check]);

  it('jams and loses the shot on a feed roll of 10', () => {
    expect(shoot(mek, [5, 5])).toMatchObject({
      jammed: true,
      gone: false,
      hit: false,
      rounds: shoot(plain, []).rounds,
    });
  });

  it('blows the gun up on a 12', () => {
    expect(shoot(mek, [6, 6])).toMatchObject({ jammed: true, gone: true });
  });

  it('blows up a vehicle’s turret gun', () => {
    const tank = quirked(VEDETTE, 'TU:0:Autocannon/10');
    expect(fire(tank, /ac\/10/i, [1, 1, 6, 6])).toMatchObject({
      gone: true,
      lost: true,
    });
  });

  it('draws no die for a unit without the quirk', () => {
    const scripted = [1, 1, 6, 5, 4, 2];
    const without = fire(plain, /ac\/5/i, scripted);
    const held = fire(mek, /ac\/5/i, [1, 1, 3, 3, 6, 5, 4, 2]);
    expect(without).toEqual(held);
    expect(without.jammed).toBe(false);
  });
});
