import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { useDeviceSignIn } from '@/pages-modules/multiplayer/useDeviceSignIn';
import MultiplayerHubPage from '@/pages/multiplayer/index';
import { useIdentityStore } from '@/stores/useIdentityStore';

jest.mock('@/pages-modules/multiplayer/useDeviceSignIn');

function renderHub(asksPassword = false) {
  useIdentityStore.setState({ asksPassword, suggestedName: 'Dana' });
  jest.mocked(useDeviceSignIn).mockReturnValue({ asksPassword, problem: null });
  return render(<MultiplayerHubPage />);
}

it('puts both ways to join before host setup and links directly to each section', () => {
  renderHub();
  const headings = screen.getAllByRole('heading', { level: 2 });
  const shortcuts = within(
    screen.getByRole('navigation', { name: 'Multiplayer' }),
  );
  for (const [index, [link, title]] of [
    ['Room Code', 'Join on This Computer'],
    ['Invitation Code', 'Join a Friend at Home'],
    ['Create Match', 'Create Match'],
  ].entries()) {
    const target = headings[index];
    expect(target).toHaveTextContent(title);
    expect(target).toHaveAttribute('tabindex', '-1');
    expect(shortcuts.getByRole('link', { name: link })).toHaveAttribute(
      'href',
      '#' + target.id,
    );
  }
});

it('identifies the source of each code and keeps both entries while moving between forms', () => {
  renderHub();
  const room = screen.getByLabelText('Room Code');
  const home = within(screen.getByTestId('away-games')).getByLabelText(
    'Invitation Code',
  );
  expect(room).toHaveAccessibleDescription(
    /Room Code in the lobby on this computer/,
  );
  expect(home).toHaveAccessibleDescription(/address and code.*Home Network/);
  fireEvent.change(room, { target: { value: 'KR4P7M' } });
  fireEvent.click(screen.getByRole('link', { name: 'Invitation Code' }));
  fireEvent.change(home, { target: { value: 'ABCD EFGH' } });
  fireEvent.click(screen.getByRole('link', { name: 'Room Code' }));
  expect(screen.getByLabelText('Room Code')).toHaveValue('KR4P7M');
  expect(screen.getByLabelText('Invitation Code')).toHaveValue('ABCD EFGH');
});

it('makes saving the only primary action while editing the device name', () => {
  const { container } = renderHub();
  const primary = () => [...container.querySelectorAll('button.bg-accent')];
  fireEvent.click(screen.getByRole('button', { name: 'Change Name' }));
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Save Name' }),
  ]);
  expect(
    screen.getByLabelText('Name on This Device'),
  ).toHaveAccessibleDescription(/default name.*names you typed/i);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Choose Units' }),
  ]);
});

it.each([false, true])(
  'highlights only the next step when asksPassword is %s',
  (locked) => {
    const { container } = renderHub(locked);
    const action = screen.getByRole('button', {
      name: locked ? 'Sign In' : 'Choose Units',
    });
    expect([...container.querySelectorAll('button.bg-accent')]).toEqual([
      action,
    ]);
  },
);

it('leads with creating a match until a room code is typed', () => {
  const { container } = renderHub();
  const primary = () => [...container.querySelectorAll('button.bg-accent')];
  const create = screen.getByRole('button', { name: 'Choose Units' });
  const join = screen.getByRole('button', { name: 'Join Match' });
  const code = screen.getByLabelText('Room Code');
  expect(primary()).toEqual([create]);
  expect(join).toBeDisabled();
  expect(join).toHaveAccessibleDescription('Enter a room code');
  fireEvent.change(code, { target: { value: 'K4P7MJ' } });
  expect(primary()).toEqual([join]);
  expect(join).toBeEnabled();
  expect(screen.queryByText('Enter a room code')).toBeNull();
  fireEvent.change(code, { target: { value: ' ' } });
  expect(primary()).toEqual([create]);
  expect(join).toBeDisabled();
});

it('prioritizes a valid home request and restores local joining when the address is cleared', () => {
  const { container } = renderHub();
  const primary = () => [...container.querySelectorAll('button.bg-accent')];
  const address = screen.getByLabelText('Address');
  const code = screen.getByLabelText('Invitation Code');
  fireEvent.change(address, { target: { value: '192.168.1.20' } });
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Ask to Join' }),
  ]);
  expect(screen.getByTestId('device-name')).toHaveTextContent(
    'Local Profile · Dana',
  );
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Join With Code' }),
  ]);
  fireEvent.change(address, { target: { value: '' } });
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Choose Units' }),
  ]);
  expect(code).toHaveValue('ABCD EFGH');
});

it('puts the check word first only while waiting and preserves the local room', async () => {
  const fetch = jest.spyOn(global, 'fetch').mockImplementation(
    async (_, init) =>
      ({
        ok: true,
        json: async () =>
          init?.method === 'POST'
            ? { requestId: 'request', word: 'Cedar' }
            : { games: [], lobbies: [], spectatable: [] },
      }) as Response,
  );
  try {
    useIdentityStore.setState({ hasIdentity: true, lacksPassword: false });
    renderHub();
    const room = screen.getByLabelText('Room Code');
    const home = screen.getByTestId('away-games');
    fireEvent.change(room, { target: { value: 'K4P7MJ' } });
    fireEvent.change(screen.getByLabelText('Address'), {
      target: { value: '192.168.1.20' },
    });
    expect(room).toAppearBefore(home);
    fireEvent.click(within(home).getByRole('button', { name: 'Ask to Join' }));
    const word = await screen.findByTestId('away-check-word');
    expect(word).toHaveTextContent('Cedar');
    await waitFor(() => expect(word).toAppearBefore(room));
    fireEvent.click(
      within(home).getByRole('button', { name: 'Cancel Request' }),
    );
    expect(screen.queryByTestId('away-check-word')).toBeNull();
    expect(room).toAppearBefore(home);
    expect(screen.getByLabelText('Room Code')).toHaveValue('K4P7MJ');
    expect(screen.getByLabelText('Address')).toHaveValue('192.168.1.20');
  } finally {
    fetch.mockRestore();
  }
});
