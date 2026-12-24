import { fireEvent, render, screen, within } from '@testing-library/react';

import { FolderBar } from '@/components/units/folders/UnitFolderBar';

import {
  clickAndSettle,
  confirmDialog,
  fakeFolder,
  fakeFolderServer,
  viewButton,
} from './folderServer.test-helpers';

describe.each([
  {
    kind: 'pilot' as const,
    one: 'pilot',
    many: 'pilots',
    all: 'All Pilots',
    region: 'Pilot Folders',
  },
  {
    kind: 'force' as const,
    one: 'force',
    many: 'forces',
    all: 'All Forces',
    region: 'Force Folders',
  },
])('FolderBar for $many', ({ kind, many, one, all, region }) => {
  const shownIds = jest.fn();

  async function renderBar(ticked: string[] = []) {
    render(
      <FolderBar
        kind={kind}
        itemIds={['a', 'b', 'c']}
        selectedIds={new Set(ticked)}
        onFilterChange={shownIds}
      />,
    );
    await screen.findByRole('button', { name: 'New Folder' });
  }

  beforeEach(() => shownIds.mockClear());

  it('counts only its own kind in a folder that holds several', async () => {
    fakeFolderServer([
      fakeFolder('f1', 'Alpha', [
        [kind, 'a'],
        ['unit', 'b'],
        ['unit', 'c'],
      ]),
    ]);
    await renderBar();

    expect(screen.getByRole('region', { name: region })).toBeTruthy();
    expect(viewButton(`${all} 3`)).toBeTruthy();
    expect(viewButton('Not In A Folder 2')).toBeTruthy();

    await clickAndSettle(viewButton('Alpha 1'));
    expect(shownIds).toHaveBeenLastCalledWith(new Set(['a']));
  });

  it('files and removes the ticked ones as its own kind', async () => {
    const server = fakeFolderServer([
      fakeFolder('f1', 'Alpha', [['unit', 'a']]),
    ]);
    await renderBar(['a', 'b']);

    await clickAndSettle(screen.getByRole('button', { name: 'Add To Folder' }));
    await confirmDialog('Add');
    expect(screen.getByRole('status').textContent).toBe(
      `Added 2 ${many} to "Alpha".`,
    );
    expect(server.folders[0].items).toEqual([
      { itemType: 'unit', itemId: 'a' },
      { itemType: kind, itemId: 'a' },
      { itemType: kind, itemId: 'b' },
    ]);

    await clickAndSettle(viewButton('Alpha 2'));
    await clickAndSettle(
      screen.getByRole('button', { name: 'Remove From Folder' }),
    );
    expect(screen.getByRole('status').textContent).toBe(
      `Removed 2 ${many} from "Alpha".`,
    );
    // The design filed under the same id stays.
    expect(server.folders[0].items).toEqual([
      { itemType: 'unit', itemId: 'a' },
    ]);
  });

  it.each([
    ['nothing', [], many],
    ['only its own kind', [[kind, 'a']], many],
    [
      'designs as well',
      [
        ['unit', 'z'],
        [kind, 'a'],
      ],
      `${many} and designs`,
    ],
    ['only designs', [['unit', 'z']], 'designs'],
  ] as const)(
    'says what stays saved when the folder holds %s',
    async (_case, items, words) => {
      fakeFolderServer([fakeFolder('f1', 'Alpha', items)]);
      await renderBar();
      await clickAndSettle(screen.getByRole('button', { name: /^Alpha/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Delete Folder' }));

      expect(
        within(screen.getByRole('dialog')).getByText(/stay\s+saved/)
          .textContent,
      ).toBe(`Delete the folder "Alpha"? The ${words} in it stay saved.`);
      await confirmDialog('Delete Folder');
      expect(screen.getByRole('status').textContent).toBe(
        `Folder "Alpha" deleted. Its ${words} stay saved.`,
      );
    },
  );

  it('asks for a folder first in its own words', async () => {
    fakeFolderServer([]);
    await renderBar(['a']);

    expect(
      screen.getByText(`Make a folder to group the selected ${many}.`),
    ).toBeTruthy();
    expect(one).toBe(kind);
  });
});
