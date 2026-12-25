import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { useNativeDialogStub } from '@/components/multiplayer/__tests__/nativeDialog.test-support';
import { ToastProvider } from '@/components/shared/Toast';
import { UnitImportDialog } from '@/components/units/UnitImportDialog';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';

useNativeDialogStub();

afterEach(() => jest.restoreAllMocks());

const mtf = (name: string) => new File([name], `${name}.mtf`);
const json = (name: string, value: unknown) =>
  new File([JSON.stringify(value)], name);
const atlas = { chassis: 'Atlas', variant: 'AS7-D', model: 'AS7-D' };
const envelope = (unit: unknown) => ({ formatVersion: '1.0.0', unit });

/** The server's answer for a taken name. */
const taken = (suggestedVariant: string) => ({
  success: false,
  requiresRename: true,
  error: 'Unit already exists',
  suggestedName: { chassis: '', variant: '', suggestedVariant },
});

async function open(files: File[]) {
  const onImported = jest.fn();
  const onClose = jest.fn();
  const user = userEvent.setup();
  const view = render(
    <ToastProvider>
      <UnitImportDialog onClose={onClose} onImported={onImported} />
    </ToastProvider>,
  );
  await user.upload(screen.getByLabelText('Unit File'), files);
  return { user, onImported, onClose, view };
}

const line = (name: string) => screen.getByRole('listitem', { name });

it('lists every file, keeps a bad one from stopping the rest, and imports them in order', async () => {
  const post = jest
    .spyOn(customUnitApiService, 'importUnit')
    .mockResolvedValueOnce({ success: true, id: 'custom-a' })
    .mockResolvedValueOnce({
      success: true,
      id: 'custom-atlas',
      constructionWarnings: ['Cruise MP must be at least 1'],
    })
    .mockResolvedValueOnce({
      success: false,
      error: 'Validation failed',
      validationErrors: ['tonnage: Required'],
    });
  const { user, onImported } = await open([
    mtf('Archer'),
    new File(['{'], 'broken.json'),
    json('atlas.json', atlas),
    mtf('Wasp'),
  ]);

  const submit = await screen.findByRole('button', { name: 'Import 3 Units' });
  expect(line('broken.json')).toHaveTextContent('Cannot Read');
  expect(line('broken.json')).toHaveTextContent('Invalid JSON in broken.json');
  expect(post).not.toHaveBeenCalled();
  await user.dblClick(submit);

  await waitFor(() => expect(line('Wasp.mtf')).toHaveTextContent('Failed'));
  expect(post.mock.calls.map(([payload]) => payload)).toEqual([
    { sourceFormat: 'mtf', sourceText: 'Archer' },
    atlas,
    { sourceFormat: 'mtf', sourceText: 'Wasp' },
  ]);
  expect(line('Archer.mtf')).toHaveTextContent('Imported');
  expect(line('Atlas AS7-D')).toHaveTextContent(
    'Imported · 1 Construction Warning',
  );
  expect(line('Atlas AS7-D')).toHaveTextContent('Cruise MP must be at least 1');
  expect(line('Wasp.mtf')).toHaveTextContent('tonnage: Required');
  expect(onImported).toHaveBeenCalledTimes(1);
  expect(onImported).toHaveBeenCalledWith('custom-atlas');
  // The files are fixed once anything was sent.
  expect(screen.queryByLabelText('Unit File')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Import \d/ })).toBeNull();
});

it('retries only the failed line and imports a taken one under the edited name', async () => {
  jest.spyOn(customUnitApiService, 'suggestCloneName').mockResolvedValue({
    chassis: 'Atlas',
    variant: 'AS7-D',
    suggestedVariant: 'AS7-D-Custom-1',
  });
  const post = jest
    .spyOn(customUnitApiService, 'importUnit')
    .mockResolvedValueOnce(taken('Atlas AS7-D-Custom-1'))
    .mockRejectedValueOnce(new Error('Server unavailable'))
    .mockResolvedValueOnce({ success: true, id: 'custom-wasp' })
    .mockResolvedValueOnce({ success: true, id: 'custom-atlas' });
  const { user, onImported } = await open([
    json('atlas.json', envelope(atlas)),
    mtf('Wasp'),
  ]);
  await user.click(
    await screen.findByRole('button', { name: 'Import 2 Units' }),
  );
  await waitFor(() =>
    expect(line('Wasp.mtf')).toHaveTextContent('Server unavailable'),
  );
  expect(line('Atlas AS7-D')).toHaveTextContent('Name Taken');
  expect(onImported).not.toHaveBeenCalled();

  await user.click(
    within(line('Wasp.mtf')).getByRole('button', { name: 'Try Again' }),
  );
  await waitFor(() => expect(line('Wasp.mtf')).toHaveTextContent('Imported'));
  expect(post).toHaveBeenCalledTimes(3);

  const field = screen.getByLabelText('New Variant for Atlas AS7-D');
  expect(field).toHaveValue('AS7-D-Custom-1');
  await user.clear(field);
  await user.type(field, 'AS7-D-Mine{Enter}');
  await waitFor(() =>
    expect(line('Atlas AS7-D-Mine')).toHaveTextContent('Imported'),
  );
  expect(post.mock.calls[3][0]).toEqual(
    envelope({ ...atlas, variant: 'AS7-D-Mine', model: 'AS7-D-Mine' }),
  );
  expect(post).toHaveBeenCalledTimes(4);
  expect(onImported.mock.calls).toEqual([['custom-wasp'], ['custom-atlas']]);
  // Nothing imported can be sent again.
  expect(screen.queryByRole('button', { name: 'Try Again' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Import With New Name' }),
  ).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Done' }));
});

it('renames and imports all taken lines from an array file, moving past a suggestion used in the same run', async () => {
  const names = new Set(['AS7-D']);
  let next = 1;
  jest
    .spyOn(customUnitApiService, 'suggestCloneName')
    .mockImplementation(async () => {
      while (names.has(`AS7-D-Custom-${next}`)) next += 1;
      return {
        chassis: 'Atlas',
        variant: 'AS7-D',
        suggestedVariant: `AS7-D-Custom-${next}`,
      };
    });
  const post = jest
    .spyOn(customUnitApiService, 'importUnit')
    .mockImplementation(async (payload) => {
      const variant = String((payload as { variant?: unknown }).variant);
      if (names.has(variant)) return taken('');
      names.add(variant);
      return { success: true, id: `custom-${variant}` };
    });
  const { user, onImported } = await open([json('mine.json', [atlas, atlas])]);
  await user.click(
    await screen.findByRole('button', { name: 'Import 2 Units' }),
  );
  await user.click(
    await screen.findByRole('button', { name: 'Rename And Import All' }),
  );

  await waitFor(() =>
    expect(line('Atlas AS7-D-Custom-2')).toHaveTextContent('Imported'),
  );
  expect(line('Atlas AS7-D-Custom-1')).toHaveTextContent('Imported');
  expect(
    post.mock.calls.map(([sent]) => (sent as { variant?: unknown }).variant),
  ).toEqual([
    'AS7-D',
    'AS7-D',
    'AS7-D-Custom-1',
    'AS7-D-Custom-1',
    'AS7-D-Custom-2',
  ]);
  expect(onImported).toHaveBeenCalledTimes(1);
});

it('stops after the unit in flight when closed, and still reports what was imported', async () => {
  let finish!: (value: { success: boolean; id: string }) => void;
  const post = jest.spyOn(customUnitApiService, 'importUnit').mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { user, onImported, onClose, view } = await open([
    mtf('Archer'),
    mtf('Wasp'),
  ]);
  await user.click(
    await screen.findByRole('button', { name: 'Import 2 Units' }),
  );
  await user.click(screen.getByRole('button', { name: 'Stop And Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  view.unmount();
  await act(async () => {
    finish({ success: true, id: 'custom-archer' });
  });

  expect(post).toHaveBeenCalledTimes(1);
  expect(onImported).toHaveBeenCalledTimes(1);
  expect(onImported).toHaveBeenCalledWith('custom-archer');
});
