/**
 * The flat view lays a long map across, as the tabletop opens it: the whole
 * picture turns once, and what is read or stands on it does not.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { HEX_SIZE, pixelToHex } from '@/constants/hexMap';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  boardHexes,
  hexagonOf,
  type IBoardSize,
} from '@/utils/gameplay/boardShape';

import type { MapInteractionState } from '../useMapInteraction';

import { Minimap } from '../../minimap/Minimap';
import { MovementBands } from '../../turnSequence/MovementBandsLayer';
import { MovementCheckMarkers } from '../../turnSequence/MovementCheckMarkers';
import { renderJumpArc } from '../../UnitToken/UnitTokenForType.effects';
import { BoardDirectionsProvider } from '../BoardDirections';
import { HexMapDisplay } from '../HexMapDisplay';
import { MapHexTab } from '../MapHexTab';
import { rotateMapPoint } from '../projection';
import { hexToPixel } from '../renderHelpers';
import { makeEvent } from './HexMapDisplay.movementAnimation.test-helpers';
import { makeMapToken } from './mapTokens.test-helpers';
import { stubSizerFromMount } from './mapViewport.test-helpers';
import { sixHexReach } from './movementBands.test-helpers';

const LONG: IBoardSize = { radius: 10, halfWidth: 5 };
const WIDE: IBoardSize = { radius: 5, halfWidth: 10 };
const VIEWPORT = { width: 1440, height: 800 };

let interaction: MapInteractionState;
beforeEach(() => stubSizerFromMount(() => VIEWPORT));
afterEach(() => jest.restoreAllMocks());

type MapProps = React.ComponentProps<typeof HexMapDisplay>;
const board = (props: Partial<MapProps>) => (
  <HexMapDisplay
    mapId="flat-long"
    size={LONG}
    tokens={[]}
    selectedHex={null}
    projectionMode="topDown"
    onInteractionReady={(next) => {
      interaction = next;
    }}
    {...props}
  />
);
const open = (props: Partial<MapProps> = {}) => render(board(props));

const layer = () => screen.getByTestId('map-projection-layer');

/** The element's own transform and every one above it, up to the svg. */
function matrixOf(element: Element): DOMMatrixLike {
  let m: DOMMatrixLike = [1, 0, 0, 1, 0, 0];
  for (
    let node: Element | null = element;
    node && node.tagName.toLowerCase() !== 'svg';
    node = node.parentElement
  )
    m = multiply(parse(node.getAttribute('transform') ?? ''), m);
  return m;
}
type DOMMatrixLike = readonly [number, number, number, number, number, number];
function multiply(l: DOMMatrixLike, r: DOMMatrixLike): DOMMatrixLike {
  return [
    l[0] * r[0] + l[2] * r[1],
    l[1] * r[0] + l[3] * r[1],
    l[0] * r[2] + l[2] * r[3],
    l[1] * r[2] + l[3] * r[3],
    l[0] * r[4] + l[2] * r[5] + l[4],
    l[1] * r[4] + l[3] * r[5] + l[5],
  ];
}
function parse(transform: string): DOMMatrixLike {
  let m: DOMMatrixLike = [1, 0, 0, 1, 0, 0];
  for (const [, name, list] of transform.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a = 0, b, c = 0] = list!
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (name === 'translate') m = multiply(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === 'scale') m = multiply(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (name === 'rotate') {
      const t = (a * Math.PI) / 180;
      const [cos, sin] = [Math.cos(t), Math.sin(t)];
      const x = b ?? 0;
      m = multiply(m, [1, 0, 0, 1, x, c]);
      m = multiply(m, [cos, sin, -sin, cos, 0, 0]);
      m = multiply(m, [1, 0, 0, 1, -x, -c]);
    } else throw new Error(`unread transform ${transform}`);
  }
  return m;
}
/** Clockwise degrees an element is turned on the screen. */
const turnOf = (element: Element) => {
  const [a, b] = matrixOf(element);
  return Math.round((Math.atan2(b, a) * 180) / Math.PI);
};
/** Where the element's own origin, or a point of it, lies in the picture. */
const at = (element: Element, x = 0, y = 0) => {
  const [a, b, c, d, e, f] = matrixOf(element);
  return { x: a * x + c * y + e, y: b * x + d * y + f };
};
const shownAt = (hex: { q: number; r: number }) =>
  rotateMapPoint(hexToPixel(hex), 1);

const mech = (extra: Partial<IUnitToken>) => makeMapToken(extra);
const PLAYER = { q: -4, r: 8 };
const ENEMY = { q: 4, r: -8 };

it('turns a long map once, and only that', () => {
  const { unmount } = open();
  expect(layer()).toHaveAttribute('transform', 'rotate(60)');
  unmount();
  for (const size of [WIDE, hexagonOf(8)]) {
    const { unmount: close } = open({ size });
    expect(layer()).not.toHaveAttribute('transform');
    close();
  }
});

it('lays the long side across, the player left and the enemy right', () => {
  open();
  const points = boardHexes(LONG).map((hex) =>
    at(screen.getByTestId(`hex-${hex.q}-${hex.r}`), ...xy(hex)),
  );
  const span = (pick: 'x' | 'y') =>
    Math.max(...points.map((p) => p[pick])) -
    Math.min(...points.map((p) => p[pick]));
  expect(span('x')).toBeGreaterThan(1.5 * span('y'));
  expect(shownAt(PLAYER).x).toBeLessThan(shownAt(ENEMY).x);
});
function xy(hex: { q: number; r: number }): [number, number] {
  const { x, y } = hexToPixel(hex);
  return [x, y];
}

it('keeps the heading the player chose for the tabletop, and its own', () => {
  open({ projectionMode: 'tabletop' });
  act(() => interaction.rotateIsometricRight());
  act(() => interaction.rotateIsometricRight());
  expect(layer()).toHaveAttribute('data-isometric-rotation-step', '3');
  act(() => interaction.setProjectionMode('topDown'));
  expect(layer()).toHaveAttribute('transform', 'rotate(60)');
  expect(interaction.isometricRotationStep).toBe(1);
  act(() => interaction.setProjectionMode('tabletop'));
  expect(interaction.isometricRotationStep).toBe(3);
});

it('draws every word upright, whatever draws it', () => {
  const unit = { q: 0, r: 0 };
  const { bands, range } = sixHexReach(unit);
  const token = mech({
    unitId: 'a',
    position: unit,
    isSelected: true,
    isActiveUnit: true,
    isProne: true,
    attackInfeasibleReason: 'no weapon',
  } as Partial<IUnitToken>);
  open({
    showCoordinates: true,
    friendlySide: GameSide.Player,
    tokens: [
      token,
      mech({ unitId: 'pair', position: unit, designation: 'TWO' }),
      mech({ unitId: 'dead', position: { q: 3, r: 2 }, isDestroyed: true }),
      mech({
        unitId: 'ghost',
        side: GameSide.Opponent,
        position: { q: 4, r: 4 },
        fogStatus: 'lastKnown',
        lastKnownPosition: { q: 4, r: 4 },
      } as Partial<IUnitToken>),
      makeMapToken({
        unitId: 'tank',
        position: { q: -3, r: 0 },
        unitType: TokenUnitType.Vehicle,
      } as Partial<IUnitToken>),
    ],
    hexTerrain: [
      {
        coordinate: { q: 1, r: 1 },
        elevation: 2,
        features: [{ type: TerrainType.HeavyWoods, level: 1 }],
      },
    ],
    movementRange: range,
    movementBands: bands,
    initialFiringArcs: true,
    objectives: {
      o: {
        id: 'o',
        hexKey: '4,-2',
        controlSide: 'player',
        owningSide: 'player',
        holdProgress: 1,
        holdTurnsRequired: 3,
      } as never,
    },
    waypoints: {
      legs: [
        {
          from: { hex: unit, facingChange: 0 },
          to: { hex: { q: 0, r: -2 }, facingChange: 1 },
          path: [
            { q: 0, r: -1 },
            { q: 0, r: -2 },
          ],
          mpCost: 3,
        },
      ],
      routeTotal: { mode: MovementType.Run, mp: 3, facing: Facing.Northeast },
    },
    svgOverlayChildren: (
      <>
        <MovementBands cells={bands} traces={[]} />
        <MapHexTab
          hex={{ q: 2, r: 5 }}
          icon="aim"
          paint={{ fill: '#fff', edge: '#000' }}
          rise={0}
          text="Here"
          label="Here"
          mapKey="tab"
          testId="tab"
        />
      </>
    ),
    foregroundSvgChildren: (
      <MovementCheckMarkers
        budget={
          {
            checks: [{ hex: { q: 0, r: -1 }, step: 1, reason: 'x' }],
          } as never
        }
        route={[unit, { q: 0, r: -1 }, { q: 0, r: -2 }]}
      />
    ),
  });
  act(() => {
    interaction.setShowMovementOverlay(true);
    interaction.setShowElevationBadges(true);
    interaction.setZoom(3);
  });
  const words = Array.from(
    screen.getByTestId('hex-grid').querySelectorAll('g text'),
  ).filter((text) => !text.closest('defs'));
  // Each kind of thing that writes on the map is there.
  const shown = words.map((text) => text.textContent).join(' ');
  for (const word of ['UNT', 'TWO', 'Prone', 'WRECK', '⊘', '!', '2'])
    expect(shown).toContain(word);
  expect(screen.getByTestId('movement-check-marker')).toBeInTheDocument();
  expect(screen.getAllByTestId('movement-band-mark').length).toBeGreaterThan(0);
  const turned = words.filter((text) => turnOf(text) !== 0);
  expect(turned.map((text) => text.outerHTML)).toEqual([]);
});

it.each([
  [TokenUnitType.Mech, 'front-marker'],
  [TokenUnitType.Vehicle, 'front-marker'],
  [TokenUnitType.Aerospace, 'front-marker'],
])('points a %s where it faces on the turned board', (unitType, marker) => {
  open({
    tokens: [
      makeMapToken({ unitId: 'a', position: PLAYER, unitType } as never),
    ],
  });
  const token = screen.getByTestId('unit-token-a');
  const front = token.querySelector(`[data-testid="${marker}"]`)!;
  // Facing 0 leads along the recorded north, which lies up and to the right.
  expect(turnOf(front)).toBe(60);
  expect(token).toHaveAttribute('data-token-facing', '0');
  const place = at(token);
  expect(place.x).toBeCloseTo(shownAt(PLAYER).x, 3);
  expect(place.y).toBeCloseTo(shownAt(PLAYER).y, 3);
});

it('turns a torso, a planned torso and a turret with the board', () => {
  open({
    tokens: [
      mech({
        unitId: 'a',
        secondaryFacing: Facing.Southeast,
        plannedTorso: Facing.South,
      } as Partial<IUnitToken>),
      makeMapToken({
        unitId: 'b',
        position: { q: 3, r: 0 },
        unitType: TokenUnitType.Vehicle,
        turretFacing: Facing.Southeast,
      } as Partial<IUnitToken>),
    ],
  });
  expect(turnOf(screen.getByTestId('torso-marker'))).toBe(180);
  expect(turnOf(screen.getByTestId('planned-torso-marker'))).toBe(-120);
  expect(
    turnOf(
      screen
        .getByTestId('unit-token-b')
        .querySelector('[data-testid="vehicle-turret"]')!,
    ),
  ).toBe(180);
});

it('points the last seen heading of an unknown unit with the board', () => {
  open({
    friendlySide: GameSide.Player,
    tokens: [
      mech({
        unitId: 'ghost',
        side: GameSide.Opponent,
        position: ENEMY,
        facing: Facing.South,
        fogStatus: 'lastKnown',
        lastKnownPosition: ENEMY,
      } as Partial<IUnitToken>),
    ],
  });
  expect(turnOf(screen.getByTestId('last-observed-wedge-ghost'))).toBe(-120);
});

it('bends the arc of a jump up the screen', () => {
  render(
    <svg>
      {renderJumpArc(
        mech({ unitId: 'a' }),
        GameSide.Player,
        {
          mode: MovementType.Jump,
          path: [PLAYER, { q: PLAYER.q, r: PLAYER.r - 3 }],
        } as never,
        { reducedMotion: false, arcOpacity: 1 } as never,
        hexToPixel,
        1,
      )}
    </svg>,
  );
  const [x0, y0, cx, cy, x1, y1] = screen
    .getByTestId('jump-arc-a')
    .getAttribute('d')!
    .match(/-?[\d.]+(?:e-?\d+)?/g)!
    .map(Number) as [number, number, number, number, number, number];
  const bend = rotateMapPoint(
    { x: cx - (x0 + x1) / 2, y: cy - (y0 + y1) / 2 },
    1,
  );
  expect(bend.x).toBeCloseTo(0, 6);
  expect(bend.y).toBeLessThan(-20);
});

it('keeps a rising damage number upright over its token', async () => {
  const tokens = [mech({ unitId: 'a', position: PLAYER })];
  const started = makeEvent(
    GameEventType.GameStarted,
    { firstSide: GameSide.Player },
    0,
  );
  const { rerender } = open({ tokens, events: [started] });
  const hit = makeEvent(
    GameEventType.DamageApplied,
    {
      unitId: 'a',
      location: 'left_arm',
      damage: 12,
      armorRemaining: 3,
      structureRemaining: 5,
      locationDestroyed: false,
    },
    1,
  );
  rerender(board({ tokens, events: [started, hit] }));
  expect(turnOf(await screen.findByTestId('damage-floater-entry'))).toBe(0);
});

it('points the heading of a route where the unit will look', () => {
  open({
    waypoints: {
      legs: [
        {
          from: { hex: { q: 0, r: 0 }, facingChange: 0 },
          to: { hex: { q: 0, r: -1 }, facingChange: 1 },
          path: [{ q: 0, r: -1 }],
          mpCost: 2,
        },
      ],
      routeTotal: { mode: MovementType.Walk, mp: 2, facing: Facing.Northeast },
    },
  });
  const heading = document.querySelector('[data-route-facing="1"]')!;
  expect(turnOf(heading)).toBe(120);
});

it('gives a hex its own click and hover', () => {
  const onHexClick = jest.fn();
  const onHexHover = jest.fn();
  open({ onHexClick, onHexHover });
  const cell = screen.getByTestId(`hex-${PLAYER.q}-${PLAYER.r}`);
  fireEvent.click(cell);
  fireEvent.mouseEnter(cell);
  expect(onHexClick).toHaveBeenCalledWith(PLAYER);
  expect(onHexHover).toHaveBeenCalledWith(PLAYER);
});

it('fits, limits and centres the camera on the board as it lies', () => {
  open();
  const { viewBox } = interaction;
  expect(viewBox.width).toBeGreaterThan(1.5 * viewBox.height);
  for (const hex of boardHexes(LONG)) {
    const { x, y } = shownAt(hex);
    expect(Math.abs(x)).toBeLessThanOrEqual(viewBox.width / 2 - HEX_SIZE);
    expect(Math.abs(y)).toBeLessThanOrEqual(viewBox.height / 2 - HEX_SIZE);
  }
  act(() => interaction.centerOn(PLAYER, { animate: false }));
  const { pan, zoom } = interaction;
  expect(-pan.x / zoom).toBeCloseTo(shownAt(PLAYER).x, 3);
  expect(-pan.y / zoom).toBeCloseTo(shownAt(PLAYER).y, 3);
});

it('shows the ground that was in the middle, as large, on a change of view', () => {
  open({ projectionMode: 'tabletop' });
  act(() => {
    interaction.setZoom(4);
  });
  act(() => interaction.centerOn(PLAYER, { animate: false }));
  const size = () => {
    const { viewBox, zoom } = interaction;
    return (
      zoom *
      Math.min(VIEWPORT.width / viewBox.width, VIEWPORT.height / viewBox.height)
    );
  };
  const before = size();
  act(() => interaction.setProjectionMode('topDown'));
  expect(size()).toBeCloseTo(before, 3);
  const { pan, zoom } = interaction;
  expect(-pan.x / zoom).toBeCloseTo(shownAt(PLAYER).x, 1);
  expect(-pan.y / zoom).toBeCloseTo(shownAt(PLAYER).y, 1);
});

it('draws the hexes of a large board that lie in view', () => {
  const size = { radius: 40, halfWidth: 11 };
  open({ size });
  act(() => interaction.setZoom(6));
  const end = { q: -18, r: 36 };
  act(() => interaction.centerOn(end, { animate: false }));
  expect(screen.getByTestId(`hex-${end.q}-${end.r}`)).toBeInTheDocument();
  expect(screen.queryByTestId('hex-0-0')).toBeNull();
});

describe('the minimap of the flat view', () => {
  const onCenterAt = jest.fn();
  const mapped = (size: IBoardSize) => {
    const tokens = [
      mech({ unitId: 'mine', position: PLAYER }),
      mech({ unitId: 'foe', side: GameSide.Opponent, position: ENEMY }),
    ];
    open({
      size,
      tokens,
      overlayChildren: (
        <Minimap
          size={size}
          tokens={tokens}
          camera={{ zoom: 6, pan: { x: 0, y: 0 } }}
          onCenterAt={onCenterAt}
          onDragPan={jest.fn()}
        />
      ),
    });
    const svg = screen.getByTestId('minimap-svg');
    const width = Number(svg.getAttribute('width'));
    const height = Number(svg.getAttribute('height'));
    svg.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
    return { svg, width, height };
  };
  const dot = (id: string) => {
    const mark = screen.getByTestId(`minimap-dot-${id}`);
    const points = mark.getAttribute('points');
    if (!points)
      return {
        x: Number(mark.getAttribute('cx')),
        y: Number(mark.getAttribute('cy')),
      };
    const [top, right, bottom, left] = points
      .split(' ')
      .map((p) => p.split(',').map(Number));
    return { x: (left![0]! + right![0]!) / 2, y: (top![1]! + bottom![1]!) / 2 };
  };

  it('lies as the map does, and a click on a dot goes to its hex', () => {
    const { svg, width, height } = mapped(LONG);
    expect(width).toBeGreaterThan(1.5 * height);
    expect(dot('mine').x).toBeLessThan(width / 2);
    expect(dot('foe').x).toBeGreaterThan(width / 2);
    expect(turnOf(screen.getByTestId('minimap-board'))).toBe(60);
    // The dot lies on its own cell of the drawn board.
    const { x, y } = hexToPixel(PLAYER);
    const cell = at(screen.getByTestId('minimap-board'), x, y);
    expect(cell.x).toBeCloseTo(dot('mine').x, 3);
    expect(cell.y).toBeCloseTo(dot('mine').y, 3);
    fireEvent(
      svg,
      new MouseEvent('pointerdown', {
        bubbles: true,
        clientX: dot('mine').x,
        clientY: dot('mine').y,
      }),
    );
    const [point] = onCenterAt.mock.calls[0]!;
    expect(pixelToHex(point.x, point.y)).toEqual(PLAYER);
  });

  it('is the same as ever on a wide map', () => {
    mapped(WIDE);
    expect(turnOf(screen.getByTestId('minimap-board'))).toBe(0);
  });
});

it.each([
  [LONG, [0, 60, 120]],
  [WIDE, [0, 60, 120]],
] as const)(
  'turns the compass needle to what is called north: %j',
  (size, seen) => {
    render(
      <BoardDirectionsProvider size={size}>
        {board({ size, projectionMode: 'tabletop' })}
      </BoardDirectionsProvider>,
    );
    for (const degrees of seen) {
      expect(screen.getByTestId('tabletop-compass')).toHaveAttribute(
        'data-compass-degrees',
        String(degrees),
      );
      act(() => interaction.rotateIsometricRight());
    }
  },
);
