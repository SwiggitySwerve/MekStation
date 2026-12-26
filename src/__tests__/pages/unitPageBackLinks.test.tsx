/** The unit pages lead back to their list with the search it was left with. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import { ToastProvider } from '@/components/shared/Toast';
import DatabaseListPage from '@/pages/compendium/units';
import DatabaseUnitPage from '@/pages/compendium/units/[id]';
import SavedListPage from '@/pages/units';
import SavedUnitPage from '@/pages/units/[id]';

const mockRouter = {
  pathname: '/',
  query: {} as Record<string, string>,
  isReady: true,
  push: jest.fn(),
  replace: jest.fn((to: { query: Record<string, string> }) => {
    mockRouter.query = to.query;
  }),
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

beforeEach(() => {
  // No unit answers, so each unit page shows its "not found" link back.
  jest.spyOn(global, 'fetch').mockImplementation(
    async (input) =>
      ({
        ok: !String(input).includes('missing'),
        status: String(input).includes('missing') ? 404 : 200,
        json: async () => ({ success: true, data: [], units: [], folders: [] }),
      }) as Response,
  );
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

function open(Page: React.ComponentType, query: Record<string, string>) {
  cleanup();
  mockRouter.query = query;
  render(
    <ToastProvider>
      <Page />
    </ToastProvider>,
  );
}

async function searchFor(text: string) {
  fireEvent.change(await screen.findByLabelText('Search units'), {
    target: { value: text },
  });
}

const backLink = async (name: string) =>
  (await screen.findByRole('link', { name })).getAttribute('href');

describe('the page of a unit in the database', () => {
  const back = (query: Record<string, string> = {}) => {
    open(DatabaseUnitPage, { id: 'missing', ...query });
    return backLink('Back to Unit Database');
  };

  it('leads back to the search of its own family', async () => {
    expect(await back()).toBe('/compendium/units');

    open(DatabaseListPage, { family: 'aerospace' });
    await searchFor('Sparrow & co');
    expect(await back({ family: 'aerospace' })).toBe(
      '/compendium/units?family=aerospace&search=Sparrow+%26+co',
    );
    expect(await back()).toBe('/compendium/units');
  });

  it('leads back to the plain list after the search is emptied', async () => {
    open(DatabaseListPage, {});
    await searchFor('Atlas');
    expect(await back()).toBe('/compendium/units?search=Atlas');

    open(DatabaseListPage, { search: 'Atlas' });
    await searchFor('');
    expect(await back()).toBe('/compendium/units');
  });
});

it('leads from a saved unit back to the search in My Units', async () => {
  open(SavedListPage, {});
  await searchFor('Locust');
  open(SavedUnitPage, { id: 'missing' });
  expect(await backLink('Back to My Units')).toBe('/units?search=Locust');
});
