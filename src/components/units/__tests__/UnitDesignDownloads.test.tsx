/**
 * @spec openspec/specs/serialization-formats/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-services/spec.md
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import type { UnitDesignExportResult } from '@/services/units/unitDesignExport';

import { UnitDesignDownloads } from '@/components/units/UnitDesignDownloads';
import { exportSavedUnitDesign } from '@/services/units/unitDesignExport';
import { UnitDesignExportFormat } from '@/services/units/unitDesignExportFormat';

jest.mock('@/services/units/unitDesignExport', () => ({
  exportSavedUnitDesign: jest.fn(),
}));

const mech = {
  id: 'saved-1',
  chassis: 'Archer',
  variant: 'ARC-2D',
  unitType: 'BattleMech',
  currentVersion: 2,
  parsedData: {},
};
const file = {
  format: UnitDesignExportFormat.MTF,
  filename: 'Archer ARC-2D.mtf',
  mimeType: 'text/plain' as const,
  content: 'chassis:Archer\n',
};
const checked = ['Chassis, model, unit type and tonnage.'];

let clicked: string[];
beforeEach(() => {
  clicked = [];
  jest.mocked(exportSavedUnitDesign).mockReset();
  URL.createObjectURL = jest.fn(() => 'blob:file');
  URL.revokeObjectURL = jest.fn();
  jest
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.download);
    });
});
afterEach(() => jest.restoreAllMocks());

function resolveWith(result: UnitDesignExportResult) {
  jest.mocked(exportSavedUnitDesign).mockResolvedValue(result);
}

it('downloads a file that read back unchanged, without calling it lossless', async () => {
  resolveWith({
    status: 'ready',
    file,
    readBackMatches: true,
    caveats: [],
    checked,
  });
  render(<UnitDesignDownloads unit={mech} />);

  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));
  expect(
    screen.getByRole('button', { name: 'Preparing MTF…' }),
  ).toHaveAttribute('aria-busy', 'true');

  const status = await screen.findByRole('status');
  expect(clicked).toEqual(['Archer ARC-2D.mtf']);
  expect(exportSavedUnitDesign).toHaveBeenCalledWith(mech);
  expect(status).toHaveTextContent(
    'Downloaded Archer ARC-2D.mtf. Verified in MekStation. Other programs may differ.',
  );
  const checks = screen.getByText('Read-back checks');
  expect(checks.tagName).toBe('SUMMARY');
  expect(checks).toHaveClass('min-h-[44px]');
  const details = checks.closest('details')!;
  expect(details).toHaveTextContent(checked[0]);
  expect(details).toHaveTextContent(
    'Library history and IDs stay in MekStation.',
  );
  expect(status.textContent).not.toMatch(/lossless|identical to/i);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:file');
});

it('lists the caveats and downloads only when the player chooses to', async () => {
  resolveWith({
    status: 'ready',
    file,
    readBackMatches: false,
    caveats: [
      'Weapon quirks saved without a slot are not written (Medium Laser).',
    ],
    checked,
  });
  render(<UnitDesignDownloads unit={mech} />);
  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Archer ARC-2D.mtf has differences.');
  expect(alert).not.toHaveTextContent('Review these differences');
  expect(alert).toHaveTextContent('Weapon quirks saved without a slot');
  expect(clicked).toEqual([]);
  expect(screen.getByRole('button', { name: 'Download MTF' })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(clicked).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Download anyway' }),
  );
  expect(clicked).toEqual(['Archer ARC-2D.mtf']);
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent(
    'Downloaded Archer ARC-2D.mtf with differences.',
  );
  expect(status).not.toHaveTextContent('Reads back the same');
  expect(screen.getByText(/Weapon quirks saved without a slot/)).toBeVisible();
  expect(screen.getByText(checked[0])).toBeInTheDocument();
});

it('explains a refusal with its details and writes nothing', async () => {
  resolveWith({
    status: 'refused',
    reason: 'export-failed' as never,
    format: UnitDesignExportFormat.MTF,
    message: 'MekStation cannot write this design as a MTF file yet.',
    details: ['Export error: Error: Cannot export cockpit identity: Wobbly'],
  });
  render(<UnitDesignDownloads unit={mech} />);
  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('cannot write this design as a MTF file yet');
  expect(alert).toHaveTextContent('Cannot export cockpit identity: Wobbly');
  expect(alert).toHaveClass('[overflow-wrap:anywhere]');
  expect(clicked).toEqual([]);
  expect(screen.getByRole('button', { name: 'Download MTF' })).toBeEnabled();
});

it('reports an unexpected failure instead of staying busy', async () => {
  jest
    .mocked(exportSavedUnitDesign)
    .mockRejectedValue(new Error('chunk failed'));
  render(<UnitDesignDownloads unit={mech} />);
  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't prepare the MTF. Reload and try again.",
  );
  expect(clicked).toEqual([]);
});

it('offers BLK for a non-mech family', () => {
  render(
    <UnitDesignDownloads
      unit={{ ...mech, unitType: 'Tank', parsedData: { family: 'vehicles' } }}
    />,
  );
  expect(screen.getByRole('button', { name: 'Download BLK' })).toBeEnabled();
});

it('keeps capital ships view-only and says why', () => {
  render(
    <UnitDesignDownloads
      unit={{
        ...mech,
        unitType: 'DropShip',
        parsedData: { family: 'capital' },
      }}
    />,
  );
  expect(screen.queryByRole('button')).toBeNull();
  expect(
    screen.getByTestId('unit-design-download-unavailable'),
  ).toHaveTextContent(
    'Capital ships are view-only in MekStation, so they cannot be downloaded as BLK files yet.',
  );
  expect(exportSavedUnitDesign).not.toHaveBeenCalled();
});

it('does not download after the page is left mid-preparation', async () => {
  let finish!: (result: UnitDesignExportResult) => void;
  jest.mocked(exportSavedUnitDesign).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { unmount } = render(<UnitDesignDownloads unit={mech} />);
  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));
  await waitFor(() => expect(exportSavedUnitDesign).toHaveBeenCalled());
  unmount();
  await act(async () => {
    finish({
      status: 'ready',
      file,
      readBackMatches: true,
      caveats: [],
      checked,
    });
  });
  expect(clicked).toEqual([]);
});

// Next keeps this page mounted when the route moves to another design, and a
// save or revert changes the revision in place.
it.each([
  ['another design', { ...mech, id: 'saved-2', chassis: 'Atlas' }],
  ['a newer revision', { ...mech, currentVersion: 3 }],
])(
  'drops a file prepared for the previous design when the page shows %s',
  async (_case, next) => {
    let finish!: (result: UnitDesignExportResult) => void;
    jest.mocked(exportSavedUnitDesign).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { rerender } = render(<UnitDesignDownloads unit={mech} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));
    await waitFor(() =>
      expect(exportSavedUnitDesign).toHaveBeenCalledWith(mech),
    );

    rerender(<UnitDesignDownloads unit={next} />);
    expect(screen.getByRole('button', { name: 'Download MTF' })).toBeEnabled();
    await act(async () => {
      finish({
        status: 'ready',
        file,
        readBackMatches: true,
        caveats: [],
        checked,
      });
    });
    expect(clicked).toEqual([]);
    expect(screen.queryByRole('status')).toBeNull();
  },
);

it('never offers the previous design file for review after the page changes', async () => {
  resolveWith({
    status: 'ready',
    file,
    readBackMatches: false,
    caveats: [
      'Saved settings that read back differently: armor allocation differs.',
    ],
    checked,
  });
  const { rerender } = render(<UnitDesignDownloads unit={mech} />);
  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));
  expect(
    await screen.findByRole('button', { name: 'Download anyway' }),
  ).toBeEnabled();

  rerender(<UnitDesignDownloads unit={{ ...mech, id: 'saved-2' }} />);
  expect(screen.queryByRole('button', { name: 'Download anyway' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: 'Download MTF' })).toBeEnabled();
  expect(clicked).toEqual([]);
});

it('ignores an earlier request once a newer one for the same design starts', async () => {
  const finishers: ((result: UnitDesignExportResult) => void)[] = [];
  jest.mocked(exportSavedUnitDesign).mockImplementation(
    () =>
      new Promise((resolve) => {
        finishers.push(resolve);
      }),
  );
  const { rerender } = render(<UnitDesignDownloads unit={mech} />);
  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));
  await waitFor(() => expect(finishers).toHaveLength(1));
  // Away and back again: the first request belongs to the earlier visit.
  rerender(<UnitDesignDownloads unit={{ ...mech, id: 'saved-2' }} />);
  rerender(<UnitDesignDownloads unit={mech} />);
  fireEvent.click(screen.getByRole('button', { name: 'Download MTF' }));
  await waitFor(() => expect(finishers).toHaveLength(2));

  await act(async () => {
    finishers[0]({
      status: 'ready',
      file,
      readBackMatches: true,
      caveats: [],
      checked,
    });
  });
  expect(clicked).toEqual([]);
  await act(async () => {
    finishers[1]({
      status: 'ready',
      file,
      readBackMatches: true,
      caveats: [],
      checked,
    });
  });
  expect(clicked).toEqual(['Archer ARC-2D.mtf']);
});
