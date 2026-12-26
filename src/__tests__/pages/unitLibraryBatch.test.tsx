import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { useNativeDialogStub } from '@/components/multiplayer/__tests__/nativeDialog.test-support';
import { ToastProvider } from '@/components/shared/Toast';
import { UNIT_IMPORTED_EVENT } from '@/components/units/UnitImportDialog';
import LibraryPage from '@/pages/units';

useNativeDialogStub();

const push = jest.fn();
const mockRouter = {
  pathname: '/units',
  query: {} as Record<string, string>,
  isReady: true,
  push,
  /** The address the browser keeps for this page. */
  replace: (to: { query: Record<string, string> }) => {
    mockRouter.query = to.query;
  },
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

/** 40 Atlases and 2 Locusts: more than one page of 36. */
const designs = Array.from({ length: 42 }, (_, index) => ({
  id: `custom-${index}`,
  chassis: index < 40 ? 'Atlas' : 'Locust',
  variant: `V${index}`,
  tonnage: index < 40 ? 100 : 20,
  techBase: 'Inner Sphere',
  era: 'Jihad',
  rulesLevel: 'STANDARD',
  unitType: 'BattleMech',
  weightClass: index < 40 ? 'Assault' : 'Light',
}));

const envelopeOf = (id: string) => {
  const design = designs.find((entry) => entry.id === id)!;
  return {
    formatVersion: '1.0.0',
    application: 'mekstation',
    unit: { id, chassis: design.chassis, model: design.variant },
  };
};

let listed = designs;
let unreadable = new Set<string>();
let downloads: Blob[] = [];
let posted: unknown[] = [];
/** The ids of each export request, in the order they were sent. */
let exportRequests: string[][] = [];
/** How many designs one answer holds, and the request that breaks. */
let answerSize = Infinity;
let brokenRequest = -1;
/** One empty folder and one holding the first two designs. */
const folderItems: Readonly<Record<string, readonly string[]>> = {
  'folder-lance': ['custom-0', 'custom-1'],
  'folder-empty': [],
};

beforeEach(() => {
  mockRouter.query = {};
  listed = designs;
  unreadable = new Set();
  downloads = [];
  posted = [];
  exportRequests = [];
  answerSize = Infinity;
  brokenRequest = -1;
  URL.createObjectURL = jest.fn((blob: Blob) => {
    downloads.push(blob);
    return 'blob:export';
  });
  URL.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const reply = (status: number, body: unknown) =>
      ({
        ok: status < 400,
        status,
        statusText: 'status',
        json: async () => body,
      }) as Response;
    if (url === '/api/units/custom') return reply(200, { units: listed });
    if (url === '/api/vault/folders')
      return reply(200, {
        folders: [
          { id: 'folder-lance', name: 'Lance', parentId: null },
          { id: 'folder-empty', name: 'Spare', parentId: null },
        ],
      });
    const folder = url.match(/^\/api\/vault\/folders\/([^/]+)\/items$/);
    if (folder)
      return reply(200, {
        items: folderItems[folder[1]].map((itemId) => ({
          itemId,
          itemType: 'unit',
        })),
      });
    if (url === '/api/units/import') {
      posted.push(JSON.parse(String(init?.body)));
      return reply(201, { data: { unitId: `custom-new-${posted.length}` } });
    }
    if (url !== '/api/units/custom/export') return reply(404, {});
    const { ids } = JSON.parse(String(init?.body)) as { ids: string[] };
    exportRequests.push(ids);
    await new Promise((resolve) => setTimeout(resolve, 1));
    if (exportRequests.length - 1 === brokenRequest)
      throw new TypeError('Failed to fetch');
    return reply(200, {
      designs: ids
        .slice(0, answerSize)
        .map((id) => (unreadable.has(id) ? null : envelopeOf(id))),
    });
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  push.mockReset();
});

async function openLibrary() {
  const user = userEvent.setup();
  render(
    <ToastProvider>
      <LibraryPage />
    </ToastProvider>,
  );
  await screen.findByRole('checkbox', { name: 'Select Atlas V0' });
  return user;
}

const box = (name: string) =>
  screen.getByRole('checkbox', { name: `Select ${name}` });
const press = (name: string) => screen.getByRole('button', { name });

function readText(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob);
  });
}

it('keeps a selection across pages and filters and exports one file the import reads back', async () => {
  const user = await openLibrary();
  const action = (name: string) => screen.queryByRole('button', { name });
  expect(action('Export Selected')).toBeNull();
  expect(action('Clear Selection')).toBeNull();
  await user.click(box('Atlas V1'));
  await user.type(screen.getByLabelText('Search units'), 'Locust');
  await user.click(press('Select All'));
  expect(screen.getByText('3 Selected')).toBeInTheDocument();
  await user.clear(screen.getByLabelText('Search units'));
  expect(box('Atlas V1')).toBeChecked();
  expect(box('Atlas V2')).not.toBeChecked();

  await user.click(press('Select All'));
  expect(screen.getByText('42 Selected')).toBeInTheDocument();
  expect(action('Select All')).toBeNull();
  await user.click(press('Clear Selection'));
  expect(screen.queryByText(/\d+ Selected/)).toBeNull();
  expect(action('Export Selected')).toBeNull();

  await user.click(press('Select All'));
  await user.click(box('Atlas V0'));
  await user.dblClick(press('Export Selected'));
  await waitFor(() => expect(downloads).toHaveLength(1));

  const written = JSON.parse(await readText(downloads[0])) as unknown[];
  const expected = designs.slice(1).map((design) => envelopeOf(design.id));
  expect(written).toEqual(expected);
  expect(exportRequests).toEqual([designs.slice(1).map((design) => design.id)]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(downloads).toHaveLength(1);

  await user.click(press('Import Unit'));
  await user.upload(
    screen.getByLabelText('Unit File'),
    new File([downloads[0]], 'units-export.json'),
  );
  await user.click(
    await screen.findByRole('button', { name: 'Import 41 Units' }),
  );
  await waitFor(() => expect(posted).toHaveLength(41));
  expect(posted).toEqual(expected);
}, 30000);

it('keeps the search when you open a design and go back', async () => {
  const user = await openLibrary();
  await user.type(screen.getByLabelText('Search units'), 'Locust');
  cleanup();
  render(
    <ToastProvider>
      <LibraryPage />
    </ToastProvider>,
  );
  expect(
    await screen.findByRole('checkbox', { name: 'Select Locust V40' }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Search units')).toHaveValue('Locust');
  expect(
    screen.queryByRole('checkbox', { name: 'Select Atlas V0' }),
  ).toBeNull();
});

it('exports nothing when a design cannot be read, names it and can try again', async () => {
  const user = await openLibrary();
  await user.click(box('Atlas V0'));
  await user.click(box('Atlas V1'));
  unreadable.add('custom-1');
  await user.click(press('Export Selected'));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Nothing was exported');
  expect(within(alert).getAllByRole('listitem')).toHaveLength(1);
  expect(alert).toHaveTextContent('Atlas V1');
  expect(downloads).toHaveLength(0);

  unreadable.clear();
  await user.click(press('Try Again'));
  await waitFor(() => expect(downloads).toHaveLength(1));
  expect(JSON.parse(await readText(downloads[0]))).toEqual([
    envelopeOf('custom-0'),
    envelopeOf('custom-1'),
  ]);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('asks again for the designs a short answer left out, in the same order', async () => {
  answerSize = 15;
  const user = await openLibrary();
  await user.click(press('Select All'));
  await user.click(press('Export Selected'));
  await waitFor(() => expect(downloads).toHaveLength(1));
  expect(exportRequests.map((ids) => ids.length)).toEqual([42, 27, 12]);
  expect(JSON.parse(await readText(downloads[0]))).toEqual(
    designs.map((design) => envelopeOf(design.id)),
  );
});

it('downloads nothing when the connection drops in the middle, and names what was not read', async () => {
  answerSize = 15;
  brokenRequest = 1;
  unreadable.add('custom-3');
  const user = await openLibrary();
  await user.click(press('Select All'));
  await user.click(press('Export Selected'));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(
    'Nothing was exported. These designs could not be read:',
  );
  expect(
    within(alert)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(
    designs
      .filter((_, index) => index === 3 || index >= 15)
      .map(({ chassis, variant }) => `${chassis} ${variant}`),
  );
  expect(downloads).toHaveLength(0);
});

it('ends with a failure when the server answers no design at all', async () => {
  answerSize = 0;
  const user = await openLibrary();
  await user.click(box('Atlas V0'));
  await user.click(press('Export Selected'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Atlas V0');
  expect(exportRequests).toHaveLength(1);
});

it('drops a selected design that a refresh no longer lists', async () => {
  const user = await openLibrary();
  await user.click(box('Atlas V0'));
  await user.click(box('Atlas V1'));
  listed = designs.slice(1);
  act(() => {
    window.dispatchEvent(new Event(UNIT_IMPORTED_EVENT));
  });
  expect(await screen.findByText('1 Selected')).toBeInTheDocument();
  expect(box('Atlas V1')).toBeChecked();
});

it.each(['grid', 'list'])(
  'ticks a card in the %s view without opening the unit',
  async (view) => {
    const user = await openLibrary();
    await user.click(press(`Switch to ${view} view`));
    const checkbox = box('Atlas V0');
    expect(checkbox.closest('a')).toBeNull();
    await user.click(checkbox);
    await user.click(checkbox.closest('label')!);
    expect(checkbox).not.toBeChecked();
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.getByText('1 Selected')).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  },
);

it('lists only the designs of the chosen folder and selects within it', async () => {
  const user = await openLibrary();
  await user.click(await screen.findByRole('button', { name: /^Lance/ }));
  expect(screen.getAllByRole('checkbox')).toHaveLength(2);
  await user.click(press('Select All'));
  expect(screen.getByText('2 Selected')).toBeInTheDocument();

  // Inside a folder the bar shows that folder's level, so go back to the top.
  await user.click(screen.getByRole('button', { name: /^All Designs/ }));
  await user.click(screen.getByRole('button', { name: /^Spare/ }));
  expect(screen.getByText('No designs here')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /^All Designs/ }));
  expect(screen.getAllByRole('checkbox')).toHaveLength(36);
  expect(screen.getByText('2 Selected')).toBeInTheDocument();
});
