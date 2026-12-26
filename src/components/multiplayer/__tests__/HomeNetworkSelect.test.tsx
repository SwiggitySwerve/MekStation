import { render, screen } from '@testing-library/react';

import { homeAddress, HomeNetworkSelect } from '../HomeNetworkSelect';

const wifi = { name: 'wlan0', address: '192.168.1.20' };
const cable = { name: 'eth0', address: '192.168.2.20' };
const other = { name: 'eth1', address: '192.168.3.20' };

it.each([
  ['the pick while its network is there', [wifi, cable], wifi.address],
  ['nothing without a network', [], ''],
  ['nothing once the picked network has gone', [cable, other], ''],
  ['the only network left instead of the old pick', [cable], cable.address],
])('takes %s', (_, addresses, expected) => {
  expect(homeAddress(addresses, wifi.address)).toBe(expected);
});

it('asks again when the picked network has gone', () => {
  const props = { picked: wifi.address, onPick: jest.fn() };
  const { rerender } = render(
    <HomeNetworkSelect addresses={[wifi, cable]} {...props} />,
  );
  const network = screen.getByRole('combobox', { name: 'Network' });
  expect(network).toHaveValue(wifi.address);
  rerender(<HomeNetworkSelect addresses={[cable, other]} {...props} />);
  expect(network).toHaveValue('');
  expect(network).toHaveDisplayValue('Choose Your Home Network');
});
