import type { IHexTerrain, IUnitToken } from '@/types/gameplay';

import { HEX_COLORS } from '@/constants/hexMap';
import { TERRAIN_COLORS, WATER_DEPTH_COLORS } from '@/constants/terrain';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TerrainType, TokenUnitType } from '@/types/gameplay';

import {
  buildBoard3D,
  buildTokens3D,
  fitCameraDistance,
  headingToAzimuth,
  hexToWorld,
  LEVEL_HEIGHT,
  nearestHeading,
  normaliseHeading,
  shortestTurn,
  terrainColour,
} from '../battleView3d.model';

function terrain(
  q: number,
  r: number,
  elevation: number,
  type: TerrainType = TerrainType.Clear,
  level = 0,
): IHexTerrain {
  return {
    coordinate: { q, r },
    elevation,
    features: type === TerrainType.Clear ? [] : [{ type, level }],
  } as IHexTerrain;
}

function token(overrides: Partial<IUnitToken>): IUnitToken {
  return {
    unitId: 'u1',
    name: 'Unit 1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'U1',
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

describe('hexToWorld', () => {
  it('uses the flat-top layout of hexToPixel with size 1', () => {
    expect(hexToWorld({ q: 0, r: 0 })).toEqual({ x: 0, z: 0 });
    const east = hexToWorld({ q: 2, r: -1 });
    expect(east.x).toBeCloseTo(3);
    expect(east.z).toBeCloseTo(0);
    // North (r - 1) is world -z.
    expect(hexToWorld({ q: 0, r: -1 }).z).toBeCloseTo(-Math.sqrt(3));
  });
});

describe('buildBoard3D', () => {
  it('covers every hex in the radius and treats missing terrain as clear level 0', () => {
    const board = buildBoard3D(2, [terrain(1, 0, 2)]);
    expect(board.hexes).toHaveLength(19);
    const raised = board.byKey.get('1,0');
    expect(raised?.topY).toBeCloseTo(2 * LEVEL_HEIGHT);
    const plain = board.byKey.get('0,0');
    expect(plain?.topY).toBe(0);
    expect(plain?.terrainType).toBe(TerrainType.Clear);
    expect(board.floorY).toBeLessThan(0);
  });

  it('includes terrain hexes outside the radius instead of dropping them', () => {
    const board = buildBoard3D(1, [terrain(5, 0, 0)]);
    expect(board.hexes).toHaveLength(8);
    expect(board.byKey.has('5,0')).toBe(true);
    expect(board.extent).toBeCloseTo(Math.hypot(7.5, (5 * Math.sqrt(3)) / 2));
  });

  it('sinks the floor of water hexes by depth and keeps the surface at elevation', () => {
    const board = buildBoard3D(0, [terrain(0, 0, 1, TerrainType.Water, 2)]);
    const water = board.byKey.get('0,0');
    expect(water?.topY).toBeCloseTo(-LEVEL_HEIGHT);
    expect(water?.waterSurfaceY).toBeCloseTo(LEVEL_HEIGHT);
    expect(board.floorY).toBeLessThan(water?.topY ?? 0);
  });

  it('scatters trees only in woods', () => {
    const board = buildBoard3D(1, [
      terrain(0, 0, 0, TerrainType.HeavyWoods, 1),
      terrain(1, 0, 0, TerrainType.LightWoods, 1),
    ]);
    expect(board.byKey.get('0,0')?.treeCount).toBe(6);
    expect(board.byKey.get('1,0')?.treeCount).toBe(3);
    expect(board.byKey.get('0,1')?.treeCount).toBe(0);
  });
});

describe('terrainColour', () => {
  it('uses the SVG terrain palette and water depth colours', () => {
    expect(terrainColour(terrain(0, 0, 0, TerrainType.Sand, 1))).toBe(
      TERRAIN_COLORS[TerrainType.Sand],
    );
    expect(terrainColour(terrain(0, 0, 0, TerrainType.Water, 2))).toBe(
      WATER_DEPTH_COLORS[2],
    );
    expect(terrainColour(undefined)).toBe(HEX_COLORS.hexFill);
  });

  it('darkens higher ground', () => {
    const low = terrainColour(terrain(0, 0, 0, TerrainType.Sand, 1));
    const high = terrainColour(terrain(0, 0, 3, TerrainType.Sand, 1));
    expect(high).not.toBe(low);
    expect(Number.parseInt(high.slice(1, 3), 16)).toBeLessThan(
      Number.parseInt(low.slice(1, 3), 16),
    );
  });
});

describe('buildTokens3D', () => {
  const board = buildBoard3D(3, [terrain(1, 1, 2)]);

  it('colours by side with the SVG token palette and stands on the hex top', () => {
    const [player, opponent] = buildTokens3D(
      [
        token({ unitId: 'p', position: { q: 1, r: 1 } }),
        token({ unitId: 'o', side: GameSide.Opponent }),
      ],
      board,
    );
    expect(player.bodyColour).toBe(HEX_COLORS.playerToken);
    expect(player.baseY).toBeCloseTo(2 * LEVEL_HEIGHT);
    expect(opponent.bodyColour).toBe(HEX_COLORS.opponentToken);
    expect(opponent.ringColour).toBe(HEX_COLORS.opponentToken);
  });

  it('marks selection and targets on the ring like the SVG token ring', () => {
    const [selected, target] = buildTokens3D(
      [
        token({ unitId: 's', isSelected: true }),
        token({
          unitId: 't',
          side: GameSide.Opponent,
          isValidTarget: true,
        }),
      ],
      board,
    );
    expect(selected.isSelected).toBe(true);
    expect(selected.ringColour).toBe('#fbbf24');
    expect(target.ringColour).toBe('#f87171');
  });

  it('places last-known contacts at their last known position, dimmed', () => {
    const [contact] = buildTokens3D(
      [
        token({
          unitId: 'c',
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
          lastKnownPosition: { q: 1, r: 1 },
          fogStatus: 'lastKnown',
        }),
      ],
      board,
    );
    expect(contact.hex).toEqual({ q: 1, r: 1 });
    expect(contact.dimmed).toBe(true);
  });

  it('scales by weight class, adds pods to heavies and turns with facing', () => {
    const [light, assault] = buildTokens3D(
      [
        token({ unitId: 'l', weightClass: WeightClass.LIGHT }),
        token({
          unitId: 'a',
          weightClass: WeightClass.ASSAULT,
          facing: Facing.South,
        }),
      ],
      board,
    );
    expect(light.scale).toBeLessThan(assault.scale);
    expect(light.hasShoulderPods).toBe(false);
    expect(assault.hasShoulderPods).toBe(true);
    expect(assault.rotationY).toBeCloseTo(-Math.PI);
  });

  it('gives non-mech units their own generic shapes', () => {
    const [vehicle, infantry] = buildTokens3D(
      [
        token({ unitId: 'v', unitType: TokenUnitType.Vehicle }),
        token({
          unitId: 'i',
          unitType: TokenUnitType.Infantry,
          infantryCount: 28,
          platoonCount: 1,
        } as Partial<IUnitToken>),
      ],
      board,
    );
    expect(vehicle.shape).toBe('vehicle');
    expect(infantry.shape).toBe('small');
  });
});

describe('camera headings', () => {
  it('maps heading step k to k * 60 degrees', () => {
    expect(headingToAzimuth(0)).toBe(0);
    expect(headingToAzimuth(3)).toBeCloseTo(Math.PI);
  });

  it('wraps steps into 0..5', () => {
    expect(normaliseHeading(-1)).toBe(5);
    expect(normaliseHeading(6)).toBe(0);
    expect(normaliseHeading(13)).toBe(1);
  });

  it('snaps a free azimuth to the nearest heading', () => {
    expect(nearestHeading(0.4)).toBe(0);
    expect(nearestHeading(0.6)).toBe(1);
    expect(nearestHeading(-0.6)).toBe(5);
    expect(nearestHeading(Math.PI * 4 + 0.1)).toBe(0);
  });

  it('turns the short way round', () => {
    expect(shortestTurn(0, (5 * Math.PI) / 3)).toBeCloseTo(-Math.PI / 3);
    expect(shortestTurn((5 * Math.PI) / 3, 0)).toBeCloseTo(Math.PI / 3);
    expect(shortestTurn(Math.PI * 4, Math.PI / 3)).toBeCloseTo(Math.PI / 3);
  });

  it('fits the camera to the board size within bounds', () => {
    expect(fitCameraDistance(0)).toBe(10);
    expect(fitCameraDistance(20)).toBeCloseTo(44);
    expect(fitCameraDistance(1000)).toBe(90);
  });
});
