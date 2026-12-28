/**
 * Tests for Quick-Sim indirect-fire dispatch (PR-K7).
 *
 * The interactive path + bot AI path both pre-compute indirect-fire
 * resolution via `computeIndirectFireContext` and thread it through
 * `declareAttack` (PR-K4/K5). The Quick-Sim runner uses a PARALLEL
 * pipeline that hand-rolls `AttackDeclared` / `AttackResolved` from
 * `calculateToHit` directly — it does NOT go through `declareAttack`.
 *
 * PR-K7 wires the same dispatch into the Quick-Sim path so mass-scale
 * BV-balance Monte Carlo runs reflect indirect-fire to-hit math.
 *
 * Verifies:
 *   - LRM attacker with NO LOS + friendly spotter with LOS → AttackDeclared
 *     carries 'Indirect fire' modifier AND IndirectFireSpotterSelected event
 *     emitted with basis='los' + spotterId set
 *   - Direct LOS path: clear-grid LRM attacker → no indirect events (LOS
 *     present, direct fire works)
 *   - Backward-compat: no grid → no indirect events emitted
 */

import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import {
  GamePhase,
  GameSide,
  GameStatus,
  type IGameEvent,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type { IAIPlayer } from '../../ai/IAIPlayer';
import type { IWeapon } from '../../ai/types';
import type { IViolation } from '../../invariants/types';

import { BotPlayer } from '../../ai/BotPlayer';
import { SeededRandom } from '../../core/SeededRandom';
import { InvariantRunner } from '../../invariants/InvariantRunner';
import { runAttackPhase } from '../phases/weaponAttack';
import {
  createUnit as makeUnit,
  ScriptedAttackAI,
  SequenceRandom,
} from './weaponAttackEvents.test-helpers';

export { makeUnit, ScriptedAttackAI, SequenceRandom };

// =============================================================================
// Fixtures
// =============================================================================

export function makeLRM15(): IWeapon {
  return {
    id: 'lrm-15-1',
    name: 'LRM-15',
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    damage: 9,
    heat: 5,
    minRange: 6,
    ammoPerTon: 8,
    destroyed: false,
  };
}

export function makeHex(
  q: number,
  r: number,
  terrain: string = 'clear',
  elevation: number = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

export function makeBlockedGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -5; q <= 15; q++) {
    for (let r = -5; r <= 15; r++) {
      hexes.set(`${q},${r}`, makeHex(q, r));
    }
  }
  // Light + heavy woods block LOS from attacker (0,0) -> target (10,0).
  hexes.set('4,0', makeHex(4, 0, TerrainType.LightWoods));
  hexes.set('5,0', makeHex(5, 0, TerrainType.HeavyWoods));
  return { config: { radius: 15 }, hexes };
}

export function makeClearGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -5; q <= 15; q++) {
    for (let r = -5; r <= 15; r++) {
      hexes.set(`${q},${r}`, makeHex(q, r));
    }
  }
  return { config: { radius: 15 }, hexes };
}

export function buildScenario(options: {
  includeSpotter: boolean;
  attackerWeapon?: IWeapon;
  attackerOverrides?: Partial<IUnitGameState>;
}): {
  state: IGameState;
  weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>;
} {
  const attacker = {
    ...makeUnit('player-1', GameSide.Player, { q: 0, r: 0 }),
    ...options.attackerOverrides,
  };
  const target = makeUnit('opponent-1', GameSide.Opponent, { q: 10, r: 0 });
  const units: Record<string, IUnitGameState> = {
    'player-1': attacker,
    'opponent-1': target,
  };
  const weaponsMap = new Map<string, readonly IWeapon[]>([
    ['player-1', [options.attackerWeapon ?? makeLRM15()]],
    ['opponent-1', []],
  ]);
  if (options.includeSpotter) {
    units['player-2'] = makeUnit('player-2', GameSide.Player, { q: 10, r: 1 });
    weaponsMap.set('player-2', []);
  }
  const state: IGameState = {
    gameId: 'test-game',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units,
    turnEvents: [],
  } as unknown as IGameState;
  return { state, weaponsByUnit: weaponsMap };
}

export function runPhase(options: {
  state: IGameState;
  weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>;
  grid?: IHexGrid;
  seed?: number;
  random?: SeededRandom;
  botPlayer?: IAIPlayer;
}): IGameEvent[] {
  const random = options.random ?? new SeededRandom(options.seed ?? 12345);
  const botPlayer = options.botPlayer ?? new BotPlayer(random);
  const invariantRunner = new InvariantRunner();
  const violations: IViolation[] = [];
  const events: IGameEvent[] = [];
  runAttackPhase({
    state: options.state,
    botPlayer,
    grid: options.grid,
    invariantRunner,
    violations,
    events,
    gameId: options.state.gameId,
    random,
    weaponsByUnit: options.weaponsByUnit,
  });
  return events;
}
