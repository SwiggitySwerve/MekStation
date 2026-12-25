import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';

import { UnitFolderBar } from '@/components/units/folders/UnitFolderBar';

interface FakeFolder {
  id: string;
  name: string;
  parentId: string | null;
  items: Array<{ itemId: string; itemType: string }>;
}

function folder(
  id: string,
  name: string,
  unitIds: string[] = [],
  parentId: string | null = null,
): FakeFolder {
  const items = unitIds.map((itemId) => ({ itemId, itemType: 'unit' }));
  return { id, name, parentId, items };
}

/** An in-memory stand-in for the vault folder routes. */
function fakeServer(initial: FakeFolder[]) {
  const server = {
    folders: initial,
    requests: [] as string[],
    /** Ids the bulk add route reports as failed. */
    refused: new Set<string>(),
    down: false,
    running: 0,
    mostAtOnce: 0,
  };
  const reply = (body: unknown, status = 200) =>
    ({
      ok: status < 400,
      status,
      json: async () => body,
    }) as Response;

  global.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      server.requests.push(`${method} ${url}`);
      if (server.down) return reply({ error: 'Database is closed.' }, 500);

      const match = /^\/api\/vault\/folders(?:\/([^/]+))?(\/items)?$/.exec(url);
      if (!match) return reply({ error: 'Unknown route' }, 404);
      const [, id, items] = match;

      if (!id) {
        if (method === 'GET') return reply({ folders: server.folders });
        const created = folder(
          `folder-${server.folders.length + 10}`,
          body.name,
        );
        server.folders.push(created);
        return reply({ folder: created }, 201);
      }
      const target = server.folders.find((candidate) => candidate.id === id);
      if (!target) return reply({ error: 'Folder not found' }, 404);

      if (!items) {
        if (method === 'PATCH') target.name = body.name;
        if (method === 'DELETE')
          server.folders = server.folders.filter((other) => other !== target);
        return reply({ success: true });
      }
      if (method === 'GET') {
        server.running += 1;
        server.mostAtOnce = Math.max(server.mostAtOnce, server.running);
        await new Promise((resolve) => setTimeout(resolve, 0));
        server.running -= 1;
        return reply({ items: target.items });
      }
      if (method === 'POST') {
        const accepted = (body.items as FakeFolder['items']).filter(
          (item) => !server.refused.has(item.itemId),
        );
        target.items.push(...accepted);
        return reply({
          success: true,
          added: accepted.length,
          failed: body.items.length - accepted.length,
        });
      }
      target.items = target.items.filter((item) => item.itemId !== body.itemId);
      return reply({ success: true });
    },
  ) as typeof fetch;
  return server;
}

const DESIGNS = ['atlas', 'locust', 'hunchback'];

/** A page that lists what the bar asks for, passing a new callback each render. */
function Page({ onFilter }: { onFilter?: () => void }) {
  const [shown, setShown] = useState<ReadonlySet<string> | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  return (
    <>
      <UnitFolderBar
        unitIds={[...DESIGNS]}
        selectedIds={new Set(ticked)}
        onFilterChange={(ids) => {
          onFilter?.();
          setShown(ids);
        }}
      />
      <ul aria-label="Designs">
        {DESIGNS.filter((id) => shown === null || shown.has(id)).map((id) => (
          <li key={id}>
            <label>
              <input
                type="checkbox"
                checked={ticked.has(id)}
                onChange={() => {
                  const next = new Set(ticked);
                  if (!next.delete(id)) next.add(id);
                  setTicked(next);
                }}
              />
              {id}
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}

const listed = () =>
  within(screen.getByRole('list', { name: 'Designs' }))
    .queryAllByRole('listitem')
    .map((item) => item.textContent);
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const tick = (id: string) =>
  fireEvent.click(screen.getByRole('checkbox', { name: id }));
const dialog = () => within(screen.getByRole('dialog'));

function submitName(name: string, submit: string) {
  fireEvent.change(dialog().getByLabelText('Folder Name'), {
    target: { value: name },
  });
  fireEvent.click(dialog().getByRole('button', { name: submit }));
}

/** Renders the page and waits until the folders have loaded. */
async function open(page = <Page />) {
  render(page);
  await screen.findByRole('button', { name: 'New Folder' });
}

const posts = (server: ReturnType<typeof fakeServer>) =>
  server.requests.filter((request) => request.startsWith('POST'));

describe('UnitFolderBar', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('counts only designs that still exist, those in folders inside included', async () => {
    const lance = folder('folder-1', 'Lance', ['atlas', 'deleted-design']);
    lance.items.push({ itemId: 'locust', itemType: 'pilot' });
    fakeServer([lance, folder('folder-2', 'Scouts', ['locust'], 'folder-1')]);

    await open();

    expect(button('All Designs 3')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Not In A Folder 1')).toBeInTheDocument();
    expect(button('Lance 2')).toBeInTheDocument();
    press('Lance 2');
    expect(button('Scouts 1')).toBeInTheDocument();
  });

  it('lists the chosen folder, the unfiled designs, or all of them', async () => {
    fakeServer([folder('folder-1', 'Lance', ['atlas'])]);
    const onFilter = jest.fn();
    await open(<Page onFilter={onFilter} />);

    press('Lance 1');
    expect(listed()).toEqual(['atlas']);
    expect(button('Lance 1')).toHaveAttribute('aria-pressed', 'true');

    // Inside a folder the bar shows that folder's level only.
    press('All Designs 3');
    press('Not In A Folder 2');
    expect(listed()).toEqual(['locust', 'hunchback']);

    press('All Designs 3');
    expect(listed()).toEqual(DESIGNS);
    // Once on mount and once per change, although every render made a new callback.
    expect(onFilter).toHaveBeenCalledTimes(5);
  });

  it('asks for no more than four folders at a time', async () => {
    const server = fakeServer(
      Array.from({ length: 9 }, (_, index) =>
        folder(`folder-${index}`, `Lance ${index}`),
      ),
    );

    await open();

    expect(server.mostAtOnce).toBe(4);
  });

  it('creates a folder and refuses a blank or repeated name', async () => {
    const server = fakeServer([folder('folder-1', 'Lance')]);
    await open();

    press('New Folder');
    submitName('   ', 'Create Folder');
    expect(await dialog().findByRole('alert')).toHaveTextContent(
      'Enter a folder name.',
    );
    submitName('x'.repeat(101), 'Create Folder');
    expect(await dialog().findByText(/at most 100/)).toBeInTheDocument();
    submitName(' lANCE ', 'Create Folder');
    expect(
      await dialog().findByText('A folder named "lANCE" already exists.'),
    ).toBeInTheDocument();
    expect(posts(server)).toEqual([]);

    submitName('  Scouts  ', 'Create Folder');

    expect(
      await screen.findByRole('button', { name: 'Scouts 0' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(server.folders.map((entry) => entry.name)).toEqual([
      'Lance',
      'Scouts',
    ]);
  });

  it('renames the open folder but not to the name of another', async () => {
    const server = fakeServer([
      folder('folder-1', 'Lance'),
      folder('folder-2', 'Scouts'),
    ]);
    await open();
    press('Lance 0');

    press('Rename Folder');
    submitName('scouts', 'Save Name');
    expect(await dialog().findByRole('alert')).toHaveTextContent(
      'already exists',
    );
    submitName('LANCE', 'Save Name');

    expect(
      await screen.findByRole('button', { name: 'LANCE 0' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(server.folders[0].name).toBe('LANCE');
  });

  it('adds the ticked designs and says how many could not be added', async () => {
    const server = fakeServer([folder('folder-1', 'Lance', ['atlas'])]);
    server.refused.add('hunchback');
    await open();
    DESIGNS.forEach(tick);

    press('Add To Folder');
    fireEvent.click(dialog().getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Added 1 design to "Lance". 1 design already there. 1 design could not be added.',
    );
    expect(button('Lance 2')).toBeInTheDocument();
  });

  it('drops a removed design from the open folder at once', async () => {
    const server = fakeServer([
      folder('folder-1', 'Lance', ['atlas', 'locust']),
    ]);
    await open();
    tick('atlas');
    expect(
      screen.queryByRole('button', { name: 'Remove From Folder' }),
    ).not.toBeInTheDocument();
    press('Lance 2');

    press('Remove From Folder');

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Removed 1 design from "Lance".',
    );
    await waitFor(() => expect(listed()).toEqual(['locust']));
    expect(server.folders[0].items.map((item) => item.itemId)).toEqual([
      'locust',
    ]);
  });

  it('deletes a folder only after asking, and keeps its designs', async () => {
    const server = fakeServer([folder('folder-1', 'Lance', ['atlas'])]);
    await open();
    press('Lance 1');

    press('Delete Folder');
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'The designs in it stay saved.',
    );
    expect(server.folders).toHaveLength(1);
    fireEvent.click(dialog().getByRole('button', { name: 'Delete Folder' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Its designs stay saved.',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(server.folders).toEqual([]);
    await waitFor(() => expect(listed()).toEqual(DESIGNS));
    expect(
      server.requests.filter((request) => request.includes('/api/units')),
    ).toEqual([]);
  });

  it('keeps the designs listed when folders fail to load, and retries', async () => {
    const server = fakeServer([folder('folder-1', 'Lance', ['atlas'])]);
    server.down = true;
    render(<Page />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Folders could not be loaded, so all designs are shown. Database is closed.',
    );
    expect(listed()).toEqual(DESIGNS);
    expect(
      screen.queryByRole('button', { name: 'New Folder' }),
    ).not.toBeInTheDocument();

    server.down = false;
    await act(async () => press('Try Again'));

    expect(
      await screen.findByRole('button', { name: 'Lance 1' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('returns to all designs when the folders cannot be reloaded', async () => {
    const server = fakeServer([
      folder('folder-1', 'Lance', ['atlas', 'locust']),
    ]);
    await open();
    press('Lance 2');
    tick('atlas');
    server.down = true;

    press('Remove From Folder');

    expect(
      await screen.findByText(/Folders could not be loaded/),
    ).toBeInTheDocument();
    expect(screen.getByText(/could not be removed/)).toBeInTheDocument();
    await waitFor(() => expect(listed()).toEqual(DESIGNS));
  });
});
