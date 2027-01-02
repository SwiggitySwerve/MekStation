/**
 * The 3D view shows each player the marks their Tabletop shows, and no other:
 * the same battle is drawn both ways for either side and for the game master.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { ITunnel } from '@/types/battlefield/Tunnel';
import type { IGameState, IHexTerrain } from '@/types/gameplay';
import type { IBattleMission } from '@/types/scenario/BattleMission';

import {
  GameSide,
  TerrainType,
  TokenUnitType,
  VehicleMotionType,
} from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import type { HexMapDisplayProps } from '../HexMapDisplay.types';

import { HexMapDisplay } from '../HexMapDisplay';
import { TunnelsProvider } from '../MapTunnels';
import { makeToken } from './mapFixtures.test-helpers';

const field = (
  hidden: boolean,
  detectedBySides: readonly GameSide[] = [],
  detonated = false,
) => ({ density: 10, hidden, detectedBySides, detonated });

const combatState = {
  units: {},
  minefields: {
    '0,-2': field(false),
    '1,-2': field(true),
    '-1,0': field(true, [GameSide.Player]),
    '2,0': field(true, [GameSide.Opponent]),
    '0,2': field(false, [], true),
  },
} as unknown as IGameState;

const entrance: IHexTerrain = {
  coordinate: { q: -2, r: 0 },
  elevation: 0,
  features: [bunkerAt(-2, 0)],
};
const hexTerrain: readonly IHexTerrain[] = [
  entrance,
  {
    coordinate: { q: 1, r: 1 },
    elevation: 0,
    features: [
      { type: TerrainType.Fire, level: 1 },
      { type: TerrainType.Smoke, level: 2 },
    ],
  },
];
const tunnel = {
  id: 'tunnel',
  name: 'River Tunnel',
  // The second one has lost its bunker.
  entrances: [
    { q: -2, r: 0 },
    { q: 2, r: -2 },
  ],
} as unknown as ITunnel;

const viewers = {
  player: { friendlySide: GameSide.Player },
  opponent: { friendlySide: GameSide.Opponent },
  'game master': { friendlySide: GameSide.Player, spectator: true },
} as const;

function marksIn(viewer: keyof typeof viewers, orbit: boolean): string[] {
  const props: HexMapDisplayProps = {
    size: hexagonOf(3),
    tokens: [],
    selectedHex: null,
    combatState,
    hexTerrain,
    mission: { exit: { edge: 'north' } } as unknown as IBattleMission,
    foregroundSvgChildren: <g data-map-key="order" data-testid="own-order" />,
    ...viewers[viewer],
  };
  const { container, unmount } = render(
    <TunnelsProvider value={[tunnel]}>
      <HexMapDisplay
        {...props}
        boardOverride={
          orbit
            ? ({ marks }) => <svg data-testid="orbit">{marks}</svg>
            : undefined
        }
      />
    </TunnelsProvider>,
  );
  const shown = (root: Element) =>
    [...root.querySelectorAll('[data-map-key][data-testid]')]
      .map((mark) => mark.getAttribute('data-testid')!)
      .sort();
  const found = shown(orbit ? screen.getByTestId('orbit') : container);
  // No mark stands twice on the page.
  if (orbit) expect(shown(container)).toEqual(found);
  unmount();
  return found;
}

it.each([
  ['player', ['map-mine--1,0', 'map-mine-0,-2']],
  ['opponent', ['map-mine-0,-2', 'map-mine-2,0']],
  ['game master', ['map-mine-0,-2']],
] as const)('shows the %s the marks of the Tabletop', (viewer, mines) => {
  const orbit = marksIn(viewer, true);
  expect(orbit).toEqual(marksIn(viewer, false));
  expect(orbit.filter((id) => id.startsWith('map-mine-'))).toEqual(mines);
  expect(orbit.filter((id) => id.startsWith('map-tunnel-'))).toEqual([
    'map-tunnel--2,0',
  ]);
  for (const id of ['map-fire-1,1', 'map-smoke-1,1', 'own-order'])
    expect(orbit).toContain(id);
  expect(orbit.some((id) => id.startsWith('mission-exit-hex-'))).toBe(true);
});

it('writes the depth of water and the height of aircraft as the Tabletop does', () => {
  const water = (q: number, level: number): IHexTerrain => ({
    coordinate: { q, r: 0 },
    elevation: -level,
    features: [{ type: TerrainType.Water, level }],
  });
  const fighter = (unitId: string, over: object) =>
    makeToken({
      unitId,
      unitType: TokenUnitType.Aerospace,
      position: { q: 0, r: -1 },
      altitude: 4,
      ...over,
    });
  const props: HexMapDisplayProps = {
    size: hexagonOf(3),
    selectedHex: null,
    hexTerrain: [water(1, 2), water(2, 3), water(3, 5)],
    tokens: [
      fighter('high', {}),
      fighter('landed', { position: { q: 1, r: -2 }, altitude: 0 }),
      // The player knows where it was seen, not how high it flies.
      fighter('lost', {
        side: GameSide.Opponent,
        position: { q: -2, r: 0 },
        altitude: 7,
        fogStatus: 'lastKnown',
        lastKnownPosition: { q: -2, r: 1 },
      }),
      fighter('copter', {
        unitType: TokenUnitType.Vehicle,
        vehicleMotionType: VehicleMotionType.VTOL,
        position: { q: 0, r: 2 },
        altitude: 3,
      }),
      fighter('tank', {
        unitType: TokenUnitType.Vehicle,
        vehicleMotionType: VehicleMotionType.Tracked,
        position: { q: -1, r: 2 },
      }),
    ],
  };
  const read = (root: HTMLElement) => ({
    depths: [...root.querySelectorAll('[data-terrain-badge-ink] text')].map(
      (text) => text.textContent,
    ),
    heights: [
      ...within(root).queryAllByTestId('altitude-badge'),
      ...within(root).queryAllByTestId('vehicle-altitude-badge'),
    ].map((text) => text.textContent),
  });
  const tabletop = render(<HexMapDisplay {...props} />);
  const written = read(tabletop.container);
  tabletop.unmount();
  expect(written).toEqual({
    depths: ['WTR3', 'WTR5'],
    heights: ['4', 'GND', 'ALT3'],
  });
  render(
    <HexMapDisplay
      {...props}
      boardOverride={({ marks }) => <svg data-testid="orbit">{marks}</svg>}
    />,
  );
  expect(read(screen.getByTestId('orbit'))).toEqual(written);
});

it('takes the keys of the hex cursor for the 3D view, in its heading', () => {
  const onHexClick = jest.fn();
  const onTokenClick = jest.fn();
  const onMapMenu = jest.fn();
  const revealed: unknown[] = [];
  render(
    <HexMapDisplay
      // The view underneath may be any of the three.
      projectionMode="topDown"
      size={hexagonOf(1)}
      tokens={[makeToken({ unitId: 'foe', position: { q: 1, r: -1 } })]}
      selectedHex={null}
      onHexClick={onHexClick}
      onTokenClick={onTokenClick}
      onMapMenu={onMapMenu}
      boardOverride={({ marks, cursor, menuTrigger }) => (
        <div
          {...menuTrigger}
          data-testid="host"
          tabIndex={0}
          aria-description={cursor.help(1)}
          onKeyDown={(event) =>
            cursor.press(event, {
              step: 1,
              reveal: (hex) => revealed.push(hex),
            })
          }
        >
          <svg>{marks}</svg>
        </div>
      )}
    />,
  );
  const host = screen.getByTestId('host');
  expect(host).toHaveAttribute(
    'aria-description',
    expect.stringContaining('Arrow keys explore hexes'),
  );
  // From this heading the north-western neighbour lies straight up.
  fireEvent.keyDown(host, { key: 'ArrowUp' });
  expect(revealed).toEqual([{ q: -1, r: 0 }]);
  expect(
    within(host).getByTestId('tabletop-keyboard-cursor'),
  ).toBeInTheDocument();
  // The edge of the board holds it.
  fireEvent.keyDown(host, { key: 'ArrowUp' });
  expect(revealed[1]).toEqual({ q: -1, r: 0 });
  fireEvent.keyDown(host, { key: 'Enter' });
  expect(onHexClick).toHaveBeenLastCalledWith({ q: -1, r: 0 });
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight'])
    fireEvent.keyDown(host, { key });
  expect(revealed.at(-1)).toEqual({ q: 1, r: -1 });
  fireEvent.keyDown(host, { key: 'Enter' });
  expect(onTokenClick).toHaveBeenCalledWith('foe');
  fireEvent.keyDown(host, { key: 'F10', shiftKey: true });
  expect(onMapMenu).toHaveBeenCalledWith(
    expect.objectContaining({ hex: { q: 1, r: -1 }, unitId: 'foe' }),
  );
  fireEvent.keyDown(host, { key: 'Escape' });
  expect(within(host).queryByTestId('tabletop-keyboard-cursor')).toBeNull();
});
