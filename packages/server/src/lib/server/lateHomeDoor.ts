import { networkInterfaces } from 'node:os';

import { listHomeAddresses } from './homeAddresses';
import { getHomeDoor, setHomeDoor, type IHomeDoor } from './homeDoorRegistry';

const NOT_LOADED = {
  ok: false,
  error: 'MekStation could not start its match server. Try again.',
} as const;

/**
 * Stands in for the home door (homeDoor.ts), which comes with the match server.
 * It is closed. Opening it, or sharing a design, first runs `load`, which puts
 * the real door in its place; whoever still holds this one is passed on to it.
 */
export function attachLateHomeDoor(load: () => Promise<unknown>): void {
  const real = () => {
    const door = getHomeDoor();
    return door === late ? undefined : door;
  };
  const loaded = async () => {
    // The server has logged why; the host reads that it did not work.
    await load().catch(() => undefined);
    return real();
  };
  const late: IHomeDoor = {
    addresses: () =>
      real()?.addresses() ??
      listHomeAddresses(networkInterfaces()).map(({ name, address }) => ({
        name,
        address,
      })),
    status: () => real()?.status() ?? { open: false },
    decide: async (matchId, action) =>
      real()?.decide(matchId, action) ?? NOT_LOADED,
    open: async (input) => (await loaded())?.open(input) ?? NOT_LOADED,
    share: async (design, address) =>
      (await loaded())?.share(design, address) ?? NOT_LOADED,
    unshare: async (unitId) => real()?.unshare(unitId),
    close: async () => real()?.close(),
  };
  setHomeDoor(late);
}
