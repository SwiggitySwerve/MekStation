import { networkInterfaces } from 'node:os';

import { listHomeAddresses } from './homeAddresses';
import {
  getHomeDoor,
  noteTurnedOff,
  setHomeDoor,
  TURNED_OFF_MEANWHILE,
  watchTurnedOff,
  type IHomeDoor,
} from './homeDoorRegistry';

const NOT_LOADED = {
  ok: false,
  error: 'MekStation could not start its match server. Try again.',
} as const;

const refusesOpening: Pick<IHomeDoor, 'open' | 'share'> = {
  open: async () => TURNED_OFF_MEANWHILE,
  share: async () => TURNED_OFF_MEANWHILE,
};

/**
 * Stands in for the home door (homeDoor.ts), which comes with the match server.
 * It is closed. Opening it, or sharing a design, first runs `load`, which puts
 * the real door in its place; whoever still holds this one is passed on to it.
 * Turned off during that load, it opens nothing.
 */
export function attachLateHomeDoor(load: () => Promise<unknown>): void {
  const real = () => {
    const door = getHomeDoor();
    return door === late ? undefined : door;
  };
  const loaded = async () => {
    const turnedOff = watchTurnedOff();
    // The server has logged why; the host reads that it did not work.
    await load().catch(() => undefined);
    if (turnedOff()) return refusesOpening;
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
    async close() {
      noteTurnedOff();
      await real()?.close();
    },
  };
  setHomeDoor(late);
}
