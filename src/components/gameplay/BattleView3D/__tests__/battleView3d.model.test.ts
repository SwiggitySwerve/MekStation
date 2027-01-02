import type { IHexTerrain, IUnitToken } from '@/types/gameplay';

import { HEX_COLORS } from '@/constants/hexMap';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TerrainType, TokenUnitType } from '@/types/gameplay';
import { boardHexes } from '@/utils/gameplay/boardShape';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { orbitLabels } from '../../overlays/OrbitLabels';
import { tabletopSurfaceFor } from '../../tabletop/TabletopTile.surface';
import {
  ACTIVE_TARGET_RING_COLOR,
  SECONDARY_TARGET_RING_COLOR,
} from '../../UnitToken/tokenVisuals';
import {
  boardGroundColour,
  buildBoard3D,
  buildTokens3D,
  fitCameraDistance,
  furthestDistance,
  inspectionDistance,
  headingToAzimuth,
  hexToWorld,
  LEVEL_HEIGHT,
  lockedTargetPulse,
  nearestHeading,
  orbitFocus,
  orbitFrame,
  restingPolarAngle,
  PULSE_PERIOD_S,
  normaliseHeading,
  shortestTurn,
  STATIC_RING_PULSE,
  TARGET_MARK_COLOURS,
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
  /** @spec docs/features/playing-a-battle.md */
  it('keeps the underlying material, shore and continuing road on a bridge', () => {
    const bridge = {
      ...terrain(-1, 0, 0, TerrainType.Water, 2),
      features: [
        { type: TerrainType.Water, level: 2 },
        { type: TerrainType.Bridge, level: 1 },
      ],
    };
    const cells = [
      bridge,
      terrain(-1, -1, 0, TerrainType.Road, 1),
      terrain(-1, 1, 0, TerrainType.Pavement, 1),
      terrain(0, 0, 0, TerrainType.Water, 1),
    ];
    const board = buildBoard3D(2, cells);
    const crossing = board.byKey.get('-1,0')!;
    expect(crossing.surface).toMatchObject({
      kind: 'deepWater',
      bridge: true,
      road: true,
      water: true,
    });
    expect(crossing.links).toEqual([0, 3]);
    expect(crossing.shores).toEqual([1, 2, 3, 4, 5]);
    expect(crossing.waterSurfaceY).toBe(0);
    expect(crossing.topY).toBe(0);
    expect(
      buildTokens3D([token({ position: bridge.coordinate })], board)[0].baseY,
    ).toBeGreaterThan(crossing.topY);
    expect(board.byKey.get('-1,1')!.links).toEqual([]);
    expect(board.byKey.get('0,0')!.shores).toEqual([0, 1, 2, 4, 5]);
    expect(buildBoard3D(2, [...cells].reverse()).byKey.get('-1,0')).toEqual(
      crossing,
    );
  });

  it('keeps isolated roads running north to south and ordinary land dry', () => {
    const map = buildBoard3D(1, [terrain(0, 0, 0, TerrainType.Road, 1)]);
    expect(map.byKey.get('0,0')!.links).toEqual([0, 3]);
    const clear = map.byKey.get('0,1')!;
    expect(clear.surface.kind).toBe('grass');
    expect(clear.links).toEqual([]);
    expect(clear.shores).toEqual([]);
  });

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

  it('scatters trees in jungle by its level, as in woods', () => {
    const board = buildBoard3D(1, [
      terrain(0, 0, 0, TerrainType.Jungle, 1),
      terrain(1, 0, 0, TerrainType.Jungle, 2),
      terrain(0, 1, 0, TerrainType.Jungle, 3),
    ]);
    expect(board.byKey.get('0,0')?.treeCount).toBe(3);
    expect(board.byKey.get('1,0')?.treeCount).toBe(6);
    expect(board.byKey.get('0,1')?.treeCount).toBe(9);
  });

  /** @spec docs/features/playing-a-battle.md */
  it('keeps the canopy under smoke and places a unit on the ice above a lake', () => {
    const board = buildBoard3D(1, [
      {
        ...terrain(1, 0, 0),
        features: [
          { type: TerrainType.HeavyWoods, level: 1 },
          { type: TerrainType.Smoke, level: 1 },
        ],
      },
      {
        ...terrain(0, 0, 2),
        features: [
          { type: TerrainType.Water, level: 3 },
          { type: TerrainType.Ice, level: 1 },
        ],
      },
    ]);
    expect(board.byKey.get('1,0')!.treeCount).toBe(6);
    expect(board.byKey.get('0,0')!.surface.kind).toBe('ice');
    expect(board.byKey.get('0,0')!.waterSurfaceY).toBeNull();
    expect(buildTokens3D([token({})], board)[0].baseY).toBeCloseTo(
      2 * LEVEL_HEIGHT,
    );
  });

  it('scatters trees in woods and none on open ground', () => {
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
  /** @spec docs/features/playing-a-battle.md */
  it('shares the illustrated palette including relief and hidden terrain', () => {
    for (const type of [
      TerrainType.Clear,
      TerrainType.LightWoods,
      TerrainType.HeavyWoods,
      TerrainType.Water,
      TerrainType.Sand,
      TerrainType.Ice,
      TerrainType.Mines,
    ]) {
      const tile = terrain(-1, 1, 2, type, 2);
      const ground = tabletopSurfaceFor(tile.coordinate, tile);
      expect(terrainColour(tile)).toBe(ground.fill);
    }
    expect(terrainColour(terrain(0, 0, 0, TerrainType.Mines))).toBe(
      terrainColour(undefined),
    );
  });

  it('carries each map’s palette beyond the board without depending on tile order', () => {
    const snow = terrain(0, 0, 0, TerrainType.Snow, 1);
    const sand = terrain(1, 0, 0, TerrainType.Sand, 1);
    expect(boardGroundColour(buildBoard3D(0, [snow]))).toBe(
      terrainColour(snow),
    );
    expect(boardGroundColour(buildBoard3D(0, [snow]))).not.toBe(
      boardGroundColour(buildBoard3D(0, [])),
    );
    const mixed = buildBoard3D(1, [snow, sand]);
    expect(boardGroundColour(mixed)).toBe(
      boardGroundColour({ ...mixed, hexes: [...mixed.hexes].reverse() }),
    );
  });

  it('keeps clear, woods and water distinguishable (colour coding)', () => {
    const colours = new Set([
      terrainColour(undefined),
      terrainColour(terrain(0, 0, 0, TerrainType.LightWoods, 1)),
      terrainColour(terrain(0, 0, 0, TerrainType.HeavyWoods, 1)),
      terrainColour(terrain(0, 0, 0, TerrainType.Water, 1)),
    ]);
    expect(colours.size).toBe(4);
  });

  it('catches more light on raised ground', () => {
    const low = terrainColour(terrain(0, 0, 0, TerrainType.Sand, 1));
    const high = terrainColour(terrain(0, 0, 3, TerrainType.Sand, 1));
    expect(high).not.toBe(low);
    expect(Number.parseInt(high.slice(1, 3), 16)).toBeGreaterThan(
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
  });

  it('carries the active unit and visible heading into Orbit without making it a target', () => {
    const [actor, idle, wreck] = buildTokens3D(
      [
        token({
          unitId: 'actor',
          isActiveUnit: true,
          facing: Facing.Northeast,
        }),
        token({ unitId: 'idle' }),
        token({ unitId: 'wreck', isActiveUnit: true, isDestroyed: true }),
      ],
      board,
    );
    expect(actor.isActive).toBe(true);
    expect(actor.rotationY).toBeCloseTo(-Math.PI / 3);
    expect(actor.targetMark).toBeNull();
    expect(idle.isActive).toBe(false);
    expect(wreck.isActive).toBe(false);
    const selected = { ...idle, isSelected: true };
    expect(orbitFocus([selected, actor])).toBe(actor);
    expect(orbitFocus([{ ...actor, dimmed: true }, selected])).toBe(selected);
    expect(orbitFocus([wreck, { ...selected, dimmed: true }])).toBeUndefined();
  });

  it('opens higher over a portrait board without changing landscape framing', () => {
    expect(restingPolarAngle(390 / 844)).toBeLessThan(0.65);
    expect(restingPolarAngle(0.8)).toBeGreaterThan(restingPolarAngle(0.5));
    expect(restingPolarAngle(1)).toBe(0.9);
    expect(restingPolarAngle(16 / 9)).toBe(0.9);
  });

  it('repaints only the bodies when the same 3D board changes seats', () => {
    const units = [
      token({ unitId: 'host' }),
      token({ unitId: 'guest', side: GameSide.Opponent }),
    ];
    const neutral = buildTokens3D(units, board);
    const guest = buildTokens3D(units, board, undefined, GameSide.Opponent);
    expect(guest).toEqual([
      { ...neutral[0], bodyColour: HEX_COLORS.opponentToken },
      { ...neutral[1], bodyColour: HEX_COLORS.playerToken },
    ]);
  });

  it('gives untargeted units no ring; side is carried by the body', () => {
    const [player, opponent] = buildTokens3D(
      [token({ unitId: 'p' }), token({ unitId: 'o', side: GameSide.Opponent })],
      board,
    );
    expect(player.selectionRingColour).toBeNull();
    expect(player.targetMark).toBeNull();
    expect(opponent.selectionRingColour).toBeNull();
    expect(opponent.targetMark).toBeNull();
  });

  it('rings selection yellow and a valid target flat red, as the SVG does', () => {
    const [selected, valid] = buildTokens3D(
      [
        token({ unitId: 's', isSelected: true }),
        token({ unitId: 't', side: GameSide.Opponent, isValidTarget: true }),
      ],
      board,
    );
    expect(selected.selectionRingColour).toBe('#fbbf24');
    expect(valid.selectionRingColour).toBe('#f87171');
    expect(valid.targetMark).toBeNull();
  });

  it('locking a target swaps its flat ring for the locked-target marker', () => {
    const enemy = { unitId: 't', side: GameSide.Opponent, isValidTarget: true };
    const [before] = buildTokens3D([token(enemy)], board);
    const [after] = buildTokens3D(
      [token({ ...enemy, isActiveTarget: true })],
      board,
    );
    expect(before.selectionRingColour).toBe('#f87171');
    expect(before.targetMark).toBeNull();
    // The flat valid-target ring gives way to the larger pulsing red ring.
    expect(after.selectionRingColour).toBeNull();
    expect(after.targetMark).toBe('active');
    expect(TARGET_MARK_COLOURS.active).toBe(ACTIVE_TARGET_RING_COLOR);
    expect(TARGET_MARK_COLOURS.active).not.toBe(before.selectionRingColour);
  });

  it('marks a secondary target with the dashed amber ring', () => {
    const [secondary, destroyed] = buildTokens3D(
      [
        token({
          unitId: 'a',
          side: GameSide.Opponent,
          isSecondaryTarget: true,
        }),
        token({
          unitId: 'd',
          side: GameSide.Opponent,
          isActiveTarget: true,
          isDestroyed: true,
        }),
      ],
      board,
    );
    expect(secondary.targetMark).toBe('secondary');
    expect(TARGET_MARK_COLOURS.secondary).toBe(SECONDARY_TARGET_RING_COLOR);
    expect(destroyed.targetMark).toBeNull();
  });

  it('keeps the flat valid ring and no lock marker on locked non-mech units, as the SVG does', () => {
    // Only MechToken draws the lock pulse and the dashed secondary ring; the
    // other token types ring a locked or secondary target like any valid one.
    const nonMechTypes = [
      TokenUnitType.Vehicle,
      TokenUnitType.Infantry,
      TokenUnitType.BattleArmor,
      TokenUnitType.ProtoMech,
      TokenUnitType.Aerospace,
    ];
    for (const unitType of nonMechTypes) {
      const [active, secondary] = buildTokens3D(
        [
          token({
            unitId: 'a',
            unitType,
            side: GameSide.Opponent,
            isValidTarget: true,
            isActiveTarget: true,
          }),
          token({
            unitId: 's',
            unitType,
            side: GameSide.Opponent,
            isValidTarget: true,
            isSecondaryTarget: true,
          }),
        ],
        board,
      );
      expect([unitType, active.targetMark]).toEqual([unitType, null]);
      expect([unitType, active.selectionRingColour]).toEqual([
        unitType,
        '#f87171',
      ]);
      expect([unitType, secondary.targetMark]).toEqual([unitType, null]);
      expect([unitType, secondary.selectionRingColour]).toEqual([
        unitType,
        '#f87171',
      ]);
    }
  });

  it('uses the board projection target set over the token flag when given', () => {
    const tokens = [
      token({
        unitId: 'flagged',
        side: GameSide.Opponent,
        isValidTarget: true,
      }),
      token({ unitId: 'projected', side: GameSide.Opponent }),
    ];
    const [flagged, projected] = buildTokens3D(
      tokens,
      board,
      new Set(['projected']),
    );
    expect(flagged.selectionRingColour).toBeNull();
    expect(projected.selectionRingColour).toBe('#f87171');
  });

  it('fits damage and the shutdown sign inside the Orbit plate', () => {
    const tokens = [token({ unitId: 'seen', name: 'Atlas AS7-D' })];
    const pieces = buildTokens3D(tokens, board);
    const width = (shutdown: boolean, damage: string) =>
      orbitLabels(
        tokens,
        pieces,
        undefined,
        board,
        (s) => s.length * 10,
        undefined,
        new Map([
          [
            'seen',
            {
              shutdown,
              damage,
              killed: false,
              structure: false,
              unconscious: false,
            },
          ],
        ]),
      ).tags[0].width;
    expect(width(false, '-12 LA') - width(false, '')).toBe(
      ' -12 LA'.length * 10,
    );
    expect(width(true, '-12 LA')).toBeGreaterThan(width(false, '-12 LA'));
  });

  it('keeps hidden contacts out of Orbit names and same-side ordinals', () => {
    const tokens = [
      token({ unitId: 'seen', name: 'Atlas AS7-D', isActiveUnit: true }),
      token({
        unitId: 'lost',
        name: 'Atlas AS7-D',
        fogStatus: 'lastKnown',
        lastKnownPosition: { q: 0, r: -1 },
      }),
    ];
    const pieces = buildTokens3D(tokens, board);
    const labels = orbitLabels(tokens, pieces, orbitFocus(pieces), board, null);
    expect(labels.tags.map((tag) => [tag.name.full, tag.focused])).toEqual([
      ['Atlas', true],
    ]);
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

  it('draws a withheld contact as a neutral marker with no identity, pose or status', () => {
    const live = token({
      unitId: 'c',
      name: 'Secret Atlas',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
      facing: Facing.South,
      weightClass: WeightClass.ASSAULT,
      isActiveUnit: true,
      isSelected: true,
      isValidTarget: true,
      isActiveTarget: true,
    } as Partial<IUnitToken>);
    const [visible] = buildTokens3D([{ ...live, fogStatus: 'visible' }], board);
    const [contact] = buildTokens3D(
      [{ ...live, fogStatus: 'lastKnown', lastKnownPosition: { q: 1, r: 1 } }],
      board,
    );
    expect(visible.name).toBe('Secret Atlas');
    expect(visible.isActive).toBe(true);
    expect(contact.isActive).toBe(false);
    expect(visible.shape).toBe('mech');
    expect(contact.unitId).toBe('c');
    expect(contact.hex).toEqual({ q: 1, r: 1 });
    expect(contact.name).not.toContain('Atlas');
    expect(contact.shape).toBe('contact');
    expect(contact.rotationY).toBe(0);
    expect(contact.scale).not.toBe(visible.scale);
    expect(contact.hasShoulderPods).toBe(false);
    expect(contact.bodyColour).not.toBe(visible.bodyColour);
    expect(contact.selectionRingColour).toBeNull();
    expect(contact.targetMark).toBeNull();
    expect(contact.isSelected).toBe(false);
  });

  it.each([
    ['hidden', undefined],
    ['hidden', { q: 1, r: 1 }],
    ['lastKnown', undefined],
  ] as const)(
    'leaves a %s contact with no known hex (recorded: %p) out of the scene',
    (fogStatus, lastKnownPosition) => {
      const tokens3d = buildTokens3D(
        [
          token({ unitId: 'own', position: { q: 0, r: 0 } }),
          token({
            unitId: 'c',
            side: GameSide.Opponent,
            position: { q: 2, r: 0 },
            fogStatus,
            lastKnownPosition,
          }),
        ],
        board,
      );
      expect(tokens3d.map((t) => t.unitId)).toEqual(['own']);
    },
  );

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

describe('lockedTargetPulse', () => {
  const periodMs = PULSE_PERIOD_S * 1000;
  const samples = [0, 0.25, 0.5, 0.75].map((f) => f * periodMs);

  it('animates the locked ring when motion is allowed: it grows and fades, then returns', () => {
    const frames = samples.map((now) =>
      lockedTargetPulse(now, { reducedMotion: false, lockedTargets: 1 }),
    );
    expect(frames.every((frame) => frame !== null)).toBe(true);
    const [rest, , peak] = frames;
    expect(rest).toEqual(STATIC_RING_PULSE);
    expect(peak?.grow).toBeGreaterThan(1);
    expect(peak?.opacity).toBeLessThan(1);
    expect(new Set(frames.map((frame) => frame?.grow)).size).toBeGreaterThan(2);
    // Periodic: one period later it is back where it started.
    expect(
      lockedTargetPulse(periodMs * 3, {
        reducedMotion: false,
        lockedTargets: 1,
      })?.grow,
    ).toBeCloseTo(1);
  });

  it('stays static under reduced motion (no pulse, no frame requests)', () => {
    for (const now of samples) {
      expect(
        lockedTargetPulse(now, { reducedMotion: true, lockedTargets: 1 }),
      ).toBeNull();
    }
    // The ring the scene keeps drawing instead is the full-size, opaque one.
    expect(STATIC_RING_PULSE).toEqual({ grow: 1, opacity: 1 });
  });

  it('requests no frames while no target is locked', () => {
    expect(
      lockedTargetPulse(samples[2], { reducedMotion: false, lockedTargets: 0 }),
    ).toBeNull();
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

  it.each([10, 22])(
    'keeps the board of extent %i inside the horizontal field of view on a phone at any heading',
    (extent) => {
      const aspect = 390 / 844;
      const halfAngle = Math.atan(aspect * Math.tan((20 * Math.PI) / 180));
      expect(
        fitCameraDistance(extent, aspect) * Math.sin(halfAngle),
      ).toBeGreaterThanOrEqual(extent + 0.99);
    },
  );

  it('keeps edge hexes visible without jumping when the viewport crosses square', () => {
    const fits = [0.99, 1, 1.01].map((aspect) => fitCameraDistance(14, aspect));
    expect(Math.max(...fits) - Math.min(...fits)).toBeLessThan(1);
    expect(fits[1] * Math.sin(Math.PI / 9)).toBeGreaterThanOrEqual(14.99);
  });

  it('fits the camera to the board size within bounds', () => {
    expect(fitCameraDistance(0, 16 / 9)).toBe(10);
    expect(fitCameraDistance(20, 16 / 9)).toBeCloseTo(44);
    expect(fitCameraDistance(1000, 16 / 9)).toBe(90);
  });

  it.each([390 / 844, 1, 16 / 9])(
    'zooms out to the whole of every board on a screen of %f',
    (aspect) => {
      const halfAngle = Math.atan(aspect * Math.tan(Math.PI / 9));
      for (const size of Object.values(RECTANGLE_SIZES)) {
        const reach = Math.max(
          ...boardHexes(size).map((hex) => {
            const { x, z } = hexToWorld(hex);
            return Math.hypot(x, z);
          }),
        );
        expect(
          furthestDistance(reach, aspect) * Math.sin(halfAngle),
        ).toBeGreaterThan(reach + 0.99);
      }
      // No change for the boards that fitted before.
      expect(furthestDistance(30, aspect)).toBe(120 / Math.min(1, aspect));
    },
  );
});

it('moves closer on a tall phone only as far as a unit at the edge permits', () => {
  const portrait = 390 / 844;
  const fit = fitCameraDistance(10, portrait);
  expect(inspectionDistance(10, 4, portrait)).toBeLessThan(fit);
  expect(inspectionDistance(10, 9.99, portrait)).toBe(fit);
  expect(inspectionDistance(10, 4, 1.6)).toBe(fitCameraDistance(10, 1.6));
});

it('fits the projected formation more closely down a phone than across it', () => {
  const pieces = [
    { x: -3, z: 7 },
    { x: -3, z: -7 },
  ];
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [568, 320],
  ]) {
    const frame = (azimuth: number) =>
      orbitFrame(11, pieces, width, height, azimuth, true);
    if (width < height) {
      expect(frame(0).distance).toBeLessThan(
        fitCameraDistance(11, width / height) * 0.7,
      );
      expect(frame(0).distance).toBeLessThan(frame(Math.PI / 2).distance);
    }
    expect(frame(0).center).toEqual({ x: -3, z: 0 });
    for (let step = 0; step < 6; step++) {
      const angle = headingToAzimuth(step);
      const { distance, shift } = frame(angle);
      for (const { z } of pieces) {
        const depth =
          distance -
          z * Math.cos(angle) * Math.sin(restingPolarAngle(width / height));
        const dx =
          ((height / 2) * (-z * Math.sin(angle) - distance * shift)) /
          (depth * Math.tan(Math.PI / 9));
        expect(Math.abs(dx)).toBeLessThan(width / 2 - 16);
      }
    }
  }
  expect(orbitFrame(11, pieces, 1440, 900, 0, false).distance).toBe(
    fitCameraDistance(11, 1.6),
  );
});

it.each([
  [320, 568],
  [390, 844],
  [568, 320],
])(
  'keeps every corner of both ground hexes inside a margin at all six headings on %i x %i',
  (width, height) => {
    const pieces = [
      { x: -3, z: 7, baseY: 0 },
      { x: -3, z: -7, baseY: 0.8 },
    ];
    const tilt = restingPolarAngle(width / height);
    const focal = height / (2 * Math.tan(Math.PI / 9));
    for (let step = 0; step < 6; step++) {
      const angle = headingToAzimuth(step);
      const { center, distance, shift, lift } = orbitFrame(
        11,
        pieces,
        width,
        height,
        angle,
        true,
      );
      for (const piece of pieces) {
        for (let i = 0; i < 6; i++) {
          const x = piece.x - center.x + Math.cos((Math.PI * i) / 3);
          const z = piece.z - center.z + Math.sin((Math.PI * i) / 3);
          const along = x * Math.sin(angle) + z * Math.cos(angle);
          const depth =
            distance - along * Math.sin(tilt) - piece.baseY * Math.cos(tilt);
          const dx =
            (focal *
              (x * Math.cos(angle) - z * Math.sin(angle) - distance * shift)) /
            depth;
          const dy =
            (focal *
              (along * Math.cos(tilt) -
                piece.baseY * Math.sin(tilt) -
                distance * lift)) /
            depth;
          expect(Math.abs(dx)).toBeLessThanOrEqual(width / 2 - 12);
          expect(Math.abs(dy)).toBeLessThanOrEqual(height / 2 - 12);
        }
      }
    }
  },
);
