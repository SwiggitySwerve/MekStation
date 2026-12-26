import { fireEvent, render, screen, within } from '@testing-library/react';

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
    ['Address and Code', 'Join a Friend at Home'],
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
  const home = within(screen.getByTestId('away-games')).getByLabelText('Code');
  expect(room).toHaveAccessibleDescription(
    /Room Code in the lobby on this computer/,
  );
  expect(home).toHaveAccessibleDescription(/address and code.*Home Network/);
  fireEvent.change(room, { target: { value: 'KR4P7M' } });
  fireEvent.click(screen.getByRole('link', { name: 'Address and Code' }));
  fireEvent.change(home, { target: { value: 'ABCD EFGH' } });
  fireEvent.click(screen.getByRole('link', { name: 'Room Code' }));
  expect(screen.getByLabelText('Room Code')).toHaveValue('KR4P7M');
  expect(screen.getByLabelText('Code')).toHaveValue('ABCD EFGH');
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
    screen.getByRole('button', { name: 'Join Match' }),
  ]);
});

it.each([false, true])(
  'highlights only the next step when asksPassword is %s',
  (locked) => {
    const { container } = renderHub(locked);
    const action = screen.getByRole('button', {
      name: locked ? 'Sign In' : 'Join Match',
    });
    expect([...container.querySelectorAll('button.bg-accent')]).toEqual([
      action,
    ]);
  },
);

it('prioritizes a valid home request and restores local joining when the address is cleared', () => {
  const { container } = renderHub();
  const primary = () => [...container.querySelectorAll('button.bg-accent')];
  const address = screen.getByLabelText('Address');
  const code = screen.getByLabelText('Code');
  fireEvent.change(address, { target: { value: '192.168.1.20' } });
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Ask to Join' }),
  ]);
  expect(screen.getByTestId('device-name')).toHaveTextContent(
    'Local Profile · Dana',
  );
  fireEvent.change(code, { target: { value: 'ABCD EFGH' } });
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Join Game' }),
  ]);
  fireEvent.change(address, { target: { value: '' } });
  expect(primary()).toEqual([
    screen.getByRole('button', { name: 'Join Match' }),
  ]);
  expect(code).toHaveValue('ABCD EFGH');
});
