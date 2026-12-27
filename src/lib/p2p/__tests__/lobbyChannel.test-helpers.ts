import type * as Y from 'yjs';

import type { ILoadout } from '@/types/gameplay/GameLobbyInterfaces';

import { createLobbyChannel } from '../lobbyChannel';

export function makeLoadout(unitId: string): ILoadout {
  return {
    units: [{ unitId, designation: `Unit ${unitId}`, tonnage: 50, bv: 1000 }],
    pilots: [
      {
        pilotId: `pilot-${unitId}`,
        unitId,
        callsign: `Pilot ${unitId}`,
        gunnery: 4,
        piloting: 5,
      },
    ],
  };
}

/** A host and a guest who have joined, loaded and readied, not yet launched. */
export function seedReadyLobby(lobbyMap: Y.Map<unknown>) {
  const host = createLobbyChannel({ localPeerId: 'host-peer', lobbyMap });
  const guest = createLobbyChannel({ localPeerId: 'guest-peer', lobbyMap });
  host.initializeHost();
  guest.joinGuest();
  host.updateLoadout('host', makeLoadout('host-1'));
  guest.updateLoadout('guest', makeLoadout('guest-1'));
  host.setReady('host-peer', true);
  guest.setReady('guest-peer', true);
  return { host, guest };
}
