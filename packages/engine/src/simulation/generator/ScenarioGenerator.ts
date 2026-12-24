import type { IMapPreset } from '@/types/scenario/ScenarioInterfaces';

import {
  type IUnitTemplate,
  UNIT_TEMPLATES,
} from '@/constants/scenario/unitTemplates';
import {
  type IGameSession,
  type IGameState,
  type IGameUnit,
  type IUnitGameState,
  GamePhase,
  GameStatus,
  GameSide,
  LockState,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  type IHexGrid,
  type IHex,
  type IHexCoordinate,
  type Facing,
  MovementType,
} from '@/types/gameplay/HexGridInterfaces';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { itemAt } from '@/utils/indexed';

import type { SeededRandom } from '../core/SeededRandom';
import type { ISimulationConfig } from '../core/types';

import { WeightedTable } from '../core/WeightedTable';
import { simulationDeployment } from '../deployment';
import {
  createGridFromMapPreset,
  generatePresetTerrainTiles,
} from '../presetTerrain';
import { simulationBattleConfig } from '../simulationBattleConfig';

/**
 * Per `polish-wave-6.2-gaps` (gap #12, closes PT-003): the default turn
 * limit for a scenario scales with map radius so larger maps don't hit
 * the static 50-turn draw cap before forces can engage. r12 stays at 50
 * (max-pinned); r20 becomes 80; r25 becomes 100.
 *
 * Callers that need a fixed `turnLimit` continue to pass it through
 * `ISimulationConfig.turnLimit` directly — this helper is only consumed
 * at the boundary where a caller has no opinion (the swarm runner, the
 * quick-game default, etc.).
 */
export function defaultTurnLimit(mapRadius: number): number {
  return Math.max(50, mapRadius * 4);
}

export function createDefaultUnitWeights(): WeightedTable<IUnitTemplate> {
  const table = new WeightedTable<IUnitTemplate>();
  table.add(40, UNIT_TEMPLATES[0]);
  table.add(30, UNIT_TEMPLATES[1]);
  table.add(20, UNIT_TEMPLATES[2]);
  table.add(10, UNIT_TEMPLATES[3]);
  return table;
}

export function createDefaultTerrainWeights(): WeightedTable<string> {
  const table = new WeightedTable<string>();
  table.add(80, 'clear');
  table.add(10, 'light_woods');
  table.add(5, 'heavy_woods');
  table.add(5, 'rough');
  return table;
}

export class ScenarioGenerator {
  constructor(
    private readonly unitWeights: WeightedTable<IUnitTemplate>,
    private readonly terrainWeights: WeightedTable<string>,
  ) {}

  generate(config: ISimulationConfig, random: SeededRandom): IGameSession {
    const gameConfig = simulationBattleConfig(config, config.seed);
    // Terrain generation precedes force selection on the scenario RNG stream.
    this.generateMap(config.mapRadius, random, config);

    const playerUnits = this.generateForce(
      GameSide.Player,
      config.unitCount.player,
      random,
    );
    const opponentUnits = this.generateForce(
      GameSide.Opponent,
      config.unitCount.opponent,
      random,
    );

    const allUnits = [...playerUnits, ...opponentUnits];
    const gameUnits = this.createGameUnits(allUnits);

    const { placements, objectives } = simulationDeployment(config, gameUnits);
    const unitStates: Record<string, IUnitGameState> = {};
    gameUnits.forEach((unit, index) => {
      const { position, facing } = itemAt(placements, index);
      unitStates[unit.id] = this.createUnitGameState(
        unit,
        position,
        facing,
        this.findTemplateByName(unit.name),
      );
    });

    const gameState: IGameState = {
      gameId: `sim-${config.seed}`,
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.Initiative,
      activationIndex: 0,
      units: unitStates,
      rangedRules: gameConfig.houseRules!.values,
      turnEvents: [],
      ...(Object.keys(objectives).length > 0 ? { objectives } : {}),
    };

    const now = new Date().toISOString();

    return {
      id: `sim-${config.seed}`,
      createdAt: now,
      updatedAt: now,
      config: gameConfig,
      units: gameUnits,
      events: [],
      currentState: gameState,
    };
  }

  /**
   * Build the hex grid. When the simulation config supplies a `mapPreset`
   * (`add-procedural-map-variety`), terrain is generated procedurally with
   * the preset's feature directives overlaid on base biome generation, so
   * the map carries clustered woods, buildings, roads, and pavement. Terrain
   * is seeded from `config.seed`, keeping the map a deterministic function of
   * the simulation seed. Without a preset the legacy weighted-table terrain
   * is used unchanged.
   */
  private generateMap(
    radius: number,
    random: SeededRandom,
    config: ISimulationConfig,
  ): IHexGrid {
    if (config.mapPreset) {
      return createGridFromMapPreset(radius, config.mapPreset, config.seed);
    }

    const hexes = new Map<string, IHex>();
    for (let q = -radius; q <= radius; q++) {
      for (let r = -radius; r <= radius; r++) {
        if (Math.abs(q + r) <= radius) {
          const key = `${q},${r}`;
          const terrain =
            this.terrainWeights.select(() => random.next()) ?? 'clear';
          hexes.set(key, {
            coord: { q, r },
            occupantId: null,
            terrain,
            elevation: 0,
          });
        }
      }
    }

    return {
      config: { radius },
      hexes,
    };
  }

  /**
   * Generate procedural terrain for a hex-radius map from a map preset and
   * return it keyed by `"q,r"`. The preset describes a hex-radius scenario
   * map; the terrain generator works on a rectangular grid, so a `radius` of
   * `R` is generated as a `(2R + 1) × (2R + 1)` grid and each axial hex
   * `(q, r)` maps to grid index `(q + R, r + R)`.
   *
   * Exposed (not `private`) as a deterministic, terrain-inspectable seam for
   * tests — the assembled `IGameSession` does not surface the hex grid.
   */
  generatePresetTerrain(
    radius: number,
    preset: IMapPreset,
    seed: number,
  ): Map<string, string> {
    const tiles = generatePresetTerrainTiles(radius, preset, seed);
    const terrainByKey = new Map<string, string>();
    for (const hex of tiles) {
      const type = hex.features[0]?.type ?? TerrainType.Clear;
      terrainByKey.set(`${hex.coordinate.q},${hex.coordinate.r}`, type);
    }
    return terrainByKey;
  }

  private generateForce(
    side: GameSide,
    count: number,
    random: SeededRandom,
  ): { template: IUnitTemplate; side: GameSide }[] {
    const units: { template: IUnitTemplate; side: GameSide }[] = [];

    for (let i = 0; i < count; i++) {
      const template = this.unitWeights.select(() => random.next());
      if (template) {
        units.push({ template, side });
      }
    }

    return units;
  }

  private createGameUnits(
    unitData: { template: IUnitTemplate; side: GameSide }[],
  ): IGameUnit[] {
    return unitData.map((data, index) => {
      const id = `${data.side}-unit-${index + 1}`;
      return {
        id,
        name: data.template.name,
        side: data.side,
        unitRef: data.template.name.toLowerCase().replace(/\s+/g, '-'),
        pilotRef: `pilot-${id}`,
        gunnery: 4,
        piloting: 5,
      };
    });
  }

  private findTemplateByName(name: string): IUnitTemplate | null {
    return UNIT_TEMPLATES.find((t) => t.name === name) || null;
  }

  private createUnitGameState(
    unit: IGameUnit,
    position: IHexCoordinate,
    facing: Facing,
    template: IUnitTemplate | null,
  ): IUnitGameState {
    const defaultArmor: Record<string, number> = {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    };

    const defaultStructure: Record<string, number> = {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    };

    return {
      id: unit.id,
      side: unit.side,
      position,
      facing,
      secondaryFacing: facing,
      heat: 0,
      movementThisTurn: MovementType.Stationary,
      hexesMovedThisTurn: 0,
      armor: template ? { ...template.armor } : defaultArmor,
      structure: template ? { ...template.structure } : defaultStructure,
      destroyedLocations: [],
      destroyedEquipment: [],
      ammo: {},
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
      hasRetreated: false,
      hasEjected: false,
      lockState: LockState.Pending,
    };
  }
}
