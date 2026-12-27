/**
 * The blocked-sight LRM setting the indirect-fire and volley suites share:
 * attacker a1 at (0,0), target t1 at (5,0) behind light and heavy woods,
 * and spotter s1 at (5,1).
 */
import type { IWeapon } from '@/simulation/ai/types';
import type { IHex, IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  GameSide,
  Facing,
  MovementType,
  type IGameUnit,
  type IGameSession,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';

export function makeHex(
  q: number,
  r: number,
  terrain: string = 'clear',
  elevation: number = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

export function makeClearGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -5; q <= 12; q++) {
    for (let r = -5; r <= 12; r++) {
      hexes.set(`${q},${r}`, makeHex(q, r));
    }
  }
  return { config: { radius: 12 }, hexes };
}

export function makeBlockedGrid(): IHexGrid {
  const grid = makeClearGrid();
  // Light + heavy woods block LOS from (0,0) -> (5,0).
  grid.hexes.set('2,0', makeHex(2, 0, TerrainType.LightWoods));
  grid.hexes.set('3,0', makeHex(3, 0, TerrainType.HeavyWoods));
  return grid;
}

function buildUnits(includeSpotter: boolean): readonly IGameUnit[] {
  const units: IGameUnit[] = [
    {
      id: 'a1',
      name: 'LRM Attacker',
      side: GameSide.Player,
      unitRef: 'lrm-mech',
      pilotRef: 'p1',
      gunnery: 4,
      piloting: 5,
    } as IGameUnit,
    {
      id: 't1',
      name: 'Target',
      side: GameSide.Opponent,
      unitRef: 'target-mech',
      pilotRef: 'p2',
      gunnery: 4,
      piloting: 5,
    } as IGameUnit,
  ];
  if (includeSpotter) {
    units.push({
      id: 's1',
      name: 'Spotter',
      side: GameSide.Player,
      unitRef: 'spotter-mech',
      pilotRef: 'p3',
      gunnery: 4,
      piloting: 5,
    } as IGameUnit);
  }
  return units;
}

export function buildWeaponsMap(): Map<string, readonly IWeapon[]> {
  const lrm15: IWeapon = {
    id: 'lrm-15-1',
    name: 'LRM-15',
    damage: 9,
    heat: 5,
    minRange: 6,
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
  } as unknown as IWeapon;
  const map = new Map<string, readonly IWeapon[]>();
  map.set('a1', [lrm15]);
  return map;
}

export function setupSessionAtWeaponAttack(
  includeSpotter: boolean,
): IGameSession {
  let s = createGameSession(
    {
      mapRadius: 12,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    } as never,
    buildUnits(includeSpotter),
  );
  s = startGame(s, GameSide.Player);
  s = rollInitiative(s);
  s = advancePhase(s); // Initiative → Movement
  s = advancePhase(s); // Movement → WeaponAttack
  // Mutate position on the FINAL state (advancePhase re-derives currentState
  // from events, so earlier mutations would be discarded). This is a
  // fixture-only path — production session state mutates via events.
  s = withUnitState(s, 'a1', {
    ...s.currentState.units.a1,
    position: { q: 0, r: 0 },
    movementThisTurn: MovementType.Stationary,
  });
  s = withUnitState(s, 't1', {
    ...s.currentState.units.t1,
    position: { q: 5, r: 0 },
    facing: Facing.South,
  });
  if (includeSpotter) {
    s = withUnitState(s, 's1', {
      ...s.currentState.units.s1,
      position: { q: 5, r: 1 },
      movementThisTurn: MovementType.Stationary,
    });
  }
  return s;
}
