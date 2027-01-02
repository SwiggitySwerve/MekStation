/**
 * The flat view lays a long map across, as the tabletop opens it: the whole
 * picture turns once, and what is read or stands on it does not.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { HEX_SIZE, pixelToHex } from '@/constants/hexMap';
import { buildMovementBands } from '@/lib/battle-session/planning/movementBands';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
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
import { coordToKey } from '@/utils/gameplay/hexMath';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import type { MapInteractionState } from '../useMapInteraction';

import { ReviewedShotMarker } from '../../effects/ReviewedShotMarker';
import { Minimap } from '../../minimap/Minimap';
import { FiringArcOverlay } from '../../overlays/FiringArcOverlay';
import { MovementBands } from '../../turnSequence/MovementBandsLayer';
import { MovementCheckMarkers } from '../../turnSequence/MovementCheckMarkers';
import { MovementTraces } from '../../turnSequence/MovementTraces';
import { renderJumpArc } from '../../UnitToken/UnitTokenForType.effects';
import { BoardDirectionsProvider } from '../BoardDirections';
import { HexMapDisplay } from '../HexMapDisplay';
import { MapHexTab } from '../MapHexTab';
import { rotateAxialCamera, rotateMapPoint } from '../projection';
import { hexToPixel } from '../renderHelpers';
import { fitScale } from '../useMapInteraction.camera';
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

/** The element's own transform and every one above it, in the map's picture. */
function matrixOf(element: Element): DOMMatrixLike {
  let m: DOMMatrixLike = [1, 0, 0, 1, 0, 0];
  for (
    let node: Element | null = element;
    node && node.getAttribute('data-testid') !== 'hex-grid';
    node = node.parentElement
  )
    // An icon is an svg of its own, set at a place.
    m = multiply(
      node.tagName.toLowerCase() === 'svg'
        ? [
            1,
            0,
            0,
            1,
            Number(node.getAttribute('x') ?? 0),
            Number(node.getAttribute('y') ?? 0),
          ]
        : parse(node.getAttribute('transform') ?? ''),
      m,
    );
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
    } else if (name === 'matrix')
      m = multiply(
        m,
        list!
          .trim()
          .split(/[\s,]+/)
          .map(Number) as never,
      );
    else throw new Error(`unread transform ${transform}`);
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
  const wide = open({ size: WIDE });
  expect(layer()).toHaveAttribute('transform', 'rotate(330)');
  wide.unmount();
  open({ size: hexagonOf(8) });
  expect(layer()).not.toHaveAttribute('transform');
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

/**
 * Where a drawn element lies in the picture: the points of its shapes, each
 * through every transform above it. Of an icon's path only its lie is read.
 */
function inkOf(element: Element): { tags: string; points: number[] } {
  const tags: string[] = [];
  const ink = [element, ...Array.from(element.querySelectorAll('*'))].flatMap(
    (node) => {
      const points: [number, number][] = [];
      const num = (name: string) => Number(node.getAttribute(name) ?? 0);
      const tag = node.tagName.toLowerCase();
      const d = node.getAttribute('d') ?? '';
      if (tag === 'circle' || tag === 'ellipse')
        points.push([num('cx'), num('cy')]);
      else if (tag === 'line') {
        points.push([num('x1'), num('y1')], [num('x2'), num('y2')]);
      } else if (tag === 'polygon' || tag === 'polyline') {
        const all = node
          .getAttribute('points')!
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        for (let i = 0; i + 1 < all.length; i += 2)
          points.push([all[i]!, all[i + 1]!]);
      } else if (tag === 'rect') {
        points.push([num('x'), num('y')]);
        points.push([num('x') + num('width'), num('y') + num('height')]);
      } else if (tag === 'text') points.push([num('x'), num('y')]);
      else if (tag === 'path' && /^[MLQCZ\d\s.,e-]+$/.test(d)) {
        const all = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
        for (let i = 0; i + 1 < all.length; i += 2)
          points.push([all[i]!, all[i + 1]!]);
      } else if (tag === 'path') points.push([0, 0], [0, 10]);
      else return [];
      tags.push(tag);
      return points.flatMap(([x, y]) => {
        const on = at(node, x, y);
        return [on.x, on.y];
      });
    },
  );
  return { tags: tags.join(' '), points: ink };
}

/** Sorts by place: across first, then down. */
const order = ({ points: [x = 0, y = 0] }: { points: number[] }) =>
  Math.round(x) * 1e4 + Math.round(y);

/** A scene about the middle hex, its parts turned `turn` steps clockwise. */
interface IScene {
  readonly facing: (facing: Facing) => Facing;
  readonly hex: (q: number, r: number) => { q: number; r: number };
}
const CENTRE = { q: 0, r: 0 };
const started = makeEvent(
  GameEventType.GameStarted,
  { firstSide: GameSide.Player },
  0,
);
const FOLLOWS: readonly (readonly [
  name: string,
  selector: string,
  props: (scene: IScene) => Partial<MapProps>,
])[] = [
  [
    'a front turret',
    '[data-testid="vehicle-front-turret"]',
    ({ facing }) => ({
      tokens: [
        mech({
          unitType: TokenUnitType.Vehicle,
          facing: facing(0),
          turretFacing: facing(1),
          frontTurretFacing: facing(2),
        } as Partial<IUnitToken>),
      ],
    }),
  ],
  [
    'units that share a hex',
    '[data-testid^="unit-token-"] [data-testid="front-marker"], [data-testid="hex-stack-badges"]',
    ({ facing }) => ({
      tokens: ['a', 'b', 'c'].map((unitId) =>
        mech({ unitId, facing: facing(0) }),
      ),
    }),
  ],
  [
    'smoke and fire',
    '[data-testid^="smoke-puff"], [data-testid^="engine-fire"]',
    () => ({
      tokens: [mech({ unitId: 'a' })],
      events: [
        started,
        makeEvent(
          GameEventType.LocationDestroyed,
          { unitId: 'a', location: 'left_arm' },
          1,
        ),
        makeEvent(
          GameEventType.CriticalHitResolved,
          {
            unitId: 'a',
            location: 'center_torso',
            slotIndex: 1,
            componentType: 'engine',
            componentName: 'Engine',
            effect: 'hit',
            destroyed: false,
          },
          2,
        ),
      ],
    }),
  ],
  [
    'the arc of a jumping token',
    '[data-testid="jump-arc-a"]',
    ({ hex }) => ({ tokens: [mech({ unitId: 'a', position: hex(0, -3) })] }),
  ],
  [
    'the rim of partial cover',
    '[data-map-key="cover-partial"]',
    () => ({
      hexTerrain: [
        {
          coordinate: CENTRE,
          elevation: 0,
          features: [{ type: TerrainType.LightWoods, level: 1 }],
        },
      ],
    }),
  ],
  [
    'the marks of the movement bands',
    '[data-testid="movement-band-mark"]',
    // One line of hexes: a whole area has equal places on several sides.
    ({ hex }) => {
      const line = [1, 2, 3, 4, 5, 6].map((n) => coordToKey(hex(0, -n)));
      const range = sixHexReach(CENTRE).range.filter((cell) =>
        line.includes(coordToKey(cell.hex)),
      );
      return {
        svgOverlayChildren: (
          <MovementBands
            cells={buildMovementBands(range, CENTRE)}
            traces={[]}
          />
        ),
      };
    },
  ],
  [
    'the words of the firing arcs',
    '[data-testid^="firing-arc-label-"]',
    ({ facing, hex }) => ({
      svgOverlayChildren: (
        <FiringArcOverlay
          unit={{ coord: CENTRE, facing: facing(0), unitId: 'a' }}
          hexes={[hex(0, -2), hex(0, 2)]}
          maxRange={9}
          zoom={3}
        />
      ),
    }),
  ],
  [
    'the marker of a reviewed shot',
    '[data-testid="reviewed-shot-marker"]',
    () => ({
      svgOverlayChildren: (
        <ReviewedShotMarker
          result={
            {
              sequence: 1,
              shot: { targetId: 'a', hit: true, roll: 9, toHitNumber: 7 },
              outcome: { kind: 'hit', margin: 2 },
            } as never
          }
          tokens={[mech({ unitId: 'a' })]}
          mapId="flat-long"
        />
      ),
    }),
  ],
  [
    'the padlock of a short move',
    '[data-lock-marker]',
    ({ hex }) => ({
      svgOverlayChildren: (
        <MovementTraces
          reducedMotion
          traces={[
            {
              id: 'a',
              friendly: true,
              jumping: false,
              path: [CENTRE, hex(0, -1)],
            },
          ]}
        />
      ),
    }),
  ],
  [
    'the mark of a move backwards',
    '[data-backward-mark]',
    ({ hex }) => ({
      svgOverlayChildren: (
        <MovementTraces
          reducedMotion
          traces={[
            {
              id: 'a',
              friendly: true,
              jumping: false,
              path: [CENTRE, hex(0, -1), hex(0, -2)],
              backwardLegs: [1],
            },
          ]}
        />
      ),
    }),
  ],
  [
    'the price at the end of a route',
    '[data-testid^="waypoint-total"], [data-testid^="waypoint-route-total"]',
    ({ hex }) => ({
      waypoints: {
        legs: [
          {
            from: { hex: CENTRE, facingChange: 0 },
            to: { hex: hex(1, -3), facingChange: 0 },
            path: [hex(0, -1), hex(0, -2), hex(1, -3)],
            mpCost: 3,
          },
        ],
        routeTotal: { mode: MovementType.Walk, mp: 3 },
      },
    }),
  ],
];

/**
 * The same scene on a board that is not turned, one step further round, must
 * give the same picture as on the turned one.
 */
it.each(FOLLOWS)('turns %s with the board', (_, selector, props) => {
  const drawn = (size: IBoardSize, turn: 0 | 1) => {
    const scene: IScene = {
      facing: (facing) => ((facing + turn) % 6) as Facing,
      hex: (q, r) => rotateAxialCamera({ q, r }, turn),
    };
    const path = [CENTRE, scene.hex(0, -1), scene.hex(0, -2), scene.hex(0, -3)];
    act(() => {
      useAnimationQueue.getState().reset();
      if (selector.includes('jump-arc'))
        useAnimationQueue.getState().enqueue({
          id: 'jump',
          mapId: 'flat-long',
          unitId: 'a',
          kind: 'movement',
          path,
          mode: MovementType.Jump,
        });
    });
    jest.useFakeTimers();
    const view = open({ size, ...props(scene) });
    // Far enough into a jump for its arc to show.
    act(() => jest.advanceTimersByTime(200));
    act(() => {
      interaction.setShowCoverOverlay(true);
      // The same pixels for a hex on both boards.
      interaction.setZoom(1 / fitScale(interaction.viewBox, VIEWPORT));
    });
    const found = Array.from(
      screen.getByTestId('hex-grid').querySelectorAll(selector),
    );
    const ink = found.map(inkOf);
    view.unmount();
    act(() => useAnimationQueue.getState().reset());
    jest.useRealTimers();
    // One order on both boards, whichever way their hexes are listed.
    return ink.sort((a, b) => order(a) - order(b));
  };
  const plain = drawn(hexagonOf(8), 1);
  expect(plain.length).toBeGreaterThan(0);
  const turned = drawn(LONG, 0);
  expect(turned.map(({ tags }) => tags)).toEqual(plain.map(({ tags }) => tags));
  turned.forEach(({ points }, i) =>
    points.forEach((n, k) => expect(n).toBeCloseTo(plain[i]!.points[k]!, 1)),
  );
});

it('stands every tree of the woods up on the turned board', () => {
  open();
  const trees = Array.from(document.querySelectorAll('symbol [data-tree]'));
  expect(trees.length).toBeGreaterThan(0);
  for (const tree of trees) {
    const [a, b, c, d] = multiply(parse('rotate(60)'), matrixOf(tree));
    expect([a, b, c, d].map((n) => Math.round(n * 100) / 100 + 0)).toEqual([
      1, 0, 0, 1,
    ]);
  }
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

describe.each([
  ['Long', 1440, 900, RECTANGLE_SIZES.long],
  ['Long', 844, 390, RECTANGLE_SIZES.long],
  ['Long', 390, 844, RECTANGLE_SIZES.long],
  ['Great Long', 1440, 900, RECTANGLE_SIZES.greatLong],
  ['Wide', 1440, 900, RECTANGLE_SIZES.wide],
  ['Wide', 390, 844, RECTANGLE_SIZES.wide],
  ['Great Wide', 1440, 900, RECTANGLE_SIZES.greatWide],
] as const)('the zoom of a %s map at %i x %i', (_, width, height, size) => {
  const hexPx = () =>
    interaction.zoom * fitScale(interaction.viewBox, { width, height }) * 80;
  const zoomBy = (factor: number) => act(() => interaction.zoomBy(factor));

  it.each([
    ['topDown', 'tabletop'],
    ['tabletop', 'topDown'],
  ] as const)('has the same ends in %s and %s', (from, to) => {
    stubSizerFromMount(() => ({ width, height }));
    open({ size, projectionMode: from, edgeControls: true });
    for (const [end, past, back] of [
      [1e3, 1.2, 1 / 1.2],
      [1e-3, 1 / 1.2, 1.2],
    ] as const) {
      act(() => interaction.setProjectionMode(from));
      zoomBy(end);
      const drawn = hexPx();
      act(() => interaction.setProjectionMode(to));
      expect(hexPx()).toBeCloseTo(drawn, 6);
      zoomBy(past);
      expect(hexPx()).toBeCloseTo(drawn, 6);
      zoomBy(back);
      expect(hexPx() / drawn).toBeCloseTo(back, 6);
    }
  });
});

it('never zooms against the button after the screen turned', () => {
  let box = { width: 844, height: 390 };
  stubSizerFromMount(() => box);
  open({ projectionMode: 'tabletop', edgeControls: true });
  act(() => interaction.zoomBy(1e3));
  const { zoom } = interaction;
  box = { width: 390, height: 844 };
  act(() => interaction.zoomBy(1.2));
  expect(interaction.zoom).toBeGreaterThanOrEqual(zoom);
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

  it('lies level on a wide map, and as ever on a hexagon', () => {
    const { width, height } = mapped(WIDE);
    expect(width).toBeGreaterThan(1.5 * height);
    expect(turnOf(screen.getByTestId('minimap-board'))).toBe(-30);
    cleanup();
    mapped(hexagonOf(8));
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
      // So does every word for the heading.
      expect(
        screen.getByTestId('isometric-rotation-heading'),
      ).toHaveAccessibleName(`Tabletop camera heading ${degrees} degrees`);
      expect(
        screen.getByTestId('projection-rotate-right'),
      ).toHaveAccessibleName(
        expect.stringContaining(
          `current heading ${degrees} degrees; next heading ${degrees + 60} degrees`,
        ),
      );
      act(() => interaction.rotateIsometricRight());
    }
  },
);
