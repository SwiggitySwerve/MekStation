/**
 * The sandbox battle: chosen units on a chosen map. Like the demo it neither
 * creates a player match, publishes an outcome nor writes a recovery log.
 */
import type {
  ISandboxSetup,
  SandboxMap,
} from '@/types/battlefield/SandboxSetup';
import type { IHexGrid } from '@/types/gameplay';

import { GameSide, type IGameUnit } from '@/types/gameplay';
import { UnitDesignError } from '@/types/unit/CombatUnitFamily';
import { generateBattlefield } from '@/utils/gameplay/battlefield/generate';
import { withForceLeaders } from '@/utils/gameplay/pilotAbilityProjection';
import { skirmishGameUnit } from '@/utils/gameplay/preBattleSessionBuilder';
import { hasBothSides } from '@/utils/gameplay/sandboxSetup';
import {
  createEncounterGrid,
  createGridFromHexTerrain,
} from '@/utils/gameplay/sessionTerrain';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';
import { loadTogether } from '@/utils/loadTogether';
import { logger } from '@/utils/logger';

import type { InteractiveSession } from './GameEngine';

import { adaptUnit } from './adapters/CompendiumAdapter';
import { createLiveBattleEngine } from './createLiveBattleEngine';

/**
 * The design of every unit under the unit's battle id, or an error naming all
 * that are missing or faulty. Any other error is thrown on unchanged.
 */
async function loadSandboxUnits(units: readonly IGameUnit[]) {
  const designs = await loadTogether(units, async (unit) => {
    try {
      const design = await adaptUnit(unit.unitRef, {
        side: unit.side,
        gunnery: unit.gunnery,
        piloting: unit.piloting,
      });
      return design && { ...design, id: unit.id };
    } catch (error) {
      if (!(error instanceof UnitDesignError)) throw error;
      logger.warn(`Cannot load sandbox unit ${unit.unitRef}`, error);
      return null;
    }
  });
  const missing = units.filter((_, i) => !designs[i]).map((unit) => unit.name);
  if (missing.length > 0) {
    const names = [missing.slice(0, -1).join(', '), missing.at(-1)]
      .filter(Boolean)
      .join(' and ');
    const them = missing.length === 1 ? 'it' : 'them';
    throw new Error(`Couldn't load ${names}. Remove ${them} and try again.`);
  }
  return designs.flatMap((design) => design ?? []);
}

/** The radius of a setup's map and the grid the battle is fought on. */
function sandboxGround(map: SandboxMap): { radius: number; grid: IHexGrid } {
  if (map.kind === 'board') {
    const { radius } = map.board;
    return { radius, grid: createEncounterGrid({ radius, board: map.board }) };
  }
  if (map.kind === 'preset') {
    const { radius, terrain, mapNumber } = map;
    return {
      radius,
      grid: createEncounterGrid({ radius, terrain, mapNumber }),
    };
  }
  const made = generateBattlefield(map.recipe);
  if (!made.ok)
    throw new Error(
      `Map ${map.recipe.seed} could not be made. Try another map number.`,
    );
  const { radius } = map.recipe;
  return {
    radius,
    grid: createGridFromHexTerrain(radius, made.battlefield.hexes),
  };
}

/** A new battle from the setup, with no turn limit. */
export async function createSandboxBattle(
  setup: ISandboxSetup,
): Promise<InteractiveSession> {
  if (!hasBothSides(setup))
    throw new Error('Choose at least one unit for each side.');
  const gameUnits = withForceLeaders([
    ...setup.player.map((selection, index) =>
      skirmishGameUnit(selection, GameSide.Player, index),
    ),
    ...setup.opponent.map((selection, index) =>
      skirmishGameUnit(selection, GameSide.Opponent, index),
    ),
  ]);
  const designs = await loadSandboxUnits(gameUnits);
  const { radius, grid } = sandboxGround(setup.map);
  const engine = createLiveBattleEngine({
    seed: setup.seed,
    mapRadius: radius,
    turnLimit: 0,
    grid,
    // A generated map has water and woods on its start rows as anywhere else.
    preferOpenStarts: setup.map.kind === 'generated',
  });
  // Both sides loaded in setup order, so the players' designs come first.
  return engine.createInteractiveSession(
    designs.slice(0, setup.player.length),
    designs.slice(setup.player.length),
    gameUnits,
    undefined,
    { id: SANDBOX_BATTLE_ID },
  );
}
