/**
 * The Tabletop's own mark layers over the 3D picture: each stands where the
 * camera sees its hex, and a zone lies on the ground in perspective.
 */
import { render, screen } from '@testing-library/react';
import React from 'react';
import { PerspectiveCamera, Vector3 } from 'three';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import {
  GameSide,
  TerrainType,
  TokenUnitType,
  VehicleMotionType,
} from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import {
  buildBoard3D,
  hexToWorld,
  renderedTop,
} from '../../BattleView3D/battleView3d.model';
import { BattleShotMarkers } from '../../compactBattle/BattleShotLayers';
import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { makeToken } from '../../effects/__tests__/effectsToken.test-helpers';
import { DESKTOP_SURFACE } from '../../HexMapDisplay/__tests__/mapViewport.test-helpers';
import { HexMapDisplay } from '../../HexMapDisplay/HexMapDisplay';
import { hexPlaces } from '../../HexMapDisplay/hexStack';
import { MapFireLayer } from '../../HexMapDisplay/MapFireLayer';
import { MissionExitLayer } from '../../HexMapDisplay/MissionExitLayer';
import { OrbitReadings } from '../../HexMapDisplay/OrbitReadings';
import { LOSLine } from '../../HexMapDisplay/Overlays';
import { hexToPixel } from '../../HexMapDisplay/renderHelpers';
import { TabletopProjectionContext } from '../../HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { BackwardMarks } from '../../turnSequence/MovementTraces';
import { OrbitMarks } from '../OrbitMarks';
import { type IOrbitView } from '../orbitProjection';

const hill: IHexTerrain = {
  coordinate: { q: 2, r: -1 },
  elevation: 4,
  features: [{ type: TerrainType.Fire, level: 1 }],
};
const board = buildBoard3D(4, [hill]);
const WIDTH = 800;
const HEIGHT = 600;

function camera(turn = 0): PerspectiveCamera {
  const eye = new PerspectiveCamera(40, WIDTH / HEIGHT, 0.5, 600);
  eye.position.set(20 * Math.sin(turn), 14, 20 * Math.cos(turn));
  eye.lookAt(0, 0, 0);
  eye.updateMatrixWorld();
  return eye;
}

function viewOf(eye: PerspectiveCamera): IOrbitView {
  return {
    matrix: eye.projectionMatrix.clone().multiply(eye.matrixWorldInverse)
      .elements,
    width: WIDTH,
    height: HEIGHT,
    scale: 0.8,
    step: 0,
  };
}

function seen(eye: PerspectiveCamera, hex: IHexCoordinate, dx = 0, dz = 0) {
  const { x, z } = hexToWorld(hex);
  const top = renderedTop(board.byKey.get(`${hex.q},${hex.r}`)!);
  const p = new Vector3(x + dx, top, z + dz).project(eye);
  return { x: ((1 + p.x) / 2) * WIDTH, y: ((1 - p.y) / 2) * HEIGHT };
}

const marks = (view: IOrbitView, children: React.ReactNode, ground = board) => (
  // The board underneath has a camera of its own, which must not be used.
  <TabletopProjectionContext.Provider
    value={createTabletopProjection([], new Map(), 0)}
  >
    <OrbitMarks board={ground} initialView={view}>
      {children}
    </OrbitMarks>
  </TabletopProjectionContext.Provider>
);

/** Where a path or line point lands on the screen. */
const onScreen = (x: string | number, y: string | number) => ({
  x: Number(x) * 0.8,
  y: Number(y) * 0.8,
});

it.each([0, Math.PI / 3, Math.PI])(
  'stands a mark over its raised hex from heading %d',
  (turn) => {
    const eye = camera(turn);
    render(marks(viewOf(eye), <MapFireLayer hexTerrain={[hill]} />));
    const [, x, y] =
      /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
        screen
          .getByTestId('map-fire-2,-1')
          .firstElementChild!.getAttribute('transform')!,
      ) ?? [];
    const at = seen(eye, hill.coordinate);
    expect(onScreen(x, y).x).toBeCloseTo(at.x, 1);
    expect(onScreen(x, y).y).toBeCloseTo(at.y, 1);
  },
);

it('draws the line of sight between the two hexes the camera sees', () => {
  const eye = camera(1);
  const { container } = render(
    marks(
      viewOf(eye),
      <LOSLine from={{ q: 0, r: 0 }} to={hill.coordinate} hasLOS aiming />,
    ),
  );
  const line = container.querySelector('line')!;
  const end = seen(eye, hill.coordinate);
  const drawn = onScreen(line.getAttribute('x2')!, line.getAttribute('y2')!);
  expect(drawn.x).toBeCloseTo(end.x, 1);
  expect(drawn.y).toBeCloseTo(end.y, 1);
});

it('lays a zone on the ground: each corner where the camera sees it', () => {
  const eye = camera();
  render(
    marks(viewOf(eye), <MissionExitLayer edge="north" size={hexagonOf(4)} />),
  );
  const hex = { q: 0, r: -4 };
  const points = screen
    .getByTestId('mission-exit-hex-0,-4')
    .getAttribute('d')!
    .slice(1, -1)
    .split('L')
    .map((point) => point.split(','));
  expect(points).toHaveLength(6);
  points.forEach(([x, y], i) => {
    const turn = (Math.PI / 3) * i;
    const at = seen(eye, hex, 0.92 * Math.cos(turn), 0.92 * Math.sin(turn));
    expect(onScreen(x, y).x).toBeCloseTo(at.x, 1);
    expect(onScreen(x, y).y).toBeCloseTo(at.y, 1);
  });
});

it('puts ground behind the camera below the picture, where its edge leaves', () => {
  const eye = camera();
  eye.position.set(0, 2, 0);
  eye.lookAt(0, 2, -5);
  eye.updateMatrixWorld();
  render(
    marks(
      viewOf(eye),
      <MapFireLayer
        hexTerrain={[{ ...hill, coordinate: { q: 0, r: 4 }, elevation: 0 }]}
      />,
    ),
  );
  const [, x, y] =
    /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
      screen
        .getByTestId('map-fire-0,4')
        .firstElementChild!.getAttribute('transform')!,
    ) ?? [];
  expect(onScreen(x, y).x).toBeCloseTo(WIDTH / 2);
  expect(onScreen(x, y).y).toBeGreaterThan(5 * HEIGHT);
});

it('marks each leg walked backwards beside it, also where the whole route is', () => {
  const eye = camera();
  const path = [
    { q: 0, r: 2 },
    { q: 0, r: 1 },
    { q: 0, r: 0 },
  ];
  const draft = { id: 'own', friendly: true, jumping: false, draft: true };
  const { container, rerender } = render(
    marks(
      viewOf(eye),
      <BackwardMarks traces={[{ ...draft, path, backwardLegs: [1, 2] }]} />,
    ),
  );
  const found = () =>
    [...container.querySelectorAll('[data-backward-mark]')].map((mark) => {
      const [, x, y] = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(
        mark.getAttribute('transform')!,
      )!;
      return onScreen(x, y);
    });
  // 3D writes no price that could say "backwards", as the Tabletop's does.
  const [first, second] = found();
  expect(found()).toHaveLength(2);
  // Half way up the leg and clear of it, on the ground the camera sees.
  const low = seen(eye, path[0]);
  const middle = seen(eye, path[1]);
  expect(first.y).toBeLessThan(low.y);
  expect(first.y).toBeGreaterThan(middle.y);
  expect(first.x - middle.x).toBeCloseTo(
    seen(eye, path[1], 0.76, Math.sqrt(3) / 2).x - middle.x,
    1,
  );
  expect(second.y).toBeLessThan(middle.y);
  rerender(
    marks(
      viewOf(eye),
      <BackwardMarks traces={[{ ...draft, path, backwardLegs: [2] }]} />,
    ),
  );
  expect(found()).toEqual([second]);
});

it.each([0.3, 0.8, 2])(
  'keeps the depth of water readable within its hex at %d pixels per map unit',
  (scale) => {
    const water: IHexTerrain = {
      coordinate: { q: 1, r: 1 },
      elevation: -3,
      features: [{ type: TerrainType.Water, level: 3 }],
    };
    const lake = buildBoard3D(4, [water]);
    const { container } = render(
      marks(
        { ...viewOf(camera()), scale },
        <OrbitReadings hexTerrain={[water]} tokens={[]} />,
        lake,
      ),
    );
    const ink = container.querySelector('[data-terrain-badge-ink]')!;
    const [, growth] = /scale\(([\d.]+)\)/.exec(
      ink.parentElement!.parentElement!.getAttribute('transform')!,
    )!;
    // On the far half of its hex, which the near bank never hides.
    const [, top] = /translate\([-\d.]+ ([-\d.]+)\)/.exec(
      ink.parentElement!.parentElement!.getAttribute('transform')!,
    )!;
    const eye = camera();
    const { x, z } = hexToWorld(water.coordinate);
    const level = renderedTop(lake.byKey.get('1,1')!);
    const middle = new Vector3(x, level, z).project(eye);
    expect(Number(top) * scale).toBeLessThan(((1 - middle.y) / 2) * HEIGHT);
    const size = (name: string) =>
      Number(
        ink
          .querySelector(name === 'width' ? 'rect' : 'text')!
          .getAttribute(name),
      ) * Number(growth);
    // A hex is 80 map units wide.
    expect(size('width')).toBeLessThan(80);
    expect(size('font-size') * scale).toBeGreaterThanOrEqual(
      scale === 0.3 ? 6 : 11,
    );
  },
);

describe('two enemies in one hex', () => {
  const hex = { q: 1, r: 0 };
  const copter = (unitId: string) => ({
    ...makeToken(unitId, hex, GameSide.Opponent),
    unitType: TokenUnitType.Vehicle as const,
    vehicleMotionType: VehicleMotionType.VTOL,
    altitude: unitId === 'first' ? 3 : 5,
  });
  const pair = [copter('first'), copter('second')];
  const places = hexPlaces([{ hex, unitIds: ['first', 'second'] }]);
  const at = (eye: PerspectiveCamera, unitId: string) => {
    const { x, y } = places.get(unitId)!;
    return seen(eye, hex, x / HEX_SIZE, y / HEX_SIZE);
  };
  const shift = (element: Element) => {
    const [, x, y] = /translate\(([-\d.e]+) ([-\d.e]+)\)/.exec(
      element.getAttribute('transform')!,
    )!;
    return { x: Number(x), y: Number(y) };
  };
  const show = (eye: PerspectiveCamera, surface: object) =>
    render(
      <BattleSurface.Provider
        value={{ ...DESKTOP_SURFACE, ...surface } as unknown as IBattleSurface}
      >
        <HexMapDisplay
          size={hexagonOf(4)}
          tokens={pair}
          selectedHex={null}
          projectionMode="tabletop"
          svgOverlayChildren={<BattleShotMarkers tokens={pair} mapId="map" />}
          boardOverride={({ marks }) => (
            <OrbitMarks board={board} initialView={viewOf(eye)}>
              {marks}
            </OrbitMarks>
          )}
        />
      </BattleSurface.Provider>,
    );

  it.each([0, Math.PI / 3, Math.PI])(
    'puts sights and heights on their own unit from heading %d',
    (turn) => {
      const eye = camera(turn);
      for (const focusedTargetId of ['first', 'second']) {
        const { unmount } = show(eye, {
          shooting: { choices: new Map(), reach: new Map() },
          aim: { intent: { focusedTargetId } },
        });
        const sights = screen.getByTestId('compact-target-reticle');
        const middle = shift(sights.firstElementChild!);
        const own = shift(
          sights.querySelector('[stroke-linecap="round"][fill="none"]')!,
        );
        const unit = at(eye, focusedTargetId);
        const radius = HEX_SIZE * 0.8;
        expect(middle.x * 0.8 + own.x).toBeCloseTo(unit.x, 1);
        expect(middle.y * 0.8 + own.y).toBeCloseTo(unit.y - radius / 4, 1);
        for (const [unitId, height] of [
          ['first', 'ALT3'],
          ['second', 'ALT5'],
        ]) {
          const badge = screen
            .getAllByTestId('vehicle-altitude-badge')
            .find(
              (each) =>
                each.textContent === height &&
                each.closest('[data-testid="orbit-readings"]'),
            )!;
          const foot = shift(badge.parentElement!.parentElement!);
          expect(foot.x * 0.8).toBeCloseTo(at(eye, unitId).x, 1);
          expect(foot.y * 0.8).toBeCloseTo(at(eye, unitId).y, 1);
        }
        unmount();
      }
    },
  );

  it.each([0, 1, 2, 3, 4, 5])(
    'sets the numbers of a split attack beside their own unit from heading %d',
    (step) => {
      const eye = camera((step * Math.PI) / 3);
      show(eye, {
        shooting: {
          choices: new Map(),
          reach: new Map(),
          targetNumbers: new Map([
            ['first', 1],
            ['second', 2],
          ]),
        },
      });
      const middle = seen(eye, hex);
      for (const [own, other] of [
        ['first', 'second'],
        ['second', 'first'],
      ]) {
        const number = document.querySelector(`[data-split-target="${own}"]`)!;
        const x = middle.x + Number(number.getAttribute('x'));
        const y = middle.y + Number(number.getAttribute('y'));
        const away = (unitId: string) => {
          const unit = at(eye, unitId);
          return Math.hypot(unit.x - x, unit.y - y);
        };
        expect(away(own)).toBeLessThan(away(other));
        // At the height of its sights, not of the middle of the hex.
        expect(y).toBeCloseTo(at(eye, own).y - (HEX_SIZE * 0.8) / 4, 1);
      }
    },
  );

  it('keeps both numbers beside the sights from straight above, where the two stand as one', () => {
    render(
      <BattleSurface.Provider
        value={
          {
            ...DESKTOP_SURFACE,
            shooting: {
              choices: new Map(),
              reach: new Map(),
              targetNumbers: new Map([
                ['first', 1],
                ['second', 2],
              ]),
            },
          } as unknown as IBattleSurface
        }
      >
        <HexMapDisplay
          size={hexagonOf(4)}
          tokens={pair}
          selectedHex={null}
          projectionMode="topDown"
          svgOverlayChildren={<BattleShotMarkers tokens={pair} mapId="map" />}
        />
      </BattleSurface.Provider>,
    );
    const middle = hexToPixel(hex);
    const sides = ['first', 'second'].map((id) => {
      const number = document.querySelector(`[data-split-target="${id}"]`)!;
      expect(Number(number.getAttribute('y')) - middle.y).toBeCloseTo(-10, 5);
      return Math.sign(Number(number.getAttribute('x')) - middle.x);
    });
    expect(sides).toEqual([-1, 1]);
  });
});
