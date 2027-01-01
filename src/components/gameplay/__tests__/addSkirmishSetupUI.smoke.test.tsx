/**
 * Per-change smoke test for `add-skirmish-setup-ui`.
 *
 * Covers the acceptance scenarios:
 *   10.2 Radius change recalculates hex count in preview.
 *   10.3 Same pilot assigned to two units moves rather than duplicates.
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IPilot } from '@/types/pilot';
import type { ISkirmishUnitSelection } from '@/utils/gameplay/preBattleSessionBuilder';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { PilotPicker } from '@/components/gameplay/PilotPicker';
import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainPreset } from '@/types/encounter';
import { GameSide } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import {
  createEncounterGrid,
  createGridFromTerrainPreset,
} from '@/utils/gameplay/sessionTerrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

jest.mock('@/utils/gameplay/sessionTerrain', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/sessionTerrain')
  >('@/utils/gameplay/sessionTerrain');
  return {
    ...actual,
    createEncounterGrid: jest.fn(actual.createEncounterGrid),
  };
});

// ---------------------------------------------------------------------------
// Shared fixtures
// ---------------------------------------------------------------------------

const makePilot = (overrides: Partial<IPilot> = {}): IPilot =>
  ({
    id: 'pilot-1',
    name: 'Ghost',
    callsign: 'Ghost',
    skills: { gunnery: 4, piloting: 5 },
    abilities: [],
    experience: 0,
    bv: 0,
    ...overrides,
  }) as IPilot;

const makeUnit = (): ISkirmishUnitSelection => ({
  unitId: 'wsp-1a',
  designation: 'Wasp WSP-1A',
  tonnage: 20,
  bv: 640,
  pilot: null,
});

// ---------------------------------------------------------------------------
// Task 10.2 — radius change recalculates hex count in preview.
// DeploymentZonePreview displays `Radius {radius} · N hexes`. We re-render
// with two different radii and assert the count changes per the
// hex-count formula `1 + 3*r*(r+1)`.
// ---------------------------------------------------------------------------

describe('task 10.2 — radius change recalculates hex count', () => {
  it('renders 217 hexes for radius 8 and 469 for radius 12', () => {
    const { rerender } = render(
      <DeploymentZonePreview
        size={hexagonOf(8)}
        preset={TerrainPreset.Clear}
      />,
    );
    expect(screen.getByTestId('map-size')).toHaveTextContent(
      'Radius 8 · 217 Hexes',
    );

    rerender(
      <DeploymentZonePreview
        size={hexagonOf(12)}
        preset={TerrainPreset.Clear}
      />,
    );
    expect(screen.getByTestId('map-size')).toHaveTextContent(
      'Radius 12 · 469 Hexes',
    );
  });
});

// ---------------------------------------------------------------------------
// The preview shows the battle's map. It used to paint a preset in one
// terrain while the battle grid mixes several.
// ---------------------------------------------------------------------------

describe('preview terrain matches the battle grid', () => {
  it.each(Object.values(TerrainPreset))(
    'shows every %s hex and lists exactly the terrains present',
    (preset) => {
      for (const radius of [5, 8]) {
        const grid = createGridFromTerrainPreset(radius, preset);
        const { unmount } = render(
          <DeploymentZonePreview size={hexagonOf(radius)} preset={preset} />,
        );

        const hexes = Array.from(grid.hexes.values(), (hex) => ({
          coord: hex.coord,
          level: hex.elevation,
          terrain: terrainFeaturesFromString(hex.terrain)[0]!.type,
        }));
        for (const { coord, level, terrain } of hexes) {
          const hex = screen.getByTestId(`hex-${coord.q}-${coord.r}`);
          expect(hex).toHaveAttribute('data-terrain', terrain);
          // Raised ground is shaded. Flat ground has its terrain's colour;
          // rough ground and buildings are marks on clear ground.
          if (level === 0) {
            const marked =
              terrain === TerrainType.Rough ||
              terrain === TerrainType.Building ||
              terrain === TerrainType.Road ||
              terrain === TerrainType.Pavement;
            expect(hex.querySelector('polygon')).toHaveAttribute(
              'fill',
              TERRAIN_COLORS[marked ? TerrainType.Clear : terrain],
            );
          }
        }
        const listed = screen
          .getAllByTestId(/^legend-terrain-/)
          .map((entry) => entry.dataset.testid);
        const present = new Set(
          hexes.map(({ terrain }) => `legend-terrain-${terrain}`),
        );
        expect(listed.sort()).toEqual(Array.from(present).sort());
        unmount();
      }
    },
  );
});

describe('preview of the map alone', () => {
  it('draws the map again only when the mission is another one', () => {
    const draw = jest.mocked(createEncounterGrid);
    const preview = (attacker: 'player' | 'opponent') => (
      <DeploymentZonePreview
        size={hexagonOf(5)}
        preset={TerrainPreset.Clear}
        mission={{ kind: 'convoy', attacker }}
      />
    );
    const { rerender } = render(preview('opponent'));
    rerender(preview('opponent'));
    expect(draw).toHaveBeenCalledTimes(1);
    rerender(preview('player'));
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('marks no start hexes when no units are given', () => {
    render(
      <DeploymentZonePreview
        size={hexagonOf(5)}
        preset={TerrainPreset.Clear}
      />,
    );
    expect(
      screen.getByRole('img', { name: 'Map preview' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByTestId('map-size')).toHaveTextContent(
      'Radius 5 · 91 Hexes',
    );
    expect(screen.queryByText(/Deployment Preview/)).toBeNull();
  });
});

describe('preview start hexes', () => {
  it('marks where the units of each side start on the map it draws', () => {
    const startsOn = jest.fn(() => [
      { side: GameSide.Player, position: { q: -2, r: 5 } },
      { side: GameSide.Player, position: { q: 1, r: 3 } },
      { side: GameSide.Opponent, position: { q: 0, r: -4 } },
    ]);
    render(
      <DeploymentZonePreview
        startsOn={startsOn}
        size={hexagonOf(5)}
        preset={TerrainPreset.HeavyWoods}
        mission={{ kind: 'convoy', attacker: 'player' }}
      />,
    );
    const mission = { kind: 'convoy', attacker: 'player' } as const;
    expect(startsOn).toHaveBeenCalledTimes(1);
    expect(startsOn).toHaveBeenCalledWith(
      createEncounterGrid({
        radius: 5,
        terrain: TerrainPreset.HeavyWoods,
        mission,
      }),
      mission,
    );
    const marked = (text: RegExp) =>
      screen
        .getAllByText(text)
        .map((title) => title.closest('g')!.dataset.testid)
        .sort();
    expect(marked(/· Player Start$/)).toEqual(['hex--2-5', 'hex-1-3']);
    expect(marked(/· Opponent Start$/)).toEqual(['hex-0--4']);
  });
});

// ---------------------------------------------------------------------------
// Task 10.3 — assigning a pilot already on another unit MOVES them.
// The mover lives on the page (`assignPilotMoving`); here we exercise
// the PilotPicker's affordance that exposes the "(move)" suffix when a
// pilot is already in `assignedPilotIds`. This gives us confidence the
// visual signal the user sees matches the caller-side invariant.
// ---------------------------------------------------------------------------

describe('task 10.3 — pilot-move affordance is visible', () => {
  it('flags a pilot already assigned to another unit with the (move) suffix', () => {
    const pilot = makePilot({ id: 'pilot-elite', callsign: 'Elite' });
    const units: ISkirmishUnitSelection[] = [makeUnit()];
    const assigned = new Set<string>(['pilot-elite']);
    const onAssign = jest.fn();
    render(
      <PilotPicker
        side="player"
        title="Player Pilots"
        pilots={[pilot]}
        units={units}
        assignedPilotIds={assigned}
        onAssignPilot={onAssign}
      />,
    );
    const select = screen.getByTestId('player-pilot-select-wsp-1a');
    // The (move) suffix appears on any pilot already elsewhere.
    expect(select).toHaveTextContent('(move)');
  });

  it('calls onAssignPilot when a pilot is selected so the caller can perform the move', () => {
    const pilot = makePilot({ id: 'pilot-new', callsign: 'New' });
    const units: ISkirmishUnitSelection[] = [makeUnit()];
    const onAssign = jest.fn();
    render(
      <PilotPicker
        side="player"
        title="Player Pilots"
        pilots={[pilot]}
        units={units}
        assignedPilotIds={new Set()}
        onAssignPilot={onAssign}
      />,
    );
    const select = screen.getByTestId('player-pilot-select-wsp-1a');
    fireEvent.change(select, { target: { value: 'pilot-new' } });
    expect(onAssign).toHaveBeenCalledWith('wsp-1a', pilot);
  });
});
