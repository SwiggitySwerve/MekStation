import { fireEvent, render, screen } from '@testing-library/react';

import type { IPilot } from '@/types/pilot';

import {
  clickAndSettle,
  confirmDialog,
  fakeFolder,
  fakeFolderServer,
  viewButton,
} from '@/components/units/folders/__tests__/folderServer.test-helpers';
import PilotRosterPage from '@/pages/gameplay/pilots/index';
import { usePilotStore } from '@/stores/usePilotStore';
import { PilotStatus, PilotType } from '@/types/pilot';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

function pilot(id: string, name: string, status = PilotStatus.Active): IPilot {
  return {
    id,
    name,
    status,
    type: PilotType.Persistent,
    skills: { gunnery: 4, piloting: 5 },
    wounds: 0,
    abilities: [],
    awards: [],
    battleRecords: [],
  } as unknown as IPilot;
}

const PILOTS = [
  pilot('p1', 'Ada Kerr'),
  pilot('p2', 'Ben Kerr', PilotStatus.Retired),
  pilot('p3', 'Cyl Vane'),
];

function listed(): string[] {
  return screen
    .queryAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent ?? '');
}

async function renderPage(pilots: IPilot[] = PILOTS) {
  usePilotStore.setState({
    pilots,
    isLoading: false,
    error: null,
    showActiveOnly: false,
    searchQuery: '',
    loadPilots: () => Promise.resolve(),
  });
  render(<PilotRosterPage />);
  await screen.findByText(/^Showing \d/);
  if (pilots.length) await screen.findByRole('button', { name: 'New Folder' });
}

const tick = (name: string) =>
  screen.getByRole('checkbox', { name: `Select ${name}` });

const search = (value: string) =>
  fireEvent.change(screen.getByLabelText('Search pilots'), {
    target: { value },
  });

describe('pilot list folders', () => {
  it('has a tick box for each card, outside the card link', async () => {
    fakeFolderServer([]);
    await renderPage();

    // One for each pilot, and Active Only.
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    expect(tick('Ada Kerr').closest('a')).toBeNull();
  });

  it('applies the folder, the search and Active Only together', async () => {
    fakeFolderServer([
      fakeFolder('f1', 'Alpha', [
        ['pilot', 'p1'],
        ['pilot', 'p2'],
      ]),
    ]);
    await renderPage();

    await clickAndSettle(viewButton('Alpha 2'));
    expect(listed()).toEqual(['Ada Kerr', 'Ben Kerr']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Active Only' }));
    expect(listed()).toEqual(['Ada Kerr']);
    search('vane');
    expect(listed()).toEqual([]);
    expect(screen.getByText('No pilots match your filters')).toBeTruthy();
    search('');
    await clickAndSettle(viewButton('All Pilots 3'));
    expect(listed()).toEqual(['Ada Kerr', 'Cyl Vane']);
  });

  it('says an empty folder is empty, not that there are no pilots', async () => {
    fakeFolderServer([fakeFolder('f1', 'Alpha', [['unit', 'u1']])]);
    await renderPage();

    await clickAndSettle(viewButton('Alpha 0'));
    expect(screen.getByText('No pilots in this folder')).toBeTruthy();
    expect(screen.queryByText('No pilots yet')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Create First Pilot' }),
    ).toBeNull();
  });

  it('says there are no pilots yet when there are none', async () => {
    fakeFolderServer([]);
    await renderPage([]);

    expect(screen.getByText('No pilots yet')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Pilot Folders' })).toBeNull();
  });

  it('never calls the roster empty when it did not load', async () => {
    const loadPilots = jest.fn(() => Promise.resolve());
    usePilotStore.setState({
      pilots: [],
      isLoading: false,
      error: 'Failed to load pilots',
      showActiveOnly: false,
      searchQuery: '',
      loadPilots,
    });
    render(<PilotRosterPage />);

    expect(await screen.findByText('Failed to load pilots')).toBeTruthy();
    expect(screen.queryByText('No pilots yet')).toBeNull();
    expect(screen.queryByText(/^Showing/)).toBeNull();
    await clickAndSettle(screen.getByRole('button', { name: 'Try Again' }));
    expect(loadPilots).toHaveBeenCalledTimes(2);
  });

  it('files ticked pilots, removes one and deletes the folder', async () => {
    const server = fakeFolderServer([fakeFolder('f1', 'Alpha')]);
    await renderPage();

    fireEvent.click(tick('Ada Kerr'));
    fireEvent.click(tick('Cyl Vane'));
    expect(screen.getByText('2 Selected')).toBeTruthy();
    await clickAndSettle(screen.getByRole('button', { name: 'Add To Folder' }));
    await confirmDialog('Add');
    await clickAndSettle(viewButton('Alpha 2'));
    expect(listed()).toEqual(['Ada Kerr', 'Cyl Vane']);

    await clickAndSettle(
      screen.getByRole('button', { name: 'Clear Selection' }),
    );
    fireEvent.click(tick('Cyl Vane'));
    await clickAndSettle(
      screen.getByRole('button', { name: 'Remove From Folder' }),
    );
    expect(listed()).toEqual(['Ada Kerr']);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Folder' }));
    await confirmDialog('Delete Folder');
    expect(server.folders).toEqual([]);
    expect(listed()).toEqual(['Ada Kerr', 'Ben Kerr', 'Cyl Vane']);
  });
});
