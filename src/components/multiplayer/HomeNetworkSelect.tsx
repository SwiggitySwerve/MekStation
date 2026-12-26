/** The choice of home network, asked only when this computer is on several. */
import { Select } from '@/components/ui';

import type { IDoorState } from './useHomeDoor';

/**
 * What a person calls a network, from the name the system gives it: `wlan0`,
 * `wlp3s0` and "Wi-Fi 2", or `eth0`, `eno1` and "Ethernet". macOS gives both
 * kinds a name like `en0`, so there it stays the name.
 */
function networkLabel(name: string, address: string): string {
  if (/^(wl|wi-?fi|wireless)/i.test(name)) return `Wi-Fi (${address})`;
  if (/^(eth|eno|enp|ens|enx)/i.test(name)) return `Cable (${address})`;
  return `Other Network (${name}, ${address})`;
}

/** The only address there is, or the picked one while its network is there. */
export function homeAddress(
  addresses: IDoorState['addresses'],
  picked: string,
): string {
  const [first, second] = addresses;
  if (first && !second) return first.address;
  return addresses.some(({ address }) => address === picked) ? picked : '';
}

export function HomeNetworkSelect({
  addresses,
  picked,
  onPick,
  inRow = false,
  unavailableId,
}: {
  readonly addresses: IDoorState['addresses'];
  readonly picked: string;
  readonly onPick: (address: string) => void;
  /** Low and without a visible label, to stand in a line of text. */
  readonly inRow?: boolean;
  readonly unavailableId?: string;
}): React.ReactElement | null {
  if (addresses.length === 0)
    return (
      <span id={unavailableId}>This computer has no home network address.</span>
    );
  if (addresses.length === 1) return null;
  const select = (
    <Select
      {...(inRow
        ? { 'aria-label': 'Network', variant: 'compact' }
        : { label: 'Network' })}
      value={homeAddress(addresses, picked)}
      onChange={(event) => onPick(event.target.value)}
      placeholder={inRow ? 'Choose Network' : 'Choose Your Home Network'}
      options={addresses.map((entry) => ({
        value: entry.address,
        label: networkLabel(entry.name, entry.address),
      }))}
    />
  );
  return inRow ? <div className="w-72 max-w-full">{select}</div> : select;
}
