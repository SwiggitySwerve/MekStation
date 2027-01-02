/**
 * The Tabletop's own mark layers over the 3D picture: each stands where the
 * camera sees its hex, and a zone lies on the ground in perspective.
 */
import { render, screen } from '@testing-library/react';
import React from 'react';
import { PerspectiveCamera, Vector3 } from 'three';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import {
  buildBoard3D,
  hexToWorld,
  renderedTop,
} from '../../BattleView3D/battleView3d.model';
import { MapFireLayer } from '../../HexMapDisplay/MapFireLayer';
import { MissionExitLayer } from '../../HexMapDisplay/MissionExitLayer';
import { OrbitReadings } from '../../HexMapDisplay/OrbitReadings';
import { LOSLine } from '../../HexMapDisplay/Overlays';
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
