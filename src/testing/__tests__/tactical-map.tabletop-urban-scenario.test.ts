/**
 * Street-scale Tabletop benchmark board (`?scenario=tabletop-urban`).
 *
 * The board is a fixture for advisory pan/zoom evidence, so its shape is the
 * contract: a radius-14 board (631 playable hexes) with every hex described,
 * several elevation levels, woods and buildings, and 24 distinct, visible
 * miniatures. Nothing here measures time, memory or node counts.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { MapMovementKind } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.types';

import { GameSide, TerrainType } from '@/types/gameplay';
import { hexesInRange } from '@/utils/gameplay/hexMath';

import {
  resolveTacticalMapE2EHarnessConfig,
  TacticalMapHarnessLayout,
} from '../tactical-map.e2e-harness-config';
import {
  buildTacticalMapTabletopUrbanHexTerrain,
  TACTICAL_MAP_TABLETOP_URBAN_SCENARIO,
  tacticalMapTabletopUrbanHexTerrain,
  tacticalMapTabletopUrbanRadius,
  tacticalMapTabletopUrbanTokens,
  tacticalMapTabletopUrbanViewProps,
} from '../tactical-map.tabletop-urban-scenario';

const key = (c: { q: number; r: number }) => `${c.q},${c.r}`;
const legend: MapMovementKind = 'run';

describe('tabletop-urban scenario board', () => {
  it('describes every hex of a radius-14 board exactly once', () => {
    expect(tacticalMapTabletopUrbanRadius).toBe(14);
    const board = hexesInRange({ q: 0, r: 0 }, 14).map(key);
    expect(board).toHaveLength(631);

    const described = tacticalMapTabletopUrbanHexTerrain.map((t) =>
      key(t.coordinate),
    );
    expect(new Set(described).size).toBe(described.length);
    expect(new Set(described)).toEqual(new Set(board));
  });

  it('is deterministic', () => {
    expect(buildTacticalMapTabletopUrbanHexTerrain()).toEqual(
      tacticalMapTabletopUrbanHexTerrain,
    );
  });

  it('spans several elevations with woods, buildings, roads and water', () => {
    const elevations = new Set(
      tacticalMapTabletopUrbanHexTerrain.map((t) => t.elevation),
    );
    expect(elevations.size).toBeGreaterThanOrEqual(4);
    expect(Math.min(...elevations)).toBeLessThan(0);

    const count = (type: TerrainType) =>
      tacticalMapTabletopUrbanHexTerrain.filter((t) =>
        t.features.some((f) => f.type === type),
      ).length;
    expect(count(TerrainType.Building)).toBeGreaterThanOrEqual(40);
    expect(count(TerrainType.LightWoods)).toBeGreaterThan(0);
    expect(count(TerrainType.HeavyWoods)).toBeGreaterThan(0);
    expect(count(TerrainType.Road)).toBeGreaterThan(0);
    expect(count(TerrainType.Water)).toBeGreaterThan(0);

    const buildingLevels = new Set(
      tacticalMapTabletopUrbanHexTerrain.flatMap((t) =>
        t.features
          .filter((f) => f.type === TerrainType.Building)
          .map((f) => f.level),
      ),
    );
    expect(buildingLevels.size).toBeGreaterThanOrEqual(3);
  });

  it('places 24 visible miniatures, 12 per side, on distinct board hexes', () => {
    const board = new Set(hexesInRange({ q: 0, r: 0 }, 14).map(key));
    expect(tacticalMapTabletopUrbanTokens).toHaveLength(24);

    const ids = tacticalMapTabletopUrbanTokens.map((t) => t.unitId);
    expect(new Set(ids).size).toBe(24);
    const hexes = tacticalMapTabletopUrbanTokens.map((t) => key(t.position));
    expect(new Set(hexes).size).toBe(24);
    for (const hex of hexes) expect(board.has(hex)).toBe(true);

    const sides = tacticalMapTabletopUrbanTokens.map((t) => t.side);
    expect(sides.filter((s) => s === GameSide.Player)).toHaveLength(12);
    expect(sides.filter((s) => s === GameSide.Opponent)).toHaveLength(12);
    for (const token of tacticalMapTabletopUrbanTokens) {
      expect(token.fogStatus).toBeUndefined();
      expect(token.isDestroyed).toBe(false);
    }
    expect(
      tacticalMapTabletopUrbanTokens.filter((t) => t.isSelected),
    ).toHaveLength(1);
  });

  it('places no miniature in water deeper than its feet', () => {
    const byHex = new Map(
      tacticalMapTabletopUrbanHexTerrain.map((t) => [key(t.coordinate), t]),
    );
    for (const token of tacticalMapTabletopUrbanTokens) {
      const terrain = byHex.get(key(token.position))!;
      expect(terrain.features.some((f) => f.type === TerrainType.Water)).toBe(
        false,
      );
    }
  });
});

describe('tabletop-urban harness config', () => {
  it('resolves the street-scale board with a full-viewport frame', () => {
    const config = resolveTacticalMapE2EHarnessConfig(
      TACTICAL_MAP_TABLETOP_URBAN_SCENARIO,
      legend,
    );
    expect(TACTICAL_MAP_TABLETOP_URBAN_SCENARIO).toBe('tabletop-urban');
    expect(config.mapRadius).toBe(14);
    expect(config.layout).toBe(TacticalMapHarnessLayout.FullViewport);
    expect(config.tokens).toBe(tacticalMapTabletopUrbanTokens);
    expect(config.hexTerrain).toBe(tacticalMapTabletopUrbanHexTerrain);
    expect(config.targetUnitId).toBeNull();
    expect(config.movementRange).toBeUndefined();
    expect(config.highlightPath).toBeUndefined();
    expect(config.mpLegend).toBeUndefined();
    expect(Object.keys(config.combatState.units).sort()).toEqual(
      tacticalMapTabletopUrbanTokens.map((t) => t.unitId).sort(),
    );
    const selected = tacticalMapTabletopUrbanTokens.find((t) => t.isSelected)!;
    expect(config.selectedHex).toEqual(selected.position);
  });

  it.each(['', 'large-topdown-legibility', 'vehicle-mixed-chin-body-pivot'])(
    'keeps the standard frame for scenario %p',
    (scenario) => {
      expect(resolveTacticalMapE2EHarnessConfig(scenario, legend).layout).toBe(
        TacticalMapHarnessLayout.Standard,
      );
    },
  );
});

describe('tabletop-urban play view', () => {
  it('starts the play view in Tabletop without coordinate labels', () => {
    expect(
      tacticalMapTabletopUrbanViewProps(
        TACTICAL_MAP_TABLETOP_URBAN_SCENARIO,
        'play',
      ),
    ).toEqual({ projectionMode: 'tabletop', showCoordinates: false });
  });

  it.each([
    [TACTICAL_MAP_TABLETOP_URBAN_SCENARIO, undefined],
    [TACTICAL_MAP_TABLETOP_URBAN_SCENARIO, 'Play'],
    ['', 'play'],
    ['large-topdown-legibility', 'play'],
  ])(
    'keeps the baseline view for scenario %p with view %p',
    (scenario, view) => {
      expect(tacticalMapTabletopUrbanViewProps(scenario, view)).toEqual({
        projectionMode: undefined,
        showCoordinates: true,
      });
    },
  );
});
