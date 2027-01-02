import { useCallback, useEffect, useState } from 'react';

import type { StartsOnMap } from '@/components/gameplay/DeploymentZonePreview';
import type { IMapConfiguration } from '@/types/encounter';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { recordOfSize, sizeOfGrid } from '@/utils/gameplay/boardShape';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { missionVictoryToken } from '@/utils/gameplay/objectives/missionCondition';
import { skirmishGameUnit } from '@/utils/gameplay/preBattleSessionBuilder';
import { seedHexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';
import { logger } from '@/utils/logger';

type Selections = readonly ISkirmishUnitSelection[];

/** A picked unit as the battle records it, with how it moves. */
async function startingUnit(unit: IGameUnit): Promise<IGameUnit> {
  const { side, gunnery, piloting } = unit;
  const adapted = await adaptUnit(unit.unitRef, { side, gunnery, piloting });
  return adapted
    ? gameUnitsWithAdaptedCombatSeeds(
        [unit],
        [{ ...adapted, id: unit.id }],
        [],
      )[0]!
    : unit;
}

/** The units of a side; while none is picked, `slots` 'Mechs. */
function unitsOf(side: GameSide, picked: Selections, slots: number) {
  const units = picked.length
    ? picked
    : Array.from({ length: slots }, (_, slot) => ({
        unitId: `slot-${slot}`,
        designation: '',
        tonnage: 0,
        bv: 0,
        pilot: null,
      }));
  return units.map((unit, index) => skirmishGameUnit(unit, side, index));
}

/**
 * Where the picked units start on a map, read from the battle a launch would
 * open with them. Until a unit's file is loaded it counts as a 'Mech.
 */
export function useSkirmishStarts(
  player: Selections,
  opponent: Selections,
  slots: number,
  hiddenInformation?: IMapConfiguration['hiddenInformation'],
  /** On a generated map units start on dry, open ground, as the launch does. */
  isGenerated = false,
): StartsOnMap {
  const [loaded, setLoaded] = useState<{
    readonly player: Selections;
    readonly opponent: Selections;
    readonly units: readonly IGameUnit[];
  }>();
  useEffect(() => {
    const picked = [
      ...(player.length ? unitsOf(GameSide.Player, player, slots) : []),
      ...(opponent.length ? unitsOf(GameSide.Opponent, opponent, slots) : []),
    ];
    if (picked.length === 0) return undefined;
    let current = true;
    Promise.all(picked.map(startingUnit)).then(
      (units) => {
        if (current) setLoaded({ player, opponent, units });
      },
      (error: unknown) => {
        logger.warn('The preview could not load the picked units', error);
      },
    );
    return () => {
      current = false;
    };
  }, [player, opponent, slots]);

  return useCallback<StartsOnMap>(
    (grid, mission) => {
      const known = new Map(
        loaded?.player === player && loaded.opponent === opponent
          ? loaded.units.map((unit) => [unit.id, unit])
          : [],
      );
      const units = [
        ...unitsOf(GameSide.Player, player, slots),
        ...unitsOf(GameSide.Opponent, opponent, slots),
      ].map((unit) => known.get(unit.id) ?? unit);
      const { currentState } = createGameSession(
        {
          ...recordOfSize(sizeOfGrid(grid)),
          deployRow: soloHiddenOpening(hiddenInformation, grid.config.radius)
            ?.deployRow,
          turnLimit: 0,
          victoryConditions: [
            mission ? missionVictoryToken(mission) : 'elimination',
          ],
          optionalRules: [],
        },
        units,
        {
          sequencedTurns: true,
          hexTerrain: seedHexTerrainFromGrid(grid),
          preferOpenStarts: isGenerated,
        },
      );
      return Object.values(currentState.units);
    },
    [player, opponent, slots, loaded, hiddenInformation, isGenerated],
  );
}
