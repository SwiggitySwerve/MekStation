import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import type { IMapConfiguration } from '@/types/encounter';

import { MapConfigEditor } from '@/pages-modules/gameplay/encounters/PreBattlePage.sections';
import { TerrainPreset } from '@/types/encounter';

const START: IMapConfiguration = {
  radius: 12,
  terrain: TerrainPreset.Urban,
  playerDeploymentZone: 'south',
  opponentDeploymentZone: 'north',
};

let saved: IMapConfiguration = START;

function Editor() {
  const [mapConfig, setMapConfig] = useState(START);
  saved = mapConfig;
  return (
    <MapConfigEditor
      mapConfig={mapConfig}
      onChange={(next) => setMapConfig((now) => ({ ...now, ...next }))}
    />
  );
}

function choose(name: string, content: string): void {
  const file = new File([content], name);
  Object.defineProperty(file, 'text', { value: async () => content });
  fireEvent.change(screen.getByTestId('map-board-input'), {
    target: { files: [file] },
  });
}

const BOARD = [
  'size 16 17',
  ...Array.from({ length: 16 * 17 }, () => 'hex 0101 0 "woods:1;magma:1" ""'),
  'end',
].join('\n');

describe('the encounter map board', () => {
  it('loads a board, takes the preset fields away, and removes it', async () => {
    render(<Editor />);

    choose('Open Ground.board', BOARD);

    await waitFor(() => screen.getByTestId('map-board-summary'));
    const summary = screen.getByTestId('map-board-summary').textContent;
    expect(summary).toContain('Open Ground');
    expect(summary).toContain('17x17 from the middle of a 16x17 board.');
    expect(summary).toContain('64 hexes of the board are outside the map.');
    expect(summary).toContain(
      'Left out, because MekStation has no rule for it: magma.',
    );
    expect(screen.queryByTestId('map-radius-select')).toBeNull();
    expect(screen.queryByTestId('terrain-preset-select')).toBeNull();
    expect(saved.radius).toBe(8);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Board' }));

    expect(saved.board).toBeNull();
    expect(screen.queryByTestId('map-board-summary')).toBeNull();
    expect(screen.getByTestId('terrain-preset-select')).toBeTruthy();
  });

  it('says why a file is not a board, and changes nothing', async () => {
    render(<Editor />);

    choose('notes.board', 'shopping list');

    expect(
      await screen.findByText(
        'This is not a MegaMek board file: it has no size line.',
      ),
    ).toBeTruthy();
    expect(saved).toEqual(START);
  });
});

describe('the encounter map', () => {
  it('is drawn for the mission and Hidden Information of the battle', () => {
    render(
      <MapConfigEditor
        mapConfig={{
          ...START,
          radius: 6,
          terrain: TerrainPreset.Rough,
          hiddenInformation: 'exact',
        }}
        mission={{ kind: 'convoy', attacker: 'player' }}
        showMap
        onChange={jest.fn()}
      />,
    );
    expect(screen.getByTestId('legend-terrain-road')).toBeTruthy();
    const rows = screen
      .getAllByTestId('start-mark-player')
      .map((mark) => mark.dataset.row);
    // Radius 6: the convoy alone would start on row 5.
    expect(new Set(rows)).toEqual(new Set(['6']));
  });
});

describe('a stored board that cannot be read', () => {
  const broken: IMapConfiguration = { ...START, boardError: 'Cannot read.' };

  it('offers to remove it, and no preview or radius of it', () => {
    const onChange = jest.fn();
    render(<MapConfigEditor mapConfig={broken} showMap onChange={onChange} />);
    expect(screen.queryByTestId('map-radius-select')).toBeNull();
    expect(screen.queryByText('Map', { exact: true })).toBeNull();
    expect(screen.getByTestId('terrain-preset-select')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Board' }));
    expect(onChange).toHaveBeenCalledWith({ board: null });
    // Another board can still be loaded over it.
    expect(
      screen.getByRole('button', { name: 'Load MegaMek Board' }),
    ).toBeInTheDocument();
  });

  it('shows the preview of a readable map', () => {
    render(<MapConfigEditor mapConfig={START} showMap onChange={jest.fn()} />);
    expect(screen.getByText('Map', { exact: true })).toBeInTheDocument();
  });
});

it('says nothing of a cut for a board that was not cut', () => {
  render(
    <MapConfigEditor
      mapConfig={{
        ...START,
        radius: 8,
        board: {
          name: 'Generated Map 7',
          radius: 8,
          width: 17,
          height: 17,
          hexesOutside: 0,
          hexes: [],
          leftOut: [],
          simplified: [],
        },
      }}
      onChange={jest.fn()}
    />,
  );
  expect(screen.getByTestId('map-board-summary')).toHaveTextContent(
    /^Generated Map 7$/,
  );
});
