/**
 * The sandbox battle: chosen units on a chosen map. Like the demo it neither
 * creates a player match, publishes an outcome nor writes a recovery log.
 */
import type {
  ISandboxSetup,
  SandboxGround,
} from '@/types/battlefield/SandboxSetup';
import type { IHexGrid } from '@/types/gameplay';

import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { UnitDesignError } from '@/types/unit/CombatUnitFamily';
import { AI_FINISHES_CRIPPLED } from '@/utils/gameplay/aiFinishesCrippledId';
import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import { noMapText } from '@/utils/gameplay/battlefield/prepare';
import { sizeOf, storedSize } from '@/utils/gameplay/boardShape';
import { c3RolesForUnit } from '@/utils/gameplay/c3Network/automaticFormation';
import { createInitialUnitState } from '@/utils/gameplay/gameState/initialization';
import { withForceLeaders } from '@/utils/gameplay/pilotAbilityProjection';
import { skirmishGameUnit } from '@/utils/gameplay/preBattleSessionBuilder';
import { hasBothSides } from '@/utils/gameplay/sandboxSetup';
import {
  createEncounterGrid,
  createGridWithTerrain,
} from '@/utils/gameplay/sessionTerrain';
import {
  SPARE_ARRIVAL,
  spareId,
  SPARES_EACH,
} from '@/utils/gameplay/spareUnits';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';
import { loadTogether } from '@/utils/loadTogether';
import { logger } from '@/utils/logger';

import type { InteractiveSession } from './GameEngine';
import type { IAdaptedUnit } from './types';

import { adaptUnit } from './adapters/CompendiumAdapter';
import { createLiveBattleEngine } from './createLiveBattleEngine';
import { RIVER_TUNNEL_MISSION, riverTunnelGround } from './riverTunnel';

/**
 * The design of every unit under the unit's battle id, or an error naming all
 * that are missing or faulty. Any other error is thrown on unchanged.
 */
export async function loadSandboxUnits(
  units: readonly IGameUnit[],
): Promise<IAdaptedUnit[]> {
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

/** The grid the battle is fought on. */
export function sandboxGround(map: SandboxGround): IHexGrid {
  if (map.kind === 'board') {
    return createEncounterGrid({ ...storedSize(map.board), board: map.board });
  }
  if (map.kind === 'river-tunnel') return riverTunnelGround();
  if (map.kind === 'preset') {
    const { radius, terrain, mapNumber } = map;
    return createEncounterGrid({ radius, terrain, mapNumber });
  }
  const made = battlefieldOf(map.recipe, undefined);
  if (!made.ok) throw new Error(noMapText(map.recipe));
  return createGridWithTerrain(sizeOf(map.recipe), made.battlefield.hexes);
}

/**
 * How many spares a unit opens with: none with C3, because a network forms from
 * the whole roster, waiting units included.
 */
function sparesOf(unit: IGameUnit, design: IAdaptedUnit): number {
  const { c3Equipment } = design;
  const state = createInitialUnitState(unit, { q: 0, r: 0 });
  return c3RolesForUnit({ ...state, c3Equipment }).length > 0 ? 0 : SPARES_EACH;
}

/**
 * The unit, then its spares: copies under `<id>-spare-1` and on, which arrive on
 * a turn no battle reaches.
 */
function withSpares(unit: IGameUnit, design: IAdaptedUnit) {
  const numbers = Array.from({ length: sparesOf(unit, design) }, (_, i) => i);
  return [
    { unit, design },
    ...numbers.map((number) => {
      const id = spareId(unit.id, number + 1);
      return {
        unit: { ...unit, id, arrivesOnTurn: SPARE_ARRIVAL },
        design: { ...design, id },
      };
    }),
  ];
}

/** The two sides as the battle names them, `player` starting south. */
export function sandboxGameUnits(
  player: ISandboxSetup['player'],
  opponent: ISandboxSetup['opponent'],
): IGameUnit[] {
  return withForceLeaders([
    ...player.map((selection, index) =>
      skirmishGameUnit(selection, GameSide.Player, index),
    ),
    ...opponent.map((selection, index) =>
      skirmishGameUnit(selection, GameSide.Opponent, index),
    ),
  ]);
}

/** A new battle from the setup, with no turn limit. */
export async function createSandboxBattle(
  setup: ISandboxSetup,
): Promise<InteractiveSession> {
  if (!hasBothSides(setup))
    throw new Error('Choose at least one unit for each side.');
  const gameUnits = sandboxGameUnits(setup.player, setup.opponent);
  return sandboxSession(setup, gameUnits, await loadSandboxUnits(gameUnits));
}

/**
 * That battle from units already loaded, `designs` in the order of `gameUnits`.
 * It reads no file, so a worker can build it.
 */
export function sandboxSession(
  setup: Pick<ISandboxSetup, 'map' | 'seed' | 'finishCrippled'>,
  gameUnits: readonly IGameUnit[],
  designs: readonly IAdaptedUnit[],
): InteractiveSession {
  const tunnel = setup.map.kind === 'river-tunnel';
  const engine = createLiveBattleEngine({
    seed: setup.seed,
    turnLimit: 0,
    grid: sandboxGround(setup.map),
    optionalRules: [
      // On unless the setup says not to.
      ...(setup.finishCrippled === false ? [] : [AI_FINISHES_CRIPPLED]),
      ...(tunnel ? [MEKSTATION_TUNNELS] : []),
    ],
    ...(tunnel && { mission: RIVER_TUNNEL_MISSION }),
    // A generated map has water and woods on its start rows as anywhere else.
    preferOpenStarts: setup.map.kind === 'generated',
  });
  const roster = gameUnits.flatMap((unit, i) => withSpares(unit, designs[i]!));
  const designsOf = (side: GameSide) =>
    roster.flatMap(({ unit, design }) => (unit.side === side ? design : []));
  return engine.createInteractiveSession(
    designsOf(GameSide.Player),
    designsOf(GameSide.Opponent),
    roster.map(({ unit }) => unit),
    undefined,
    { id: SANDBOX_BATTLE_ID },
  );
}
