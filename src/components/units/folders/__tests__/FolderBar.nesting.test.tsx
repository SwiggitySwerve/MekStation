import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { FOLDER_ITEM_KINDS } from '@/components/units/folders/folderItemKinds';
import { FolderBar } from '@/components/units/folders/UnitFolderBar';

import {
  clickAndSettle,
  confirmDialog,
  fakeFolder,
  fakeFolderServer,
  viewButton,
} from './folderServer.test-helpers';

const press = (name: string) =>
  clickAndSettle(screen.getByRole('button', { name }));
const dialog = () => within(screen.getByRole('dialog'));
const notice = () => screen.getByRole('status').textContent;
/** Names of the buttons inside the named part of the bar. */
const buttonsIn = (role: 'navigation' | 'group', name: string) =>
  within(screen.getByRole(role, { name }))
    .getAllByRole('button')
    .map((button) => button.textContent);
const focused = () => document.activeElement?.textContent;

describe.each(['unit', 'pilot', 'force'] as const)(
  'folders inside folders: %s',
  (kind) => {
    const { many, allLabel } = FOLDER_ITEM_KINDS[kind];
    const shownIds = jest.fn();
    const filed = (...ids: string[]) => ids.map((id) => [kind, id] as const);

    /** Company > Lance > Scouts, Company > Support, and Reserve. */
    function nestedServer() {
      return fakeFolderServer([
        fakeFolder('company', 'Company', filed('a')),
        fakeFolder('lance', 'Lance', filed('b'), 'company'),
        fakeFolder('scouts', 'Scouts', filed('c'), 'lance'),
        fakeFolder('support', 'Support', [], 'company'),
        fakeFolder('reserve', 'Reserve', filed('c')),
      ]);
    }

    /** A page that keeps the ticks, as the three lists do. */
    function Page({ ticked }: { ticked: string[] }) {
      const [selected, setSelected] = useState(new Set(ticked));
      return (
        <FolderBar
          kind={kind}
          itemIds={['a', 'b', 'c', 'd']}
          selectedIds={selected}
          onFilterChange={shownIds}
          onClearSelection={() => setSelected(new Set())}
        />
      );
    }

    async function renderBar(ticked: string[] = []) {
      render(<Page ticked={ticked} />);
      await screen.findByRole('button', { name: 'New Folder' });
    }

    const openScouts = async () => {
      await press('Company 3');
      await press('Lance 2');
      await press('Scouts 1');
    };

    beforeEach(() => shownIds.mockClear());

    it('shows one level at a time with a trail back', async () => {
      nestedServer();
      await renderBar();

      expect(viewButton('Company 3')).toBeTruthy();
      expect(viewButton('Reserve 1')).toBeTruthy();
      expect(viewButton('Not In A Folder 1')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /Lance|Scouts/ })).toBeNull();

      await press('Company 3');
      expect(shownIds).toHaveBeenLastCalledWith(new Set(['a', 'b', 'c']));
      expect(buttonsIn('navigation', 'Folder Trail')).toEqual([
        `${allLabel}4`,
        'Company3',
      ]);
      expect(buttonsIn('group', 'Folders In "Company"')).toEqual([
        'Lance2',
        'Support0',
        'New Folder',
      ]);
      expect(screen.queryByRole('button', { name: /Reserve/ })).toBeNull();

      await press('Lance 2');
      await press('Scouts 1');
      expect(shownIds).toHaveBeenLastCalledWith(new Set(['c']));
      expect(buttonsIn('navigation', 'Folder Trail')).toEqual([
        `${allLabel}4`,
        'Company3',
        'Lance2',
        'Scouts1',
      ]);
      expect(viewButton('Scouts 1').getAttribute('aria-pressed')).toBe('true');
      expect(focused()).toBe('Scouts1');

      await press('Company 3');
      expect(focused()).toBe('Company3');
      await press(`${allLabel} 4`);
      expect(shownIds).toHaveBeenLastCalledWith(null);
      expect(focused()).toBe(`${allLabel}4`);
      expect(viewButton('Reserve 1')).toBeTruthy();
    });

    it('keeps a folder whose parent is gone at the top', async () => {
      fakeFolderServer([fakeFolder('lost', 'Lost', filed('a'), 'nowhere')]);
      await renderBar();

      expect(viewButton('Lost 1')).toBeTruthy();
    });

    it('removes from where the ticked ones are filed inside the open folder', async () => {
      const server = nestedServer();
      await renderBar(['b', 'c']);
      await press('Company 3');

      await press('Remove From Folder');

      expect(notice()).toBe(
        `Removed 2 ${many} from "Company / Lance" and "Company / Lance / Scouts".`,
      );
      expect(shownIds).toHaveBeenLastCalledWith(new Set(['a']));
      expect(server.folders.map((folder) => folder.items.length)).toEqual([
        1, 0, 0, 0, 1,
      ]);
      // The button is gone, so focus is on the open folder.
      expect(focused()).toBe('Company1');
    });

    it('names the one folder removed from, and counts an item once', async () => {
      const server = nestedServer();
      server.folders[0].items.push({ itemType: kind, itemId: 'c' });
      await renderBar(['c']);
      await press('Company 3');
      await press('Lance 2');

      await press('Remove From Folder');
      expect(notice()).toBe(
        `Removed 1 ${FOLDER_ITEM_KINDS[kind].one} from "Company / Lance / Scouts".`,
      );
      // Still filed in Company itself, which the message did not name.
      expect(viewButton('Company 3')).toBeTruthy();
    });

    it('makes a new folder inside the open one', async () => {
      const server = nestedServer();
      await renderBar();
      await press('Company 3');
      await press('Lance 2');

      await press('New Folder');
      fireEvent.change(dialog().getByLabelText('Folder Name'), {
        target: { value: 'Recon' },
      });
      await confirmDialog('Create Folder');

      expect(server.folders.at(-1)?.parentId).toBe('lance');
      expect(buttonsIn('group', 'Folders In "Company / Lance"')).toEqual([
        'Recon0',
        'Scouts1',
        'New Folder',
      ]);
    });

    it('keeps names unique everywhere and says where the other one is', async () => {
      const server = nestedServer();
      await renderBar();

      await press('New Folder');
      fireEvent.change(dialog().getByLabelText('Folder Name'), {
        target: { value: 'scouts' },
      });
      await clickAndSettle(
        dialog().getByRole('button', { name: 'Create Folder' }),
      );

      expect(dialog().getByRole('alert').textContent).toBe(
        'A folder named "scouts" already exists at "Company / Lance / Scouts".',
      );
      expect(server.folders).toHaveLength(5);
    });

    it('moves a folder to another parent and to the top level', async () => {
      const server = nestedServer();
      await renderBar();
      await press('Company 3');
      await press('Lance 2');

      await press('Move Folder');
      const target = () => dialog().getByLabelText('Move To');
      // Neither itself nor the folders inside it are offered.
      expect(
        within(target())
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Top Level', 'Company', 'Company / Support', 'Reserve']);
      await clickAndSettle(dialog().getByRole('button', { name: 'Move' }));
      expect(dialog().getByRole('alert').textContent).toBe(
        '"Lance" is already in "Company".',
      );

      fireEvent.change(target(), { target: { value: 'reserve' } });
      await confirmDialog('Move');
      expect(notice()).toBe('Folder "Lance" moved into "Reserve".');
      expect(buttonsIn('navigation', 'Folder Trail')).toEqual([
        `${allLabel}4`,
        'Reserve2',
        'Lance2',
      ]);
      expect(focused()).toBe('Lance2');

      await press('Move Folder');
      fireEvent.change(target(), { target: { value: '' } });
      await confirmDialog('Move');
      expect(notice()).toBe('Folder "Lance" moved to the top level.');
      expect(server.folders[1].parentId).toBeNull();
    });

    it('keeps the move dialog open with the reason the server gives', async () => {
      nestedServer();
      await renderBar();
      await press('Company 3');
      await press('Move Folder');
      const answer = global.fetch;
      global.fetch = jest.fn(async (input, init) =>
        init?.method === 'PATCH'
          ? ({
              ok: false,
              status: 400,
              json: async () => ({ error: 'Parent folder not found' }),
            } as Response)
          : answer(input, init),
      ) as typeof fetch;

      fireEvent.change(dialog().getByLabelText('Move To'), {
        target: { value: 'reserve' },
      });
      await clickAndSettle(dialog().getByRole('button', { name: 'Move' }));

      expect(dialog().getByRole('alert').textContent).toBe(
        'Parent folder not found',
      );
    });

    it('renames a folder that is inside another', async () => {
      const server = nestedServer();
      await renderBar();
      await openScouts();

      await press('Rename Folder');
      fireEvent.change(dialog().getByLabelText('Folder Name'), {
        target: { value: 'Outriders' },
      });
      await confirmDialog('Save Name');

      expect(server.folders[2].name).toBe('Outriders');
      expect(viewButton('Outriders 1').getAttribute('aria-pressed')).toBe(
        'true',
      );
    });

    it('opens the parent after a delete and moves the folders inside up', async () => {
      const server = nestedServer();
      await renderBar();
      await press('Company 3');
      await press('Lance 2');

      fireEvent.click(screen.getByRole('button', { name: 'Delete Folder' }));
      expect(dialog().getByText(/stay\s+saved/).textContent).toBe(
        `Delete the folder "Company / Lance"? The ${many} in it stay saved. Folders inside it move up one level.`,
      );
      await confirmDialog('Delete Folder');

      expect(server.folders[1]).toMatchObject({
        id: 'scouts',
        parentId: 'company',
      });
      expect(buttonsIn('group', 'Folders In "Company"')).toEqual([
        'Scouts1',
        'Support0',
        'New Folder',
      ]);
      expect(focused()).toBe('Company2');
      expect(notice()).toBe(`Folder "Lance" deleted. Its ${many} stay saved.`);
    });

    it('offers every folder by its full path when adding', async () => {
      const server = nestedServer();
      await renderBar(['d']);

      await press('Add To Folder');
      const target = dialog().getByLabelText('Folder');
      expect(
        within(target)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual([
        'Company',
        'Company / Lance',
        'Company / Lance / Scouts',
        'Company / Support',
        'Reserve',
      ]);
      fireEvent.change(target, { target: { value: 'scouts' } });
      await confirmDialog('Add');

      expect(server.folders[2].items).toContainEqual({
        itemType: kind,
        itemId: 'd',
      });
      expect(viewButton('Company 4')).toBeTruthy();
      expect(focused()).toBeTruthy();
      expect(document.activeElement).not.toBe(document.body);
    });

    it('keeps focus in the bar after clearing the ticks', async () => {
      nestedServer();
      await renderBar(['d']);

      await press('Clear Selection');

      expect(focused()).toBe(`${allLabel}4`);
    });
  },
);
