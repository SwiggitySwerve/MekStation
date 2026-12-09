// THROWAWAY SPIKE (1.4.1, 2026-12-09). Never merged.
// One scenario fed to both the isometric SVG board and the 3D view so the
// comparison is like for like: same IHexTerrain[] and IUnitToken[] shapes the
// tactical map already consumes.
import type { IHexCoordinate, IHexTerrain, IUnitToken } from '@/types/gameplay';

import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TerrainType, TokenUnitType } from '@/types/gameplay';
import { coordToKey, hexDistance, hexSpiral } from '@/utils/gameplay/hexMath';

// Radius 13 = 547 hexes, the hex count of two 16x17 MegaMek mapsheets (544).
export const SPIKE_BOARD_RADIUS = 13;

const ORIGIN = { q: 0, r: 0 };

function boardHexes(radius: number): IHexCoordinate[] {
  const out: IHexCoordinate[] = [];
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (hexDistance(ORIGIN, { q, r }) <= radius) out.push({ q, r });
    }
  }
  return out;
}

const LAKE = { q: -6, r: 5 };
const WOODS = [
  { q: 5, r: -6 },
  { q: -4, r: -3 },
  { q: 8, r: 1 },
  { q: -9, r: 9 },
  { q: 1, r: 3 },
];
const ROUGH = [
  { q: 10, r: -9 },
  { q: -1, r: -10 },
];

function hillElevation({ q, r }: IHexCoordinate): number {
  const e =
    2.1 * Math.sin(q * 0.33 + 0.6) * Math.cos(r * 0.29 - 0.2) +
    1.4 * Math.sin((q + r) * 0.21 + 1.1) +
    0.6;
  return Math.max(0, Math.min(4, Math.round(e)));
}

function terrainFor(hex: IHexCoordinate): IHexTerrain {
  const lakeDistance = hexDistance(hex, LAKE);
  if (lakeDistance <= 2) {
    const depth = lakeDistance === 0 ? 2 : lakeDistance === 1 ? 2 : 1;
    return {
      coordinate: hex,
      elevation: -depth,
      features: [{ type: TerrainType.Water, level: depth }],
    };
  }
  const elevation = hillElevation(hex);
  const woodsDistance = Math.min(...WOODS.map((w) => hexDistance(hex, w)));
  if (woodsDistance <= 1) {
    return {
      coordinate: hex,
      elevation,
      features: [{ type: TerrainType.HeavyWoods, level: 2 }],
    };
  }
  if (woodsDistance === 2) {
    return {
      coordinate: hex,
      elevation,
      features: [{ type: TerrainType.LightWoods, level: 1 }],
    };
  }
  if (ROUGH.some((c) => hexDistance(hex, c) <= 1)) {
    return {
      coordinate: hex,
      elevation,
      features: [{ type: TerrainType.Rough, level: 1 }],
    };
  }
  return {
    coordinate: hex,
    elevation,
    features: [{ type: TerrainType.Clear, level: 0 }],
  };
}

export const spikeHexTerrain: readonly IHexTerrain[] =
  boardHexes(SPIKE_BOARD_RADIUS).map(terrainFor);

const terrainByKey = new Map(
  spikeHexTerrain.map((t) => [coordToKey(t.coordinate), t]),
);

export function spikeTerrainAt(hex: IHexCoordinate): IHexTerrain | undefined {
  return terrainByKey.get(coordToKey(hex));
}

const PLAYER_CENTRES = [
  { q: -4, r: 8 },
  { q: 3, r: 5 },
  { q: 8, r: 3 },
];
const OPPONENT_CENTRES = [
  { q: 4, r: -8 },
  { q: -3, r: -5 },
  { q: -8, r: -1 },
];
const CLASSES = [
  WeightClass.LIGHT,
  WeightClass.MEDIUM,
  WeightClass.HEAVY,
  WeightClass.ASSAULT,
];
// Generic callsigns only (IP rule: no named 'Mech designs).
const CALLSIGNS = ['Lancer', 'Warden', 'Bulwark', 'Sentinel'];

function buildTokens(total: number): IUnitToken[] {
  const used = new Set<string>();
  const tokens: IUnitToken[] = [];
  for (let i = 0; i < total; i++) {
    const side = i % 2 === 0 ? GameSide.Player : GameSide.Opponent;
    const n = Math.floor(i / 2);
    const centres =
      side === GameSide.Player ? PLAYER_CENTRES : OPPONENT_CENTRES;
    const centre = centres[n % centres.length];
    const position = hexSpiral(centre, 3).find((hex) => {
      const t = spikeTerrainAt(hex);
      return (
        t !== undefined &&
        !used.has(coordToKey(hex)) &&
        !t.features.some((f) => f.type === TerrainType.Water)
      );
    });
    if (!position) throw new Error(`no free hex near ${coordToKey(centre)}`);
    used.add(coordToKey(position));
    const weightClass = CLASSES[n % CLASSES.length];
    const prefix = side === GameSide.Player ? 'Blue' : 'Red';
    const number = String(n + 1).padStart(2, '0');
    tokens.push({
      unitId: `${prefix.toLowerCase()}-${number}`,
      name: `${prefix} ${CALLSIGNS[n % CALLSIGNS.length]} ${number}`,
      designation: `${prefix[0]}-${number}`,
      side,
      position,
      facing: side === GameSide.Player ? Facing.North : Facing.South,
      isSelected: false,
      isValidTarget: side === GameSide.Opponent,
      isDestroyed: false,
      unitType: TokenUnitType.Mech,
      weightClass,
    });
  }
  return tokens;
}

const ALL_TOKENS = buildTokens(24);

export const SPIKE_UNIT_COUNTS = [8, 16, 24] as const;

/** First N of the 24 so every count keeps the same placements (balanced sides). */
export function spikeTokens(count: number): readonly IUnitToken[] {
  return ALL_TOKENS.slice(0, Math.max(2, Math.min(24, count)));
}
