import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ShareDesignLink } from '@/components/units/ShareDesignLink';

const unit = {
  id: 'saved-1',
  chassis: 'Archer',
  variant: 'ARC-2D',
  unitType: 'BattleMech',
  currentVersion: 2,
  parsedData: {},
};
const addresses = [{ name: 'eno1', address: '192.168.1.20' }];
const shut = { addresses, status: { open: false } };
const url = 'http://192.168.1.20:3816/design/token';
const sharing = (version: number) => ({
  addresses,
  status: {
    open: true,
    designs: [{ unitId: 'saved-1', version, name: 'Archer ARC-2D', url }],
  },
});

let current: object;
let answers: object[];
const fetchMock = jest.fn(async (_path: string, init?: RequestInit) => {
  if (init?.method) current = answers.shift() ?? current;
  return { ok: true, json: async () => current };
});

beforeEach(() => {
  fetchMock.mockClear();
  global.fetch = fetchMock as never;
  current = shut;
  answers = [];
});

function openDialog() {
  render(<ShareDesignLink unit={unit} />);
  fireEvent.click(screen.getByRole('button', { name: 'Share With a Link' }));
}

it('asks nothing of the server until it is opened', () => {
  render(<ShareDesignLink unit={unit} />);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('names what the file leaves out before it shares it, then stops', async () => {
  answers = [{ ...shut, caveats: ['Notes are left out.'] }, sharing(2), shut];
  openDialog();
  const share = screen.getByRole('button', { name: 'Share Design' });
  await waitFor(() => expect(share).toBeEnabled());
  fireEvent.click(share);
  expect(await screen.findByText('Notes are left out.')).toBeInTheDocument();
  expect(screen.queryByText(url)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Share Anyway' }));
  expect(await screen.findByText(url)).toBeInTheDocument();
  expect(screen.queryByText('Notes are left out.')).not.toBeInTheDocument();
  expect(fetchMock).toHaveBeenLastCalledWith(
    '/api/multiplayer/home-door-designs',
    expect.objectContaining({
      body: JSON.stringify({
        unitId: 'saved-1',
        address: '192.168.1.20',
        accept: true,
      }),
    }),
  );

  fireEvent.click(screen.getByRole('button', { name: 'Stop Sharing' }));
  expect(
    await screen.findByRole('button', { name: 'Share Design' }),
  ).toBeInTheDocument();
});

it('offers the new version when the link gives an older one', async () => {
  current = sharing(1);
  openDialog();
  expect(await screen.findByText(/still gives version 1/)).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Share New Version' }),
  ).toBeEnabled();
});
