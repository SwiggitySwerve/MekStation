import { fireEvent, render } from '@testing-library/react';
import React from 'react';

import type {
  IHexCoordinate,
  IMechToken,
  IMovementRangeHex,
  IMovementCapability,
  IUnitToken,
} from '@/types/gameplay';

import {
  createTabletopProjection,
  tabletopFrontNeighbours,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { HEX_SIZE } from '@/constants/hexMap';
import { buildMovementBands } from '@/lib/battle-session/planning/movementBands';
import { INITIAL_MOVEMENT_INTENT_STATE } from '@/lib/battle-session/planning/movementIntent';
import { buildIntentEnvelopeHexes } from '@/lib/battle-session/planning/movementIntentRoutes';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { WeightClass } from '@/types/enums/WeightClass';
import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import {
  coordToKey,
  hexDistance,
  hexesInRange,
} from '@/utils/gameplay/hexMath';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement';

import type { MapInteractionState } from '../../HexMapDisplay/useMapInteraction';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { ProjectionStatusBadge } from '../../HexMapDisplay/HexCell.projectionBadges';
import { MapHeadingPlates } from '../../HexMapDisplay/HexMapDisplay.tabletop';
import { projectMapPoint } from '../../HexMapDisplay/projection';
import { BoardProjectionProvider } from '../../HexMapDisplay/TabletopContext';
import { MovementBands } from '../../turnSequence/MovementBandsLayer';
import {
  movementChipKeepouts,
  type ILabelMovementSource,
} from '../labelKeepouts';
import {
  rectsOverlap,
  type ILabelRect,
  layoutTabletopScene,
  LabelDetail,
  type ILabelLayoutItem,
} from '../labelLayout';
import { leaderSpans, rectsIntersect, rectInside } from '../labelSlots';
import { TabletopLabels } from '../TabletopLabels';
import { tabletopLabelModelBounds } from '../TabletopLabels.modelBounds';

// Advances of the rendered 11px and 13px names.
const widths: Record<string, number[]> = {
  Atlas: [27, 32],
  Locust: [37, 43],
  Marauder: [50, 59],
  'Atlas 1': [36, 43],
  'Atlas 2': [36, 43],
};

const projection = createTabletopProjection(
  hexesInRange({ q: 0, r: 0 }, 4),
  new Map(),
  0,
);

function mech(overrides: Partial<IMechToken>): IUnitToken {
  return {
    unitType: TokenUnitType.Mech,
    unitId: 'w',
    name: 'Wolverine WVR-6R',
    designation: 'WVR-6R',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    ...overrides,
  };
}

const walk = (hex: IHexCoordinate, mpCost = 2): IMovementRangeHex => ({
  hex,
  mpCost,
  reachable: true,
  movementType: MovementType.Walk,
});

const lookupOf = (
  cells: readonly IMovementRangeHex[],
): ReadonlyMap<string, ILabelMovementSource> =>
  new Map(cells.map((movement) => [coordToKey(movement.hex), { movement }]));

/** The drawn tag rect in screen px (anchor + inner translate + plate size). */
function tagRect(
  container: HTMLElement,
  token: IUnitToken,
  scale: number,
  map = projection,
): ILabelRect {
  const tag = container.querySelector(
    `[data-testid="tabletop-label"][data-unit-id="${token.unitId}"]`,
  )!;
  const inner = tag.querySelector(':scope > g')!;
  const [x, y] = inner
    .getAttribute('transform')!
    .match(/-?[\d.]+(?:e-?\d+)?/g)!
    .map(Number);
  const plate = inner.querySelector(':scope > rect');
  const size = Number(tag.getAttribute('data-well-size'));
  const at = map.screen(token.position);
  return {
    x: at.x * scale + x,
    y: at.y * scale + y,
    width: plate ? Number(plate.getAttribute('width')) : size,
    height: plate ? Number(plate.getAttribute('height')) : size,
  };
}

function draw(
  tokens: readonly IUnitToken[],
  scale: number,
  movementLookup?: ReadonlyMap<string, ILabelMovementSource> | null,
) {
  return render(
    <svg>
      <TabletopLabels
        tokens={tokens}
        projection={projection}
        scale={scale}
        movementLookup={movementLookup}
      />
    </svg>,
  );
}

it.each([
  [0.45, 5],
  [0.71, 3],
  [0.83, 2],
])(
  'keeps a co-op mover beside its figure with all destinations tappable at %p',
  (scale, maxPrices) => {
    const actor = mech({
      unitId: 'locust',
      name: 'Locust LCT-1V',
      isSelected: true,
      weightClass: WeightClass.LIGHT,
    });
    const cells = hexesInRange(actor.position, 4).filter(
      (hex) => hexDistance(hex, actor.position) > 0,
    );
    const lookup = lookupOf(
      cells.map((hex) => walk(hex, hexDistance(actor.position, hex))),
    );
    const surface = {
      serverMode: 'hosted',
      phone: true,
      movementActor: actor.unitId,
      activeId: actor.unitId,
      canFocus: () => true,
      focusedId: null,
    } as unknown as IBattleSurface;
    const prices = jest.fn((_keys?: ReadonlySet<string>) => null);
    const { container, getByTestId } = render(
      <BattleSurface.Provider value={surface}>
        <svg>
          <TabletopLabels
            tokens={[actor]}
            projection={projection}
            scale={scale}
            visibleRect={{
              x: -160 / scale,
              y: -193 / scale,
              width: 320 / scale,
              height: 568 / scale,
            }}
            movementLookup={lookup}
            renderUnderlay={prices}
          />
        </svg>
      </BattleSurface.Provider>,
    );
    expect(container.querySelector('text')).toHaveTextContent('Locust');
    const tag = tagRect(container, actor, scale);
    const at = projection.screen(actor.position);
    expect(
      Math.hypot(
        tag.x + tag.width / 2 - at.x * scale,
        tag.y + tag.height / 2 - at.y * scale,
      ),
    ).toBeLessThanOrEqual(2 * HEX_SIZE * scale);
    const button = getByTestId('unit-focus-label-locust');
    const clip = button.style.clipPath;
    const holes = Array.from(
      clip.matchAll(/M([-\d.]+) ([-\d.]+)h([\d.]+)v([\d.]+)h-/g),
      ([, x, y, w, h]) => ({
        x: tag.x + Number(x),
        y: tag.y + Number(y),
        width: Number(w),
        height: Number(h),
      }),
    );
    expect(Number(button.getAttribute('width'))).toEqual(tag.width);
    const hidden = prices.mock.lastCall?.[0];
    const replaced = new Set<string>();
    for (const hex of cells) {
      const centre = projection.screen(hex);
      const target = {
        x: centre.x * scale - 3,
        y: centre.y * scale - 3,
        width: 6,
        height: 6,
      };
      if (rectsOverlap(tag, target))
        expect(holes.filter((h) => rectInside(target, h, 0))).toHaveLength(1);
      const [price] = movementChipKeepouts(
        [hex],
        lookupOf([walk(hex)]),
        projection.screen,
        scale,
      );
      if (price && rectsOverlap(tag, price)) {
        expect(hexDistance(actor.position, hex)).toBeLessThanOrEqual(
          scale < 0.5 ? 2 : 1,
        );
        replaced.add(coordToKey(hex));
      }
    }
    expect(replaced.size).toBeGreaterThan(0);
    expect(replaced.size).toBeLessThanOrEqual(maxPrices);
    expect(hidden).toEqual(replaced);
  },
);

describe('tabletop tags keep off compact movement cost chips', () => {
  const unit = mech({});

  it.each([0.32, 0.75, 1.6])(
    'protects a route annotation even with no individual cost chips at scale %p',
    (scale) => {
      const actor = mech({ isSelected: true });
      const original = draw([actor], scale);
      const previous = tagRect(original.container, actor, scale);
      original.unmount();
      const price = { ...previous, width: 112, height: 20 };
      const { container } = render(
        <svg>
          <TabletopLabels
            tokens={[actor]}
            projection={projection}
            scale={scale}
            overlayKeepouts={[price]}
          />
        </svg>,
      );
      expect(rectsOverlap(tagRect(container, actor, scale), price)).toBe(false);
    },
  );

  it('keeps an enemy name over a route mark but hides it under an actual window', () => {
    const enemy = mech({ side: GameSide.Opponent });
    const at = projection.screen(enemy.position);
    const mark = { x: at.x - 25, y: at.y - 45, width: 50, height: 72 };
    const drawName = (windows?: readonly ILabelRect[]) => (
      <svg>
        <TabletopLabels
          tokens={[enemy]}
          projection={projection}
          scale={1}
          overlayKeepouts={[mark]}
          windows={windows}
        />
      </svg>
    );
    const { queryByTestId, rerender } = render(drawName());
    expect(queryByTestId('tabletop-label')).not.toBeNull();
    rerender(drawName([mark]));
    expect(queryByTestId('tabletop-label')).toBeNull();
  });

  it('keeps the neighbouring names readable beside an open turn list', () => {
    const scale = 0.55;
    const tokens = ['Thunderbolt', 'Catapult', 'Hunchback', 'Battlemaster'].map(
      (name, index) =>
        mech({
          name,
          unitId: name,
          side: GameSide.Opponent,
          position: { q: index - 1, r: -2 },
        }),
    );
    const surface = {
      panel: 'roster',
      canFocus: () => false,
    } as unknown as IBattleSurface;
    const first = projection.screen(tokens[0].position);
    const left = first.x * scale - 230;
    const top = first.y * scale - 110;
    const list = { x: left + 321, y: top + 52, width: 238, height: 128 };
    const { container } = render(
      <BattleSurface.Provider value={surface}>
        <svg>
          <TabletopLabels
            tokens={tokens}
            projection={projection}
            scale={scale}
            visibleRect={{
              x: left / scale,
              y: top / scale,
              width: 568 / scale,
              height: 320 / scale,
            }}
            overlayKeepouts={[list]}
          />
        </svg>
      </BattleSurface.Provider>,
    );
    for (const token of tokens) {
      expect(
        container.querySelector('[data-unit-id="' + token.unitId + '"] text'),
      ).toHaveTextContent(token.name);
      expect(rectsOverlap(tagRect(container, token, scale), list)).toBe(false);
    }
  });

  it('keeps a shooting name off the mixed projection badge drawn by the cell', () => {
    const scale = 1.4;
    const actor = mech({ isSelected: true, name: 'Archer ARC-2R' });
    const surface = {
      shooting: { id: actor.unitId },
      canFocus: () => true,
    } as unknown as IBattleSurface;
    const frame = (lookup: ReadonlyMap<string, ILabelMovementSource>) => (
      <BattleSurface.Provider value={surface}>
        <svg>
          <TabletopLabels
            tokens={[actor]}
            projection={projection}
            scale={scale}
            movementLookup={lookup}
          />
        </svg>
      </BattleSurface.Provider>
    );
    const view = render(frame(new Map()));
    const plain = tagRect(view.container, actor, scale);
    // Put a real badge at the first nearby hex under the original plate.
    const badge = render(
      <svg>
        <ProjectionStatusBadge
          x={0}
          y={0}
          hex={actor.position}
          compact
          status="mixed"
        />
      </svg>,
    );
    const node = badge.container.querySelector('rect')!;
    const px = (key: string) => Number(node.getAttribute(key)) * scale;
    const candidate = hexesInRange(actor.position, 2)
      .map((hex) => {
        const { x, y } = projection.screen(hex);
        const rect = {
          x: x * scale + px('x'),
          y: y * scale + px('y'),
          width: px('width'),
          height: px('height'),
        };
        return { hex, rect };
      })
      .find(({ rect }) => rectsOverlap(plain, rect));
    if (!candidate) throw new Error('Expected a badge under the plain plate');
    const { hex, rect } = candidate;
    view.rerender(
      frame(new Map([[coordToKey(hex), { hex, status: 'mixed' as const }]])),
    );
    expect(view.getByTestId('tabletop-label')).toHaveTextContent('Archer');
    expect(rectsOverlap(tagRect(view.container, actor, scale), rect)).toBe(
      false,
    );
  });

  /** A reachable cell near the unit whose chip the plain plate covers. */
  function coveredCell(scale: number): IMovementRangeHex {
    const { container, unmount } = draw([unit], scale);
    const plain = tagRect(container, unit, scale);
    unmount();
    for (const hex of hexesInRange(unit.position, 2)) {
      const cell = walk(hex);
      const [chip] = movementChipKeepouts(
        [unit.position],
        lookupOf([cell]),
        projection.screen,
        scale,
      );
      if (chip && rectsOverlap(plain, chip)) return cell;
    }
    throw new Error('no chip under the plain plate');
  }

  it.each([1, 1.5])(
    'moves the name off the reachable chip it covered at scale %p',
    (scale) => {
      const cell = coveredCell(scale);
      const lookup = lookupOf([cell]);
      const [chip] = movementChipKeepouts(
        [unit.position],
        lookup,
        projection.screen,
        scale,
      );
      const { container } = draw([unit], scale, lookup);
      const tag = container.querySelector('[data-testid="tabletop-label"]')!;
      expect(tag.getAttribute('data-detail')).toBe('full');
      expect(rectsOverlap(tagRect(container, unit, scale), chip)).toBe(false);
      // Still click-through.
      expect(tag.getAttribute('pointer-events')).toBe('none');
    },
  );

  it('keeps the selected unit name clear of a dense field of movement costs and toolbar', () => {
    const actor = mech({ isSelected: true, name: 'Atlas AS7-D' });
    const scale = 0.65;
    const options = hexesInRange(actor.position, 3)
      .filter((hex) => hex.q !== 0 || hex.r !== 0)
      .map((hex) => walk(hex));
    const lookup = lookupOf(options);
    const controls = [{ x: -185, y: -200, width: 220, height: 44 }];
    const { container } = render(
      <svg>
        <TabletopLabels
          tokens={[actor]}
          projection={projection}
          scale={scale}
          visibleRect={{
            x: -185 / scale,
            y: -200 / scale,
            width: 375 / scale,
            height: 400 / scale,
          }}
          overlayKeepouts={controls}
          movementLookup={lookup}
        />
      </svg>,
    );
    const plate = tagRect(container, actor, scale);
    const obstacles = movementChipKeepouts(
      [actor.position],
      lookup,
      projection.screen,
      scale,
      { rotationStep: 0, occupied: new Set(), protectTaps: true },
    );
    expect(
      container.querySelector('[data-testid="tabletop-label"]'),
    ).toHaveTextContent('Atlas');
    expect(
      [...obstacles, ...controls].some((rect) => rectsOverlap(rect, plate)),
    ).toBe(false);
  });

  it.each([
    ['atlas', 'hosted'],
    ['locust', 'hosted'],
    ['atlas', 'phone'],
    ['locust', 'phone'],
  ])(
    'keeps both names and tap centres clear when %s moves on the %s board',
    (actor, mode) => {
      const units = [
        mech({
          unitId: 'atlas',
          weightClass: WeightClass.ASSAULT,
          name: 'Atlas AS7-D',
          position: { q: -2, r: 5 },
          isSelected: actor === 'atlas',
        }),
        mech({
          unitId: 'locust',
          weightClass: WeightClass.LIGHT,
          name: 'Locust LCT-1V',
          position: { q: -1, r: 5 },
          isSelected: actor === 'locust',
        }),
      ];
      const scale = 390 / 688;
      const options = hexesInRange({ q: 0, r: 0 }, 5)
        .filter(
          (hex) =>
            !units.some(
              (unit) => coordToKey(unit.position) === coordToKey(hex),
            ),
        )
        .map((hex) => walk(hex));
      const lookup = lookupOf(options);
      const surface = {
        serverMode: mode === 'hosted' ? 'hosted' : undefined,
        phone: mode === 'phone',
        movementActor: actor,
        focusedId: null,
        canFocus: () => true,
      } as unknown as IBattleSurface;
      const { container, getByTestId } = render(
        <BattleSurface.Provider value={surface}>
          <svg>
            <TabletopLabels
              tokens={units}
              projection={projection}
              scale={scale}
              visibleRect={{ x: -344, y: -700, width: 688, height: 1400 }}
              overlayKeepouts={[{ x: -187, y: -350, width: 44, height: 182 }]}
              movementLookup={lookup}
            />
          </svg>
        </BattleSurface.Provider>,
      );
      const areas = movementChipKeepouts(
        units.map((unit) => unit.position),
        lookup,
        projection.screen,
        scale,
        { rotationStep: 0, occupied: new Set(), protectTaps: true },
      );
      if (actor === 'locust') {
        const atlas = tagRect(container, units[0], scale);
        const locust = tagRect(container, units[1], scale);
        expect(atlas.x + atlas.width + 2).toBeLessThan(locust.x);
        expect(atlas.y).toBeLessThan(locust.y);
        expect(
          container.querySelectorAll('[data-testid="tabletop-label-leader"]'),
        ).toHaveLength(2);
      }
      for (const unit of units) {
        expect(
          getByTestId('unit-focus-label-' + unit.unitId),
        ).toBeInTheDocument();
        const plate = tagRect(container, unit, scale);
        expect(areas.filter((area) => rectsOverlap(area, plate))).toEqual([]);
        const anchor = projection.screen(unit.position);
        expect(Math.abs(plate.y - anchor.y * scale)).toBeLessThan(60);
        const tag = getByTestId(
          'unit-focus-label-' + unit.unitId,
        ).parentElement!;
        const outline = tag.querySelector(':scope > rect')!;
        expect(outline.getAttribute('stroke') === '#fbbf24').toBe(
          unit.isSelected,
        );
        expect(plate.height).toBeGreaterThanOrEqual(24);
      }
    },
  );

  it('adds no keep-outs for hidden contacts', () => {
    const hidden = mech({
      unitId: 'h',
      side: GameSide.Opponent,
      fogStatus: 'hidden',
    });
    const { container } = draw([hidden], 1, lookupOf([walk({ q: 0, r: -1 })]));
    expect(
      container.querySelector('[data-testid="tabletop-label"]'),
    ).toBeNull();
  });
});

it.each([
  [GameSide.Player, 'Hunchback HBK-4G', false, 25],
  [GameSide.Opponent, 'Hunchback HBK-4G', false, 25],
  // A wider lane fits a fragment of the shooter's name but not the full name.
  [GameSide.Player, 'Marauder MAD-3R', true, 43],
] as const)(
  'uses the direction mark when a firing rail blocks the full name of %s %s',
  (side, name, isSelected, halfGap) => {
    const unit = mech({ side, name, isSelected });
    const surface = {
      shooting: { id: isSelected ? unit.unitId : 'actor' },
      activeId: isSelected ? unit.unitId : undefined,
      focusedId: null,
      canFocus: () => side === GameSide.Player,
    } as unknown as IBattleSurface;
    const rails = [
      { x: -150, y: -150, width: 150 - halfGap, height: 300 },
      { x: halfGap, y: -150, width: 150 - halfGap, height: 300 },
    ];
    const { container, getByTestId } = render(
      <BattleSurface.Provider value={surface}>
        <svg>
          <TabletopLabels
            tokens={[unit]}
            projection={projection}
            scale={1}
            visibleRect={{ x: -150, y: -150, width: 300, height: 300 }}
            overlayKeepouts={rails}
          />
        </svg>
      </BattleSurface.Provider>,
    );
    const tag = getByTestId('tabletop-label');
    expect(tag).toHaveAccessibleName(expect.stringContaining(name));
    expect(tag).toHaveAttribute('data-detail', 'arrow');
    const rect = tagRect(container, unit, 1);
    expect(rails.some((rail) => rectsOverlap(rect, rail))).toBe(false);
  },
);

describe('movementChipKeepouts', () => {
  const screen = (hex: IHexCoordinate) => ({ x: hex.q * 100, y: hex.r * 50 });

  it.each([0, 1, 2, 3, 4, 5] as const)(
    'protects the tap centre as well as the displaced cost behind a unit at heading %i',
    (rotationStep) => {
      const hex = { q: 0, r: 0 };
      const [front] = tabletopFrontNeighbours(hex, rotationStep);
      const occupied = new Set([coordToKey(front)]);
      const layer = lookupOf([walk(hex)]);
      const [badge] = movementChipKeepouts([front], layer, screen, 1, {
        rotationStep,
        occupied,
      });
      expect(badge.y + badge.height).toBeLessThan(0);
      const protectedAreas = movementChipKeepouts([front], layer, screen, 1, {
        rotationStep,
        occupied,
        protectTaps: true,
      });
      expect(protectedAreas).toContainEqual(badge);
      expect(
        protectedAreas.some(
          (rect) =>
            rect.x < 0 &&
            rect.y < 0 &&
            rect.x + rect.width > 0 &&
            rect.y + rect.height > 0,
        ),
      ).toBe(true);
    },
  );

  it('keeps the tap centre clear even when the cost cannot fit at this zoom', () => {
    const hex = { q: 0, r: 0 };
    const cells = lookupOf([walk(hex)]);
    const areas = movementChipKeepouts([hex], cells, screen, 0.3, {
      rotationStep: 0,
      occupied: new Set(),
      protectTaps: true,
    });
    expect(areas).toHaveLength(1);
    const [area] = areas;
    expect(area.x).toBeLessThan(0);
    expect(area.y).toBeLessThan(0);
    expect(area.x + area.width).toBeGreaterThan(0);
    expect(area.y + area.height).toBeGreaterThan(0);
  });

  it('also reserves outer reachable cells when a focused name has to move beyond nearby slots', () => {
    const far = { q: 4, r: 0 };
    const layer = lookupOf([
      walk(far),
      { ...walk({ q: 5, r: 0 }), reachable: false },
    ]);
    const areas = movementChipKeepouts([{ q: 0, r: 0 }], layer, screen, 1, {
      rotationStep: 0,
      occupied: new Set(),
      protectTaps: true,
    });
    expect(areas).toHaveLength(2);
    expect(
      areas.every(
        (rect) => rect.x < screen(far).x && rect.x + rect.width > screen(far).x,
      ),
    ).toBe(true);
  });

  it('reads only reachable cells within two rings, once each, scaled', () => {
    const cells = [
      walk({ q: 0, r: -1 }),
      walk({ q: 1, r: -1 }, 12),
      walk({ q: 4, r: 0 }),
      { ...walk({ q: -1, r: 0 }), reachable: false },
    ];
    const rects = movementChipKeepouts(
      [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
      lookupOf(cells),
      screen,
      2,
    );
    expect(rects).toHaveLength(2);
    // At scale 2 the chip font holds its 13 px cap: 0.65 of the 1:1 chip.
    const close = (r: {
      x: number;
      y: number;
      width: number;
      height: number;
    }) =>
      expect.objectContaining({
        x: expect.closeTo(r.x),
        y: expect.closeTo(r.y),
        width: expect.closeTo(r.width),
        height: expect.closeTo(r.height),
      });
    expect(rects).toContainEqual(
      close({ x: -15.6, y: -109.1, width: 31.2, height: 18.2 }),
    );
    expect(rects).toContainEqual(
      close({ x: 200 - 18.85, y: -109.1, width: 37.7, height: 18.2 }),
    );
  });

  it('returns nothing for an empty lookup or a bad scale', () => {
    expect(
      movementChipKeepouts([{ q: 0, r: 0 }], new Map(), screen, 1),
    ).toEqual([]);
    expect(
      movementChipKeepouts(
        [{ q: 0, r: 0 }],
        lookupOf([walk({ q: 0, r: -1 })]),
        screen,
        0,
      ),
    ).toEqual([]);
  });
});

// Phone map dimensions after the sheet or presence notice has taken its space.
it.each([
  ['details', 494, 0.513, 213, 233, 'atlas'],
  ['proposal', 352, 0.4, 239, 166, 'atlas'],
  ['declare result', 346, 0.406, 241, 168, null],
  ['presence check', 782, 390 / 688, 195, 390, 'locust'],
] as const)(
  'keeps full hosted names near their pieces during %s',
  (_, height, scale, x, y, actor) => {
    const units = [
      mech({
        unitId: 'atlas',
        name: 'Atlas AS7-D',
        position: { q: -2, r: 5 },
        isSelected: actor === 'atlas',
      }),
      mech({
        unitId: 'locust',
        name: 'Locust LCT-1V',
        position: { q: -1, r: 5 },
        isSelected: actor === 'locust',
      }),
      mech({
        unitId: 'marauder',
        name: 'Marauder MAD-3R',
        side: GameSide.Opponent,
        position: { q: 2, r: -5 },
        facing: Facing.South,
      }),
      mech({
        unitId: 'enemy',
        name: 'Atlas AS7-D',
        side: GameSide.Opponent,
        position: actor === 'locust' ? { q: -1, r: 4 } : { q: 3, r: -5 },
        facing: Facing.South,
      }),
    ];
    const surface = {
      serverMode: 'hosted',
      panel: actor === 'locust' ? null : 'details',
      movementActor: actor,
      focusedId: null,
      canFocus: (id: string) => id === 'atlas' || id === 'locust',
    } as unknown as IBattleSurface;
    const cells = hexesInRange({ q: 0, r: 0 }, 5).filter(
      (hex) =>
        actor &&
        (actor === 'locust' || hexDistance(hex, units[0].position) <= 5) &&
        !units.some((u) => coordToKey(u.position) === coordToKey(hex)),
    );
    const lookup = lookupOf(cells.map((h) => walk(h)));
    const controls = [
      [8, 8, 44, 182],
      [338, 8, 44, 182],
      [76, 8, 236, 44],
      [8, height - 96, 140, 44],
      [149, height - 52, 92, 44],
      [256, height - 52, 126, 44],
      ...(actor
        ? [
            [8, height - 146, 88, 44],
            [338, height - 98, 44, 44],
          ]
        : []),
    ].map(([left, top, width, height]) => ({
      x: left - x,
      y: top - y,
      width,
      height,
    }));
    const { container } = render(
      <BattleSurface.Provider value={surface}>
        <svg>
          <TabletopLabels
            tokens={units}
            projection={projection}
            scale={scale}
            visibleRect={{
              x: -x / scale,
              y: -y / scale,
              width: 390 / scale,
              height: height / scale,
            }}
            overlayKeepouts={controls}
            movementLookup={lookup}
          />
        </svg>
      </BattleSurface.Provider>,
    );
    const blocked = [
      ...controls,
      ...movementChipKeepouts(
        units.map((u) => u.position),
        lookup,
        projection.screen,
        scale,
        { rotationStep: 0, occupied: new Set(), protectTaps: true },
      ),
    ];
    for (const unit of units) {
      const tag = container.querySelector(
        `[data-unit-id="${unit.unitId}"] text`,
      );
      const rect = tagRect(container, unit, scale);
      const anchor = projection.screen(unit.position);
      expect([unit.unitId, tag?.textContent]).toEqual([
        unit.unitId,
        unit.name.split(' ')[0],
      ]);
      expect(
        Math.abs(rect.y + rect.height / 2 - anchor.y * scale),
      ).toBeLessThan(85);
      expect(Math.abs(rect.x + rect.width / 2 - anchor.x * scale)).toBeLessThan(
        100,
      );
      expect(blocked.filter((other) => rectsOverlap(other, rect))).toEqual([]);
      blocked.push(rect);
    }
  },
);

// The red Atlas stands two rows inside a full movement range. W6 blocks
// the direct line to its plate on both the portrait and rotated wide board.
it.each([
  [390 / 688, { q: 3, r: 0 }, -34, -6],
  [1.055, { q: 0, r: 3 }, -38, 12],
] as const)(
  'joins the displaced Atlas to its own token around prices at scale %p',
  (scale, position, dx, dy) => {
    const unit = mech({
      unitId: 'enemy',
      weightClass: WeightClass.ASSAULT,
      name: 'Atlas AS7-D',
      side: GameSide.Opponent,
      position,
      facing: Facing.South,
    });
    const lookup = lookupOf(
      hexesInRange({ q: 0, r: 0 }, 5)
        .filter((hex) => coordToKey(hex) !== coordToKey(position))
        .map((hex) => walk(hex, 6)),
    );
    const surface = {
      serverMode: 'hosted',
      movementActor: 'locust',
      canFocus: () => false,
    } as unknown as IBattleSurface;
    const at = projection.screen(position);
    // A nearby modifier closes one of the lanes around the price.
    const modifier = {
      x: at.x * scale + dx,
      y: at.y * scale + dy,
      width: 21,
      height: 12,
    };
    const { container, getByTestId } = render(
      <BattleSurface.Provider value={surface}>
        <svg>
          <TabletopLabels
            overlayKeepouts={[modifier]}
            tokens={[unit]}
            projection={projection}
            scale={scale}
            movementLookup={lookup}
            visibleRect={{ x: -344, y: -600, width: 688, height: 1200 }}
          />
        </svg>
      </BattleSurface.Provider>,
    );
    const plate = tagRect(container, unit, scale);
    expect(container.querySelector('text')).toHaveTextContent('Atlas');
    const leader = getByTestId('tabletop-label-leader');
    const points = leader
      .getAttribute('points')!
      .split(' ')
      .map((pair) => {
        const [x, y] = pair.split(',').map(Number);
        return { x: x + at.x * scale, y: y + at.y * scale };
      });
    expect(points[0].y).toBeCloseTo(plate.y);
    expect(points[0].x).toBeGreaterThan(plate.x);
    expect(points[0].x).toBeLessThan(plate.x + plate.width);
    const end = points.at(-1)!;
    expect(Math.hypot(end.x - at.x * scale, end.y - at.y * scale)).toBeLessThan(
      27 * scale,
    );
    const costs = movementChipKeepouts(
      [position],
      lookup,
      projection.screen,
      scale,
      { rotationStep: 0, occupied: new Set(), protectTaps: true },
    );
    costs.push(modifier);
    expect(costs.filter((c) => rectsOverlap(c, plate))).toEqual([]);
    for (const [i, a] of points.slice(0, -1).entries()) {
      const b = points[i + 1];
      const span = {
        x: Math.min(a.x, b.x) - 1,
        y: Math.min(a.y, b.y) - 1,
        width: Math.abs(a.x - b.x) + 2,
        height: Math.abs(a.y - b.y) + 2,
      };
      expect(costs.filter((c) => rectsOverlap(c, span))).toEqual([]);
    }
  },
);

// The takeover starts on the rim. When the presence check arrives the
// opposing Atlas can be surrounded by several rows of destination prices.
describe.each([390, 1440])('full Locust range at %i px', (width) => {
  const phone = width === 390;
  const rotationStep = phone ? 0 : 1;
  const board = hexesInRange({ q: 0, r: 0 }, 5);
  const map = createTabletopProjection(board, new Map(), rotationStep);
  it.each([{ q: 3, r: -5 }, ...hexesInRange({ q: 3, r: -2 }, 2)])(
    'keeps all four names connected with Atlas at $q,$r',
    (position) => {
      const takeover = position.r === -5;
      const scale = phone ? 390 / 688 : takeover ? 1.009 : 1.055;
      const height = phone ? (takeover ? 732 : 766) : takeover ? 816 : 850;
      const viewport = {
        x: phone ? -195 : -725,
        y: -height / 2,
        width,
        height,
      };
      const units = [
        mech({
          unitId: 'Atlas',
          weightClass: WeightClass.ASSAULT,
          position: { q: -2, r: 5 },
        }),
        mech({
          unitId: 'Locust',
          weightClass: WeightClass.LIGHT,
          position: { q: -1, r: 5 },
        }),
        mech({
          unitId: 'Marauder',
          weightClass: WeightClass.HEAVY,
          position: { q: 2, r: -5 },
          facing: Facing.South,
        }),
        mech({
          unitId: 'enemy',
          weightClass: WeightClass.ASSAULT,
          position,
          facing: Facing.South,
        }),
      ];
      const occupied = new Set(units.map((u) => coordToKey(u.position)));
      const prices = board
        .filter((h) => !occupied.has(coordToKey(h)))
        .map((h) => walk(h, hexDistance(h, units[1].position) + 1));
      const costs = movementChipKeepouts(
        units.map((u) => u.position),
        lookupOf(prices),
        map.screen,
        scale,
        { rotationStep, occupied, protectTaps: true },
      );
      expect(costs).toHaveLength(174);
      const items: ILabelLayoutItem[] = units.map((u, i) => {
        const at = map.screen(u.position);
        return {
          id: u.unitId,
          anchor: {
            x: at.x * scale,
            y: at.y * scale,
          },
          model: tabletopLabelModelBounds(u, rotationStep),
          priority: i === 1 ? 0 : 4,
          interactive: i < 2,
          protectCosts: true,
          namesAllowed: true,
          fullText: i === 3 ? 'Atlas' : u.unitId,
          shortText: 'A',
        };
      });
      const { placements, modelRects } = layoutTabletopScene(items, {
        scale,
        viewport,
        keepouts: costs,
        nearbyNames: true,
        requireClearNames: true,
        measureText: (text, plate) =>
          widths[text]?.[plate.fontPx === 11 ? 0 : 1] ?? 7,
      });
      // Measured +1 to +4 badge centres relative to the origin of each board.
      const marks = phone
        ? [
            [-165, 95],
            [165, 95],
            [-34, -155],
            [0, -170],
          ]
        : takeover
          ? [
              [-149, 44],
              [-29, -7],
              [91, -93],
              [270, -153],
            ]
          : [
              [-159, 13],
              [-31, -42],
              [95, -97],
              [285, -153],
            ];
      const masks = marks.map(([x, y]) => ({
        x: x - 11.22,
        y: y - 6.6,
        width: 22.44,
        height: 13.2,
      }));
      expect(placements).toHaveLength(4);
      const friendly = placements.find((p) => p.id === 'Atlas')!.rect;
      const locust = placements.find((p) => p.id === 'Locust')!.rect;
      if (phone) expect(friendly.x + friendly.width + 2).toBeLessThan(locust.x);
      for (const tag of placements) {
        const box = modelRects.get(tag.id)!;
        expect(rectInside(box, viewport)).toBe(true);
        const blocked = [
          ...costs,
          ...masks,
          ...placements
            .filter((p) => p !== tag)
            .flatMap((p) =>
              p.leader ? [p.rect, ...leaderSpans(p.leader)] : [p.rect],
            ),
          ...Array.from(modelRects.values()).filter((r) => r !== box),
        ];
        expect([tag.id, tag.detail, tag.overlapped]).toEqual([
          tag.id,
          LabelDetail.Full,
          false,
        ]);
        expect(rectInside(tag.rect, viewport)).toBe(true);
        expect(blocked.filter((b) => rectsOverlap(tag.rect, b))).toEqual([]);
        if (tag.leader) {
          for (const leg of leaderSpans(tag.leader))
            expect(blocked.filter((b) => rectsIntersect(leg, b))).toEqual([]);
        } else {
          expect(Math.abs(box.y - tag.rect.y - tag.rect.height)).toBeLessThan(
            6,
          );
        }
      }
    },
  );
});

it.each([
  ['details', false, 'full'],
  [null, false, 'full'],
  [null, true, 'arrow'],
  ['details', true, 'arrow'],
  ['roster', false, 'full'],
] as const)(
  'keeps finished names below the usual zoom threshold on the player board and in Details (%s, spectator %s)',
  (panel, spectating, detail) => {
    const surface = {
      serverMode: 'hosted',
      panel,
      spectating,
      finished: true,
      canFocus: () => false,
      focusedId: null,
    } as unknown as IBattleSurface;
    const units = [
      mech({ unitId: 'atlas', name: 'Atlas AS7-D', position: { q: 0, r: 3 } }),
      mech({
        unitId: 'marauder',
        name: 'Marauder MAD-3R',
        side: GameSide.Opponent,
        position: { q: 0, r: -3 },
      }),
      mech({
        unitId: 'hidden',
        name: 'Locust LCT-1V',
        side: GameSide.Opponent,
        fogStatus: 'hidden',
      }),
    ];
    const { getAllByTestId, queryByText } = render(
      <BattleSurface.Provider value={surface}>
        <svg>
          <TabletopLabels
            tokens={units}
            projection={projection}
            scale={0.36}
            visibleRect={{ x: -540, y: -710, width: 1080, height: 1420 }}
          />
        </svg>
      </BattleSurface.Provider>,
    );
    const tags = getAllByTestId('tabletop-label');
    expect(tags).toHaveLength(2);
    for (const tag of tags) expect(tag).toHaveAttribute('data-detail', detail);
    expect(queryByText('Locust')).toBeNull();
    if (detail === 'full') {
      expect(queryByText('Atlas')).toBeInTheDocument();
      expect(queryByText('Marauder')).toBeInTheDocument();
    }
  },
);

it.each([GameSide.Player, GameSide.Opponent])(
  'folds a finished tank name that would wrap around the Atlas for %s',
  (viewerSide) => {
    const scale = 1.267;
    const tank: IUnitToken = {
      ...mech({ unitId: 'tank', name: 'Demolisher II Heavy Tank' }),
      unitType: TokenUnitType.Vehicle,
      side: GameSide.Opponent,
      facing: Facing.South,
    };
    const atlas = mech({
      unitId: 'atlas',
      name: 'Atlas AS7-D',
      position: { q: 0, r: 1 },
    });
    const focusUnit = jest.fn();
    const surface = {
      serverMode: 'hosted',
      finished: true,
      canFocus: (id: string) =>
        (id === tank.unitId ? tank : atlas).side === viewerSide,
      focusUnit,
    } as unknown as IBattleSurface;
    // At 320 x 568 the result reserves two extra roster rows. The old
    // connector ran from the tank down past the Atlas to y=401.
    const result = (height: number) => (
      <BattleSurface.Provider value={surface}>
        <svg>
          <TabletopLabels
            viewerSide={viewerSide}
            tokens={[atlas, tank]}
            projection={projection}
            scale={scale}
            visibleRect={{
              x: -160 / scale,
              y: -296 / scale,
              width: 320 / scale,
              height: 568 / scale,
            }}
            overlayKeepouts={[{ x: -120, y: -292, width: 240, height }]}
          />
        </svg>
      </BattleSurface.Provider>
    );
    // The tank's true height leaves room for its name below two rows.
    // One further row still forces a folded heading with no detour.
    const { container, getByTestId, queryByTestId, rerender } = render(
      result(224),
    );
    const plate = container.querySelector('[data-unit-id="tank"]')!;
    expect(plate).toHaveAttribute('data-detail', 'full');
    expect(
      plate.querySelector('[data-testid="tabletop-label-leader"]'),
    ).toBeNull();
    rerender(result(256));
    const tag = container.querySelector('[data-unit-id="tank"]')!;
    expect(tag).toHaveAttribute('data-detail', 'arrow');
    expect(
      tag.querySelector('[data-testid="tabletop-label-leader"]'),
    ).toBeNull();
    expect(container.querySelector('[data-unit-id="atlas"]')).toHaveAttribute(
      'data-detail',
      'full',
    );
    if (viewerSide === tank.side) {
      const button = getByTestId('unit-focus-label-tank');
      expect(button).toHaveAccessibleName(/Focus on Demolisher II Heavy Tank/);
      expect(button).toHaveAttribute('width', '44');
      expect(button).toHaveAttribute('height', '44');
      fireEvent.click(button);
      fireEvent.keyDown(button, { key: 'Enter' });
      expect(focusUnit).toHaveBeenCalledTimes(2);
      expect(focusUnit).toHaveBeenCalledWith(tank.unitId);
    } else {
      expect(queryByTestId('unit-focus-label-tank')).toBeNull();
      expect(tag).toHaveAccessibleName(/Demolisher II Heavy Tank/);
    }
  },
);

it('keeps the name of a finished unit that a notice hides completely', () => {
  const surface = {
    serverMode: 'hosted',
    panel: 'details',
    spectating: false,
    finished: true,
    canFocus: () => false,
    focusedId: null,
  } as unknown as IBattleSurface;
  const notice = { x: -200, y: -40, width: 400, height: 80 };
  const { getByTestId, getByText } = render(
    <BattleSurface.Provider value={surface}>
      <svg>
        <TabletopLabels
          tokens={[
            mech({
              unitId: 'atlas',
              name: 'Atlas AS7-D',
              position: { q: 0, r: 0 },
            }),
          ]}
          projection={projection}
          scale={0.36}
          visibleRect={{ x: -1170, y: -540, width: 2340, height: 1080 }}
          overlayKeepouts={[notice]}
        />
      </svg>
    </BattleSurface.Provider>,
  );
  expect(getByTestId('tabletop-label')).toHaveAttribute('data-detail', 'full');
  expect(getByText('Atlas')).toBeInTheDocument();
});

// A notice can lie over a whole piece on a short landscape board. No line can
// reach the piece then, but a piece that still shows needs its connector.
it.each([
  ['keeps a loose name beside a notice that hides the whole piece', true],
  ['gives no loose name while an edge of the piece still shows', false],
])('%s', (_, named) => {
  const surface = {
    serverMode: 'hosted',
    panel: 'details',
    finished: null,
    canFocus: () => false,
    focusedId: null,
  } as unknown as IBattleSurface;
  const scale = 0.36;
  const atlas = mech({
    unitId: 'atlas',
    name: 'Atlas',
    position: { q: 0, r: 0 },
  });
  const at = projection.screen(atlas.position);
  const model = tabletopLabelModelBounds(atlas, 0);
  const notice = {
    x: at.x * scale - model.halfWidth * scale + (named ? -1 : 1),
    y: at.y * scale - 40,
    width: 400,
    height: 80,
  };
  // Close the strip that still shows, so no connector can use it.
  const strip = { x: notice.x - 200, y: notice.y, width: 199, height: 80 };
  const { container } = render(
    <BattleSurface.Provider value={surface}>
      <svg>
        <TabletopLabels
          tokens={[atlas]}
          projection={projection}
          scale={scale}
          visibleRect={{ x: -1170, y: -540, width: 2340, height: 1080 }}
          overlayKeepouts={[notice, strip]}
        />
      </svg>
    </BattleSurface.Provider>,
  );
  expect(container.querySelector('text')?.textContent ?? null).toBe(
    named ? 'Atlas' : null,
  );
  expect(
    container.querySelector('[data-testid="tabletop-label-leader"]'),
  ).toBeNull();
  if (!named) return;
  const plate = tagRect(container, atlas, scale);
  expect(rectsIntersect(plate, notice)).toBe(false);
  expect(rectsIntersect(plate, strip)).toBe(false);
});

// Exercise the real planner and both sibling SVG layers. Replacing the
// envelope with distance + 1 changes the width and location of the prices.
describe('hosted planner geometry', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });
  it.each([
    [0, 1, -2, -195, -383, 'controls'],
    [0, 1, -1, -195, -738, 'controls'],
    [0, 3, -2, -195, -738, 'controls'],
    [1, 3, -2, -207, -389, 'controls'],
    [3, 3, -2, -207, -389, 'controls'],
    [4, 3, -2, -207, -389, 'controls'],
    [4, 3, -2, -178, -374, 'controls'],
    // An ally near the screen edge has no ordinary slot left. The first pan
    // leaves room 2px closer to the model, the others beside or beyond it.
    [0, 3, -2, -120, -460, 'controls'],
    [0, 3, -2, -120, -470, 'controls'],
    [0, 3, -2, -85, -470, 'controls'],
    [0, 3, -2, -60, -460, 'controls'],
    [0, 3, -2, -60, -600, 'controls'],
    [0, 3, -2, -48, -474, 'controls'],
    [0, 3, -2, -120, -470, 'controls, two of the same name'],
    [0, 3, -2, -120, -620, 'an open map'],
    [0, 3, -2, -120, -620, 'an open map, two of the same name'],
  ] as const)(
    'keeps names connected and prices clear at turn %i hex %i,%i origin %i,%i with %s',
    (step, q, r, x, y, scene) => {
      const twins = scene.endsWith('name');
      const scale = 390 / 688;
      const width = 390,
        height = 766;
      const board = hexesInRange({ q: 0, r: 0 }, 5);
      const map = createTabletopProjection(board, new Map(), step);
      const units = [
        mech({
          unitId: 'blue',
          name: 'Atlas',
          weightClass: WeightClass.ASSAULT,
          position: { q: -2, r: 5 },
        }),
        mech({
          unitId: 'locust',
          name: 'Locust',
          weightClass: WeightClass.LIGHT,
          position: { q: -1, r: 5 },
          isSelected: true,
        }),
        mech({
          unitId: 'red1',
          name: twins ? 'Atlas' : 'Marauder',
          weightClass: twins ? WeightClass.ASSAULT : WeightClass.HEAVY,
          side: GameSide.Opponent,
          position: { q: 2, r: -5 },
          facing: Facing.South,
        }),
        mech({
          unitId: 'red2',
          name: 'Atlas',
          weightClass: WeightClass.ASSAULT,
          side: GameSide.Opponent,
          position: { q, r },
          facing: Facing.South,
        }),
      ];
      const states = units.map((u) => ({
        ...createMinimalUnitState(u.unitId, u.side, u.position),
        facing: u.facing,
      }));
      const unit = states[1];
      const capability: IMovementCapability = {
        walkMP: 8,
        runMP: 12,
        jumpMP: 0,
        movementMode: 'walk',
        movementHeatProfile: 'mek',
      };
      const grid = gridWithUnitOccupants(
        createHexGrid({ radius: 5 }),
        states,
        unit,
        () => capability,
        { sequencedTurns: true },
      );
      const range = buildIntentEnvelopeHexes({
        intent: INITIAL_MOVEMENT_INTENT_STATE,
        environmentalConditions: undefined,
        unit,
        capability,
        grid,
        budgetContext: {
          unit,
          unitId: unit.id,
          capability,
          currentHeat: 0,
          movementHeatProfile: 'mek',
        },
        optionalRules: [],
      });
      expect(range).toHaveLength(87);
      const lookup = lookupOf(range);
      const surface = {
        serverMode: 'hosted',
        movementActor: 'locust',
        canFocus: (id: string) => id === 'blue' || id === 'locust',
      } as unknown as IBattleSurface;
      const interaction = {
        tabletop: map,
        zoom: 1,
        pan: { x: 0, y: 0 },
        viewBox: {
          x: x / scale,
          y: y / scale,
          width: width / scale,
          height: height / scale,
        },
        viewportSize: { width, height },
      } as unknown as MapInteractionState;
      const rails = [
        [8, 8, 44, 182],
        [338, 8, 44, 182],
        [76, 8, 236, 44],
        [8, height - 96, 140, 44],
        [149, height - 52, 92, 44],
        [256, height - 52, 126, 44],
        [8, height - 146, 88, 44],
        [338, height - 98, 44, 44],
      ];
      const controls = (scene.startsWith('an open map') ? [] : rails).map(
        ([x, y, width, height]) => ({ x, y, width, height }),
      );
      const canvas = {
        font: '',
        measureText(text: string) {
          return {
            width: widths[text]?.[this.font.includes('11px') ? 0 : 1] ?? 7,
          };
        },
      };
      jest
        .spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockImplementation(
          (() => canvas) as unknown as HTMLCanvasElement['getContext'],
        );
      const cells = buildMovementBands(range, unit.position);
      const { container, getAllByTestId } = render(
        <BattleSurface.Provider value={surface}>
          <svg>
            <BoardProjectionProvider
              compactTabletop
              tokens={units}
              interaction={interaction}
              movementBands={cells}
            >
              <MovementBands cells={cells} />
              <MapHeadingPlates
                tokens={units}
                moving={new Map()}
                controlInsets={controls}
                movementLookup={lookup}
              />
            </BoardProjectionProvider>
          </svg>
        </BattleSurface.Provider>,
      );
      const marks = getAllByTestId('movement-band-mark');
      expect(marks.map((m) => m.textContent)).toEqual(['+1', '+2', '+3', '+4']);
      const occupied = new Set(units.map((u) => coordToKey(u.position)));
      const obstacles = movementChipKeepouts(
        units.map((u) => u.position),
        lookup,
        map.screen,
        scale,
        { rotationStep: step, occupied, protectTaps: true },
      );
      obstacles.push(
        ...controls.map((rect) => ({ ...rect, x: x + rect.x, y: y + rect.y })),
      );
      for (const mark of marks) {
        const [mx, my] = mark
          .getAttribute('transform')!
          .match(/-?[\d.]+/g)!
          .map(Number);
        const at = projectMapPoint({ x: mx, y: my }, 'tabletop', step);
        const box = mark.querySelector('rect')!;
        const w = Number(box.getAttribute('width')) * scale,
          h = Number(box.getAttribute('height')) * scale;
        obstacles.push({
          x: at.x * scale - w / 2,
          y: at.y * scale - h / 2,
          width: w,
          height: h,
        });
      }
      for (const token of units) {
        const at = map.screen(token.position);
        const ax = at.x * scale,
          ay = at.y * scale;
        if (ax < x || ax > x + width || ay < y || ay > y + height) continue;
        const group = container.querySelector(
          `[data-unit-id="${token.unitId}"]`,
        )!;
        expect(group.querySelector('text')).toHaveTextContent(token.name);
        expect(
          !!container.querySelector(
            `[data-testid="unit-focus-label-${token.unitId}"]`,
          ),
        ).toBe(token.side === GameSide.Player);
        const plate = tagRect(container, token, scale, map);
        expect(obstacles.filter((o) => rectsIntersect(plate, o))).toEqual([]);
        const line = group.querySelector(
          '[data-testid="tabletop-label-leader"]',
        );
        if (!line) {
          const top = ay + tabletopLabelModelBounds(token, step).top * scale;
          expect(Math.abs(top - plate.y - plate.height)).toBeLessThan(6);
        } else {
          const points = line
            .getAttribute('points')
            ?.split(' ')
            .map((pair) => {
              const [dx, dy] = pair.split(',').map(Number);
              return { x: ax + dx, y: ay + dy };
            });
          const end = (n: number) => ({
            x: ax + Number(line.getAttribute('x' + n)),
            y: ay + Number(line.getAttribute('y' + n)),
          });
          const leader = points
            ? {
                from: points[0],
                bends: points.slice(1, -1),
                to: points.at(-1)!,
              }
            : { from: end(1), to: end(2) };
          for (const leg of leaderSpans(leader))
            expect(obstacles.filter((o) => rectsIntersect(leg, o))).toEqual([]);
        }
      }
    },
  );
});
