/** Which addresses the home door may bind. */
import type { NetworkInterfaceInfo } from 'node:os';

export interface IHomeAddress {
  /** The interface, so the host can tell a home network from a VPN. */
  readonly name: string;
  readonly address: string;
  readonly netmask: string;
}

const OCTET = '(0|[1-9]\\d?|1\\d\\d|2[0-4]\\d|25[0-5])';
const IPV4 = new RegExp(`^${OCTET}\\.${OCTET}\\.${OCTET}\\.${OCTET}$`);

/** An IPv4 address as a number, or null. */
export function ipv4(address: string): number | null {
  const match = IPV4.exec(address);
  if (!match) return null;
  return match.slice(1).reduce((sum, part) => sum * 256 + Number(part), 0);
}

/** Private IPv4: 10/8, 172.16/12 or 192.168/16. */
export function isHomeAddress(address: string): boolean {
  const value = ipv4(address);
  if (value === null) return false;
  const [a, b] = [value >>> 24, (value >>> 16) & 0xff];
  return (
    a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  );
}

/**
 * Networks a container or virtual machine program makes inside this computer,
 * by the names those programs give them. No other device in the house is on
 * one. A plain bridge such as `br0` can be the home network itself and stays.
 */
const INSIDE_THIS_COMPUTER =
  /^(?:cni|cbr|flannel|cali|cilium|kube|docker|br-[\da-f]{12}|veth|virbr|vnet|podman|lxc|lxdbr|vmnet|vboxnet|bridge1\d\d)|VirtualBox|VMware|^vEthernet \((?:WSL|Default Switch)/;

/** The private IPv4 addresses on which another device could reach this one. */
export function listHomeAddresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): IHomeAddress[] {
  return Object.entries(interfaces).flatMap(([name, entries]) =>
    (INSIDE_THIS_COMPUTER.test(name) ? [] : (entries ?? []))
      .filter(
        (entry) =>
          entry.family === 'IPv4' &&
          !entry.internal &&
          // A tunnel's /32 has no neighbours who could join.
          entry.netmask !== '255.255.255.255' &&
          isHomeAddress(entry.address),
      )
      .map(({ address, netmask }) => ({ name, address, netmask })),
  );
}
