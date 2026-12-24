import { fireEvent, render, screen } from '@testing-library/react';

import type { IForce } from '@/types/force';

import {
  clickAndSettle,
  confirmDialog,
  fakeFolder,
  fakeFolderServer,
  viewButton,
} from '@/components/units/folders/__tests__/folderServer.test-helpers';
import ForceRosterPage from '@/pages/gameplay/forces/index';
import { useForceStore } from '@/stores/useForceStore';
import { ForceStatus, ForceType } from '@/types/force';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

function force(id: string, name: string, parentId?: string): IForce {
  return {
    id,
    name,
    parentId,
    forceType: ForceType.Lance,
    status: ForceStatus.Active,
    childIds: [],
    assignments: [],
    stats: {
      totalBV: 0,
      totalTonnage: 0,
      assignedPilots: 0,
      assignedUnits: 0,
      emptySlots: 4,
    },
  } as unknown as IForce;
}

const FORCES = [
  force('a', 'Red Lance'),
  force('b', 'Blue Lance'),
  force('c', 'Green Lance'),
  force('d', 'Red Section', 'a'),
];

function listed(): string[] {
  return screen
    .queryAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent ?? '');
}

async function renderPage(forces: IForce[] = FORCES) {
  useForceStore.setState({
    forces,
    isLoading: false,
    error: null,
    searchQuery: '',
    loadForces: () => Promise.resolve(),
  });
  render(<ForceRosterPage />);
  await screen.findByText(/^Showing \d/);
  if (forces.length) await screen.findByRole('button', { name: 'New Folder' });
}

const tick = (name: string) =>
  screen.getByRole('checkbox', { name: `Select ${name}` });

const search = (value: string) =>
  fireEvent.change(screen.getByLabelText('Search forces'), {
    target: { value },
  });

describe('force list folders', () => {
  it('has a tick box for each listed card, outside the card', async () => {
    fakeFolderServer([]);
    await renderPage();

    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(
      tick('Red Lance').closest('[data-testid^="force-card-"]'),
    ).toBeNull();
    expect(viewButton('All Forces 3')).toBeTruthy();
    expect(screen.getByText('Showing 3 forces')).toBeTruthy();
  });

  it('applies the folder and the search together', async () => {
    fakeFolderServer([
      fakeFolder('f1', 'Alpha', [
        ['force', 'a'],
        ['force', 'b'],
      ]),
    ]);
    await renderPage();

    await clickAndSettle(viewButton('Alpha 2'));
    expect(listed()).toEqual(['Red Lance', 'Blue Lance']);
    search('red');
    expect(listed()).toEqual(['Red Lance']);
    search('green');
    expect(screen.getByText('No forces match your search')).toBeTruthy();
  });

  it('says an empty folder is empty, not that there are no forces', async () => {
    fakeFolderServer([fakeFolder('f1', 'Alpha', [['pilot', 'p1']])]);
    await renderPage();

    await clickAndSettle(viewButton('Alpha 0'));
    expect(screen.getByText('No forces in this folder')).toBeTruthy();
    expect(screen.queryByText('No forces yet')).toBeNull();
  });

  it('says there are no forces yet when there are none', async () => {
    fakeFolderServer([]);
    await renderPage([]);

    expect(screen.getByText('No forces yet')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Force Folders' })).toBeNull();
  });

  it('files ticked forces, removes one and deletes the folder', async () => {
    const server = fakeFolderServer([fakeFolder('f1', 'Alpha')]);
    await renderPage();

    fireEvent.click(tick('Red Lance'));
    fireEvent.click(tick('Green Lance'));
    await clickAndSettle(screen.getByRole('button', { name: 'Add To Folder' }));
    await confirmDialog('Add');
    await clickAndSettle(viewButton('Alpha 2'));
    expect(listed()).toEqual(['Red Lance', 'Green Lance']);

    await clickAndSettle(
      screen.getByRole('button', { name: 'Clear Selection' }),
    );
    fireEvent.click(tick('Green Lance'));
    await clickAndSettle(
      screen.getByRole('button', { name: 'Remove From Folder' }),
    );
    expect(listed()).toEqual(['Red Lance']);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Folder' }));
    await confirmDialog('Delete Folder');
    expect(server.folders).toEqual([]);
    expect(listed()).toEqual(['Red Lance', 'Blue Lance', 'Green Lance']);
  });
});
