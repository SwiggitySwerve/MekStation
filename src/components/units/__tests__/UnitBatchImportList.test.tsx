import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { useNativeDialogStub } from '@/components/multiplayer/__tests__/nativeDialog.test-support';
import { ToastProvider } from '@/components/shared/Toast';
import { UnitImportDialog } from '@/components/units/UnitImportDialog';
import { getFileService } from '@/services/persistence/FileService';
import {
  customUnitApiService,
  type ISaveResult,
} from '@/services/units/CustomUnitApiService';

useNativeDialogStub();

/** Every row draws exactly one badge, so its draws count the rows drawn. */
let rowsDrawn = 0;
jest.mock('@/components/ui', () => {
  const ui =
    jest.requireActual<typeof import('@/components/ui')>('@/components/ui');
  return {
    ...ui,
    Badge: (props: React.ComponentProps<typeof ui.Badge>) => {
      rowsDrawn += 1;
      return <ui.Badge {...props} />;
    },
  };
});

/** One entry per request sent; the test answers them in turn. */
let requests: {
  readonly payload: Record<string, unknown>;
  answer(result: ISaveResult): Promise<void>;
}[] = [];

beforeEach(() => {
  requests = [];
  jest
    .spyOn(getFileService(), 'importUnit')
    .mockImplementation(async (file) => ({
      success: true,
      filename: file.name,
      unit: { sourceFormat: 'mtf', sourceText: file.name },
    }));
  jest.spyOn(customUnitApiService, 'importUnit').mockImplementation(
    (payload) =>
      new Promise((resolve) => {
        requests.push({
          payload: payload as Record<string, unknown>,
          answer: (result) => act(async () => resolve(result)),
        });
      }),
  );
});

afterEach(() => jest.restoreAllMocks());

const view = (onImported: (id: string) => void) => (
  <ToastProvider>
    <UnitImportDialog onClose={jest.fn()} onImported={onImported} />
  </ToastProvider>
);
const row = (name: string) => screen.getByRole('listitem', { name });
const summary = () => screen.getAllByRole('status')[0];
const taken = (suggestedVariant: string): ISaveResult => ({
  success: false,
  requiresRename: true,
  error: 'Unit already exists',
  suggestedName: { chassis: '', variant: '', suggestedVariant },
});

async function openWith(count: number, onImported = jest.fn()) {
  const user = userEvent.setup();
  const shown = render(view(onImported));
  await user.upload(
    screen.getByLabelText('Unit File'),
    Array.from({ length: count }, (_, i) => new File(['x'], `${i}.mtf`)),
  );
  await user.click(
    await screen.findByRole('button', { name: `Import ${count} Units` }),
  );
  return { user, ...shown };
}

it('draws only the two rows that change when one unit is done', async () => {
  await openWith(12);
  for (let done = 0; done < 11; done += 1) {
    rowsDrawn = 0;
    await requests[done].answer({ success: true, id: `custom-${done}` });
    // This row's outcome and the next row's start.
    expect(rowsDrawn).toBe(2);
    expect(row(`${done}.mtf`)).toHaveTextContent('Imported');
    expect(row(`${done + 1}.mtf`)).toHaveTextContent('Importing…');
    expect(summary()).toHaveTextContent(
      `Importing. 12 units, ${done + 1} imported.`,
    );
  }
  await requests[11].answer({ success: true, id: 'custom-11' });
  expect(summary()).toHaveTextContent(/^12 units, 12 imported\.$/);
});

it('shows a taken name and a failure at once, and acts on them with the current state', async () => {
  const stale = jest.fn();
  const current = jest.fn();
  const { user, rerender } = await openWith(3, stale);
  rerender(view(current));
  await requests[0].answer(taken('0-Custom-1'));
  const field = within(row('0.mtf')).getByLabelText('New Variant for 0.mtf');
  expect(field).toBeDisabled();
  await requests[1].answer({ success: false, error: 'Server busy' });
  expect(row('1.mtf')).toHaveTextContent('Server busy');
  await requests[2].answer({ success: true, id: 'custom-2' });
  expect(summary()).toHaveTextContent(
    '3 units, 1 imported, 1 name taken, 1 failed.',
  );

  expect(field).toBeEnabled();
  await user.clear(field);
  expect(row('0.mtf')).toHaveTextContent('Enter a new variant name.');
  await user.type(field, 'Mine');
  await user.click(
    within(row('0.mtf')).getByRole('button', { name: 'Import With New Name' }),
  );
  expect(requests[3].payload).toMatchObject({
    sourceText: '0.mtf',
    variant: 'Mine',
  });
  await requests[3].answer({ success: true, id: 'custom-0' });

  await user.click(
    within(row('1.mtf')).getByRole('button', { name: 'Try Again' }),
  );
  expect(requests[4].payload).toMatchObject({ sourceText: '1.mtf' });
  await requests[4].answer({ success: true, id: 'custom-1' });
  expect(summary()).toHaveTextContent(/^3 units, 3 imported\.$/);
  expect(current).toHaveBeenLastCalledWith('custom-1');
  // Only the first run began before the page passed a new callback.
  expect(stale.mock.calls).toEqual([['custom-2']]);
});

it('stops after the unit in flight when the dialog is closed', async () => {
  const onImported = jest.fn();
  await openWith(3, onImported);
  fireEvent.click(screen.getByRole('button', { name: 'Stop And Close' }));
  await requests[0].answer({ success: true, id: 'custom-0' });
  expect(requests).toHaveLength(1);
  expect(onImported.mock.calls).toEqual([['custom-0']]);
});
