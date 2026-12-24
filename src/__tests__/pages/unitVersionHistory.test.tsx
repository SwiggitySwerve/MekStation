/**
 * Version history on a saved design's page: the real page and client against
 * the real version routes and a temporary database.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import fs from 'fs';
import { createMocks } from 'node-mocks-http';
import os from 'os';
import path from 'path';

import unitHandler from '@/pages/api/units/custom/[id]';
import revertHandler from '@/pages/api/units/custom/[id]/revert/[version]';
import listHandler from '@/pages/api/units/custom/[id]/versions';
import versionHandler from '@/pages/api/units/custom/[id]/versions/[version]';
import CustomUnitDetailPage from '@/pages/units/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getUnitRepository } from '@/services/units/UnitRepository';
import { getVersionRepository } from '@/services/units/VersionRepository';

let mockQuery: Record<string, string> = {};
const mockReplace = jest.fn();
jest.mock('next/router', () => ({
  useRouter: () => ({
    query: mockQuery,
    pathname: '/units/[id]',
    replace: mockReplace,
    push: jest.fn(),
    reload: jest.fn(),
  }),
}));

type Reply = { status: number; body: unknown };

const originalFetch = global.fetch;
let directory: string;
let requests: string[];
/** Answers a request in place of the real route; null lets the route answer. */
let override: (request: string) => Promise<Reply> | Reply | null;

async function route(
  method: 'GET' | 'POST',
  url: string,
  body?: BodyInit | null,
): Promise<Reply> {
  const match =
    /^\/api\/units\/custom\/([^/]+)(?:\/(versions|revert)(?:\/(\d+))?)?$/.exec(
      url,
    );
  if (!match) return { status: 404, body: { error: 'Not found' } };
  const [, id, operation, version] = match;
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method,
    query: version ? { id, version } : { id },
  });
  req.body = body ? JSON.parse(String(body)) : {};
  const handler =
    operation === 'revert'
      ? revertHandler
      : operation === 'versions'
        ? version
          ? versionHandler
          : listHandler
        : unitHandler;
  await handler(req, res);
  return { status: res._getStatusCode(), body: JSON.parse(res._getData()) };
}

const testFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const method = init?.method === 'POST' ? 'POST' : 'GET';
  const request = `${method} ${String(input)}`;
  requests.push(request);
  const reply =
    (await override(request)) ??
    (await route(method, String(input), init?.body));
  return {
    ok: reply.status < 300,
    status: reply.status,
    json: async () => reply.body,
  } as Response;
}) as typeof fetch;

function design(walk: number) {
  return {
    chassis: 'History',
    model: 'A',
    unitType: 'BattleMech',
    tonnage: 50,
    movement: { walk },
  };
}

/** A saved design with `count` versions; version n walks n + 2. */
function seed(count: number): string {
  const created = getUnitRepository().create({
    chassis: 'History',
    variant: 'A',
    data: design(3),
  });
  if (!created.success) throw new Error(created.error.message);
  const { id } = created.data;
  for (let version = 2; version <= count; version += 1) {
    const saved = getUnitRepository().update(id, {
      data: design(version + 2),
      notes: `Change ${version}`,
    });
    if (!saved.success) throw new Error(saved.error.message);
  }
  return id;
}

async function open(id: string, version?: string) {
  mockQuery = version === undefined ? { id } : { id, version };
  const view = render(<CustomUnitDetailPage />);
  await screen.findByText('Version History');
  return view;
}

const card = () => screen.getByTestId('version-history');
const row = (version: number) =>
  within(card()).findByRole('listitem', { name: `Version ${version}` });
const walk = () => screen.getByText('Walk MP').nextSibling?.textContent;
const posts = () => requests.filter((request) => request.startsWith('POST '));

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-history-page-'));
  getSQLiteService({
    path: path.join(directory, 'units.sqlite'),
    maxVersionHistory: 12,
  }).initialize();
  requests = [];
  override = () => null;
  mockReplace.mockReset();
  global.fetch = testFetch;
});

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
  resetSQLiteService();
  fs.rmSync(directory, { recursive: true, force: true });
});

it('lists versions newest first with actions on the older ones only', async () => {
  const id = seed(2);
  getVersionRepository().revert(id, 1);
  await open(id);

  const newest = await row(3);
  expect(
    within(card())
      .getAllByRole('listitem')
      .map((item) => item.getAttribute('aria-label')),
  ).toEqual(['Version 3', 'Version 2', 'Version 1']);
  expect(within(newest).getByText('Current')).toBeInTheDocument();
  expect(newest).toHaveTextContent('Restored From Version 1');
  expect(within(newest).queryByRole('link')).toBeNull();
  expect(within(newest).queryByRole('button')).toBeNull();

  const older = await row(2);
  expect(older).toHaveTextContent('Change 2');
  expect(older).toHaveTextContent(
    new Date(
      getVersionRepository().getVersion(id, 2)!.savedAt,
    ).toLocaleString(),
  );
  expect(within(older).queryByText('Current')).toBeNull();
  expect(
    within(older).getByRole('link', { name: 'View Version 2' }),
  ).toHaveAttribute('href', `/units/${id}?version=2`);
  expect(
    within(older).getByRole('link', {
      name: 'Compare With Current, Version 2',
    }),
  ).toHaveAttribute(
    'href',
    `/compare?design=${id}&designVersion=3&base=custom%3A${id}&baseVersion=2`,
  );
  expect(card()).not.toHaveTextContent('no longer kept');
});

it('says so in one sentence when there is only one version', async () => {
  await open(seed(1));

  expect(
    await screen.findByText('This design has only one saved version.'),
  ).toBeInTheDocument();
  expect(within(card()).queryByRole('link')).toBeNull();
  expect(within(card()).queryByRole('button')).toBeNull();
});

it('shows ten versions until asked, and names a trimmed history', async () => {
  await open(seed(13));

  await row(13);
  expect(within(card()).getAllByRole('listitem')).toHaveLength(10);
  expect(card()).toHaveTextContent(
    'Versions older than version 2 are no longer kept.',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Show All' }));
  expect(within(card()).getAllByRole('listitem')).toHaveLength(12);
  expect(screen.queryByRole('button', { name: 'Show All' })).toBeNull();
});

it('offers a retry when the history cannot load', async () => {
  const id = seed(2);
  override = (request) =>
    request.endsWith('/versions')
      ? { status: 500, body: { error: 'boom' } }
      : null;
  await open(id);
  expect(
    await screen.findByText('Could not load the version history.'),
  ).toBeInTheDocument();

  override = () => null;
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry Version History' }),
  );
  expect(await row(1)).toBeInTheDocument();
});

it('asks before restoring, restores once, and shows the new version', async () => {
  const id = seed(3);
  await open(id);
  expect(walk()).toBe('5');

  const restore = async () =>
    userEvent.click(
      within(await row(1)).getByRole('button', { name: 'Restore Version 1' }),
    );
  await restore();
  const dialog = screen.getByRole('dialog', { name: 'Restore Version' });
  expect(dialog).toHaveTextContent(
    'A new version is made from version 1, and the current version 3 stays in the history.',
  );
  await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(posts()).toEqual([]);

  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  override = (request) =>
    request.startsWith('POST ')
      ? held.then(() => route('POST', request.slice('POST '.length)))
      : null;
  await restore();
  const confirm = within(screen.getByRole('dialog')).getByRole('button', {
    name: 'Restore Version 1',
  });
  // Two clicks before React can redraw the button.
  act(() => {
    confirm.click();
    confirm.click();
  });
  expect(confirm).toBeDisabled();
  await waitFor(() => expect(posts()).toHaveLength(1));
  await act(async () => release());

  expect(
    await screen.findByText('Version 1 was restored as version 4.'),
  ).toBeInTheDocument();
  expect(posts()).toHaveLength(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(walk()).toBe('3'));
  const newest = await row(4);
  expect(within(newest).getByText('Current')).toBeInTheDocument();
  expect(newest).toHaveTextContent('Restored From Version 1');
  expect(await row(3)).toBeInTheDocument();
});

it('restores nothing over a save made after the page was opened', async () => {
  const id = seed(2);
  await open(id);
  const elsewhere = getUnitRepository().update(id, { data: design(7) });
  expect(elsewhere.success).toBe(true);

  await userEvent.click(
    within(await row(1)).getByRole('button', { name: 'Restore Version 1' }),
  );
  const dialog = screen.getByRole('dialog');
  const confirm = () =>
    userEvent.click(
      within(dialog).getByRole('button', { name: 'Restore Version 1' }),
    );
  await confirm();

  expect(await within(dialog).findByRole('alert')).toHaveTextContent(
    'This design was saved as version 3 after you opened it, so nothing was restored. The page now shows version 3.',
  );
  expect(getUnitRepository().getById(id)?.currentVersion).toBe(3);
  await waitFor(() => expect(walk()).toBe('7'));
  expect(dialog).toHaveTextContent('the current version 3 stays');

  // Asked again with the newer save on screen, the restore goes through.
  await confirm();
  expect(
    await screen.findByText('Version 1 was restored as version 4.'),
  ).toBeInTheDocument();
});

it.each([
  ['a string', { error: 'The library is locked.' }],
  [
    'an object',
    { success: false, error: { message: 'The library is locked.' } },
  ],
])(
  "shows the server's reason when the restore fails with %s",
  async (_shape, body) => {
    const id = seed(2);
    await open(id);
    override = (request) =>
      request.startsWith('POST ') ? { status: 400, body } : null;

    await userEvent.click(
      within(await row(1)).getByRole('button', { name: 'Restore Version 1' }),
    );
    const dialog = screen.getByRole('dialog');
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Restore Version 1' }),
    );

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The library is locked.',
    );
    expect(
      within(dialog).getByRole('button', { name: 'Restore Version 1' }),
    ).toBeEnabled();
  },
);

it('shows an old version without current-version actions, and restores it', async () => {
  const id = seed(3);
  const current = await open(id);
  expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Download MTF' }),
  ).toBeInTheDocument();
  expect(screen.getByTestId('saved-design-eligibility')).toBeInTheDocument();
  current.unmount();

  await open(id, '1');
  expect(
    await screen.findByText(
      'You are viewing version 1. The current version is 3.',
    ),
  ).toBeInTheDocument();
  expect(walk()).toBe('3');
  expect(screen.getByText('v1')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
  expect(screen.queryByTestId('saved-design-eligibility')).toBeNull();
  expect(
    screen.getByRole('link', { name: 'Back To Current Version' }),
  ).toHaveAttribute('href', `/units/${id}`);

  await userEvent.click(
    screen.getByRole('button', { name: 'Restore This Version' }),
  );
  await userEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Restore Version 1',
    }),
  );
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/units/${id}`));
  expect(getUnitRepository().getById(id)?.currentVersion).toBe(4);
});

it.each(['99', 'abc', '0'])(
  'explains version "%s" and offers the way back',
  async (version) => {
    const id = seed(2);
    await open(id, version);

    expect(
      await screen.findByText(
        `Version "${version}" is not in this design's history.`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back To Current Version' }),
    ).toHaveAttribute('href', `/units/${id}`);
    expect(screen.queryByText('Walk MP')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Restore This Version' }),
    ).toBeNull();
  },
);

it('shows the era of each version by its year', async () => {
  const id = seed(1);
  const saved = getUnitRepository().update(id, {
    data: { ...design(4), year: 3075, era: 'CIVIL_WAR' },
  });
  if (!saved.success) throw new Error(saved.error.message);
  await open(id);
  const era = () => screen.getByText('Era').nextSibling?.textContent;
  expect(era()).toBe('Jihad');
});
