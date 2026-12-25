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
import { buildFromSkirmishConfig } from '@/utils/gameplay/preBattleSessionBuilder';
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

const makeUnit = (
  overrides: Partial<ISkirmishUnitSelection> = {},
): ISkirmishUnitSelection => ({
  unitId: 'wsp-1a',
  designation: 'Wasp WSP-1A',
  tonnage: 20,
  bv: 640,
  pilot: null,
  ...overrides,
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
        unitsPerSide={2}
        radius={8}
        preset={TerrainPreset.Clear}
      />,
    );
    expect(screen.getByText(/^Radius 8 /)).toHaveTextContent('217 hexes');

    rerender(
      <DeploymentZonePreview
        unitsPerSide={2}
        radius={12}
        preset={TerrainPreset.Clear}
      />,
    );
    expect(screen.getByText(/^Radius 12 /)).toHaveTextContent('469 hexes');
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
          <DeploymentZonePreview
            unitsPerSide={2}
            radius={radius}
            preset={preset}
          />,
        );

        const hexes = Array.from(grid.hexes.values(), (hex) => ({
          coord: hex.coord,
          terrain: terrainFeaturesFromString(hex.terrain)[0]!.type,
        }));
        for (const { coord, terrain } of hexes) {
          const hex = screen.getByTestId(`hex-${coord.q}-${coord.r}`);
          expect(hex).toHaveAttribute('data-terrain', terrain);
          expect(hex.querySelector('polygon')).toHaveAttribute(
            'fill',
            TERRAIN_COLORS[terrain],
          );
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
        radius={5}
        preset={TerrainPreset.Clear}
        mission={{ kind: 'convoy', attacker }}
      />
    );
    draw.mockClear();
    const { rerender } = render(preview('opponent'));
    rerender(preview('opponent'));
    expect(draw).toHaveBeenCalledTimes(1);
    rerender(preview('player'));
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('marks no start hexes when no units are given', () => {
    render(<DeploymentZonePreview radius={5} preset={TerrainPreset.Clear} />);
    expect(screen.getByText('Map Preview')).toBeInTheDocument();
    expect(screen.getByText(/^Radius 5 /)).toHaveTextContent('91 hexes');
    expect(screen.queryByText(/deployment/i)).toBeNull();
  });
});

describe('preview start hexes', () => {
  it.each([5, 17])(
    'are where the battle puts the units at radius %s',
    (radius) => {
      const side = (name: string) => ({
        units: ['a', 'b'].map((id) =>
          makeUnit({
            unitId: name + id,
            pilot: {
              pilotId: name + id,
              callsign: id,
              gunnery: 4,
              piloting: 5,
            },
          }),
        ),
      });
      const { currentState } = buildFromSkirmishConfig({
        encounterId: 'enc-1',
        mapRadius: radius,
        terrainPreset: TerrainPreset.Clear,
        player: side('p'),
        opponent: side('o'),
      });
      render(
        <DeploymentZonePreview
          unitsPerSide={2}
          radius={radius}
          preset={TerrainPreset.Clear}
        />,
      );
      const marked = (text: RegExp) =>
        screen
          .getAllByText(text)
          .map((title) => title.closest('g')!.dataset.testid)
          .sort();
      const started = (of: GameSide) =>
        Object.values(currentState.units)
          .filter((unit) => unit.side === of)
          .map(({ position }) => `hex-${position.q}-${position.r}`)
          .sort();
      expect(marked(/Player deployment/)).toEqual(started(GameSide.Player));
      expect(marked(/Opponent deployment/)).toEqual(started(GameSide.Opponent));
    },
  );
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
    const units: ISkirmishUnitSelection[] = [
      makeUnit({
        unitId: 'wsp-1a',
        designation: 'Wasp WSP-1A',
        pilot: null,
      }),
    ];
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
    const units: ISkirmishUnitSelection[] = [
      makeUnit({
        unitId: 'wsp-1a',
        designation: 'Wasp WSP-1A',
        pilot: null,
      }),
    ];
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
