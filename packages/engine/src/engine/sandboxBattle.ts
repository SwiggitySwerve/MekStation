/**
 * The sandbox battle: chosen units on a chosen map. Like the demo it neither
 * creates a player match, publishes an outcome nor writes a recovery log.
 */
import type { ISandboxSetup } from '@/types/battlefield/SandboxSetup';

import { GameSide, type IGameUnit } from '@/types/gameplay';
import { withForceLeaders } from '@/utils/gameplay/pilotAbilityProjection';
import { skirmishGameUnit } from '@/utils/gameplay/preBattleSessionBuilder';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';
import { loadTogether } from '@/utils/loadTogether';
import { logger } from '@/utils/logger';

import type { InteractiveSession } from './GameEngine';

import { adaptUnit } from './adapters/CompendiumAdapter';
import { createLiveBattleEngine } from './createLiveBattleEngine';

/** The design of every unit under the unit's battle id, or an error naming all that did not load. */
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
      // A missing or unusable saved design throws; report it with the rest.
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

/** A new battle from the setup, with no turn limit. */
export async function createSandboxBattle(
  setup: ISandboxSetup,
): Promise<InteractiveSession> {
  const gameUnits = withForceLeaders([
    ...setup.player.map((selection, index) =>
      skirmishGameUnit(selection, GameSide.Player, index),
    ),
    ...setup.opponent.map((selection, index) =>
      skirmishGameUnit(selection, GameSide.Opponent, index),
    ),
  ]);
  const designs = await loadSandboxUnits(gameUnits);
  const { map } = setup;
  const radius = map.kind === 'board' ? map.board.radius : map.radius;
  const engine = createLiveBattleEngine({
    seed: setup.seed,
    mapRadius: radius,
    turnLimit: 0,
    grid: createEncounterGrid(
      map.kind === 'board'
        ? { radius, board: map.board }
        : { radius, terrain: map.terrain, mapNumber: map.mapNumber },
    ),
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
