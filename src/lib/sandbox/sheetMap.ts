/**
 * One map of a sheet with the check of its start, which needs the units of
 * both sides. The page loads them once for a sheet; a worker or the page then
 * makes each map and builds the battle on it.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';
import type { IGameCreatedPayload, IGameUnit } from '@/types/gameplay';

import {
  loadSandboxUnits,
  sandboxGameUnits,
  sandboxSession,
} from '@/engine/sandboxBattle';
import { startFactsOf } from '@/lib/gameplay/startFacts';
import { logger } from '@/utils/logger';

import { type IMadeMap, makeMap } from './makeMap';

/** The units of both sides, loaded; a worker takes a copy. */
export interface ISheetForce {
  readonly units: readonly IGameUnit[];
  readonly designs: readonly IAdaptedUnit[];
}

/** Absent when a unit cannot be loaded: the maps then go unchecked. */
export async function loadSheetForce({
  player,
  opponent,
}: Pick<ISandboxSetup, 'player' | 'opponent'>): Promise<
  ISheetForce | undefined
> {
  try {
    const units = sandboxGameUnits(player, opponent);
    return { units, designs: await loadSandboxUnits(units) };
  } catch (error) {
    logger.warn('Start places will not be checked:', error);
    return undefined;
  }
}

/** The map of one recipe and, with a force, its opening. It never throws. */
export function makeSheetMap(
  asked: IBattlefieldRecipe,
  force?: ISheetForce,
): IMadeMap {
  const made = makeMap(asked);
  if (!force || !made.result.ok) return made;
  const { recipe } = made.result.battlefield;
  try {
    // Where units start does not depend on the dice.
    const battle = sandboxSession(
      { map: { kind: 'generated', recipe }, seed: 1 },
      force.units,
      force.designs,
    );
    return {
      ...made,
      opening: startFactsOf(
        battle.getSession().events[0]!.payload as IGameCreatedPayload,
      ).opening,
    };
  } catch (error) {
    logger.warn('Start places were not checked:', error);
    return made;
  }
}
