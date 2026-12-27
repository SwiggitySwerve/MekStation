/**
 * An in-memory stand-in for the vault folder routes, holding folders with
 * items of any kind.
 */
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

export interface IFakeFolder {
  id: string;
  name: string;
  parentId: string | null;
  items: Array<{ itemId: string; itemType: string }>;
}

export function fakeFolder(
  id: string,
  name: string,
  items: ReadonlyArray<readonly [string, string]> = [],
  parentId: string | null = null,
): IFakeFolder {
  return {
    id,
    name,
    parentId,
    items: items.map(([itemType, itemId]) => ({ itemType, itemId })),
  };
}

export function fakeFolderServer(initial: IFakeFolder[]) {
  const server = {
    folders: initial,
    requests: [] as string[],
    /** Ids the bulk add route reports as failed. */
    refused: new Set<string>(),
    /** Every request fails while this is set. */
    down: false,
    running: 0,
    /** The most item lists that were being read at one time. */
    mostAtOnce: 0,
  };
  const reply = (body: unknown, status = 200) =>
    ({ ok: status < 400, status, json: async () => body }) as Response;

  global.fetch = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      server.requests.push(`${method} ${String(input)}`);
      if (server.down) return reply({ error: 'Database is closed.' }, 500);
      const match = /^\/api\/vault\/folders(?:\/([^/]+))?(\/items)?$/.exec(
        String(input),
      );
      if (!match) return reply({ error: 'Unknown route' }, 404);
      const [, id, items] = match;
      if (!id) {
        if (method === 'GET') return reply({ folders: server.folders });
        server.folders.push(
          fakeFolder('folder-new', body.name, [], body.parentId ?? null),
        );
        return reply({ success: true }, 201);
      }
      const target = server.folders.find((candidate) => candidate.id === id);
      if (!target) return reply({ error: 'Folder not found' }, 404);
      if (!items) {
        if (method === 'PATCH') Object.assign(target, body);
        if (method === 'DELETE') {
          // As the repository does: folders inside move up one level.
          for (const other of server.folders)
            if (other.parentId === target.id) other.parentId = target.parentId;
          server.folders = server.folders.filter((other) => other !== target);
        }
        return reply({ success: true });
      }
      if (method === 'GET') {
        server.running += 1;
        server.mostAtOnce = Math.max(server.mostAtOnce, server.running);
        await Promise.resolve();
        server.running -= 1;
        return reply({ items: target.items });
      }
      if (method === 'POST') {
        const accepted = (body.items as IFakeFolder['items']).filter(
          (item) => !server.refused.has(item.itemId),
        );
        target.items.push(...accepted);
        return reply({
          success: true,
          added: accepted.length,
          failed: body.items.length - accepted.length,
        });
      }
      target.items = target.items.filter(
        (item) =>
          item.itemId !== body.itemId || item.itemType !== body.itemType,
      );
      return reply({ success: true });
    },
  ) as typeof fetch;
  return server;
}

/** The folder bar's view button with this label and count. */
export function viewButton(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

export async function clickAndSettle(element: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(element);
  });
}

/** Presses the confirming button of the open dialog and waits for it to close. */
export async function confirmDialog(label: string): Promise<void> {
  await clickAndSettle(
    within(screen.getByRole('dialog')).getByRole('button', { name: label }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}
