/**
 * The address a player types to reach a friend's home door. This computer's
 * server dials it, so only a private IPv4 literal and an unprivileged port are
 * taken: anything wider would let a web page point the server elsewhere.
 */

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

/** The same number as HOME_DOOR_PORT in multiplayerHttpServer.js. */
export const DEFAULT_DOOR_PORT = 3816;

export interface IDoorAddress {
  readonly host: string;
  readonly port: number;
}

/** Whether this address may be dialled: home network, port 1024 to 65535. */
export function isDoorAddress({ host, port }: IDoorAddress): boolean {
  return (
    isHomeAddress(host) &&
    Number.isInteger(port) &&
    port >= 1024 &&
    port <= 65535
  );
}

/**
 * Read `192.168.1.20`, with an optional `http://`, port and final slash; null
 * for everything else. A missing port is the door's usual one.
 */
export function parseDoorAddress(typed: string): IDoorAddress | null {
  const match = /^(?:http:\/\/)?([\d.]+)(?::([1-9]\d*))?\/?$/i.exec(
    typed.trim(),
  );
  if (!match) return null;
  const address = {
    host: match[1] ?? '',
    port: match[2] ? Number(match[2]) : DEFAULT_DOOR_PORT,
  };
  return isDoorAddress(address) ? address : null;
}
