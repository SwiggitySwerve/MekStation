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

export function homeNetworkChoices(
  addresses: IDoorState['addresses'],
): { value: string; label: string }[] {
  return addresses.map((entry) => ({
    value: entry.address,
    label: networkLabel(entry.name, entry.address),
  }));
}
