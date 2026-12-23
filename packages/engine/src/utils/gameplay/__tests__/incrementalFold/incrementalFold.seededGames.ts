/**
 * Seeded games for the incremental-fold proof: C4's D-8 method (Atlas AS7-D
 * and Marauder MAD-3R on each side, the real GameEngine, seeds 1-16).
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameEngine } from '@/engine/GameEngine';
import { GameSide, type IGameSession, type IGameUnit } from '@/types/gameplay';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import marauder from '../../../../../../../public/data/units/battlemechs/3-succession-wars/standard/Marauder MAD-3R.json';

const DESIGNS = [atlas, marauder] as unknown as readonly IFullUnit[];

/** Atlas and Marauder on each side, as C4's contract forces. */
export function seededForces(): {
  readonly player: readonly IAdaptedUnit[];
  readonly opponent: readonly IAdaptedUnit[];
  readonly gameUnits: readonly IGameUnit[];
} {
  const adapted = [GameSide.Player, GameSide.Opponent].flatMap((side) =>
    DESIGNS.map((data, index) => ({
      ...adaptUnitFromData(data, { side }),
      id: `${side}-${index}`,
    })),
  );
  const gameUnits: IGameUnit[] = adapted.map((unit) => ({
    id: unit.id,
    name: unit.id,
    side: unit.side,
    unitRef: DESIGNS[Number(unit.id.slice(-1))].id,
    pilotRef: 'Regular',
    gunnery: 4,
    piloting: 5,
  }));
  return {
    player: adapted.filter((unit) => unit.side === GameSide.Player),
    opponent: adapted.filter((unit) => unit.side === GameSide.Opponent),
    gameUnits,
  };
}

export function playSeededGame(seed: number): IGameSession {
  const { player, opponent, gameUnits } = seededForces();
  return new GameEngine({ seed }).runToCompletion(player, opponent, gameUnits);
}

/**
 * A state image that keeps what JSON drops: own `undefined` values,
 * non-finite numbers and -0 (C4's `lossless`), so a mismatch prints the
 * field that differs.
 */
export function losslessStateImage(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item === undefined) return { LOSSLESS_VALUE: 'undefined' };
    if (
      typeof item === 'number' &&
      (!Number.isFinite(item) || Object.is(item, -0))
    ) {
      return { LOSSLESS_VALUE: Object.is(item, -0) ? '-0' : String(item) };
    }
    return item;
  });
}
