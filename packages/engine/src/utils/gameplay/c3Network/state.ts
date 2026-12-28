import type { IUnitGameState } from '@/types/gameplay';

import type { IC3Network, IC3NetworkState, IC3NetworkUnit } from './types';

export function createEmptyC3State(): IC3NetworkState {
  return { networks: [] };
}

export function addC3Network(
  state: IC3NetworkState,
  network: IC3Network,
): IC3NetworkState {
  return {
    networks: [...state.networks, network],
  };
}

export function getUnitNetwork(
  state: IC3NetworkState,
  entityId: string,
): IC3Network | null {
  return (
    state.networks.find((n) =>
      n.members.some((m) => m.entityId === entityId),
    ) ?? null
  );
}

/**
 * The member this one links up to: the one it names, else, in a lance, the
 * only master. A master or a peer network's member links up to nobody.
 */
export function c3MasterOf(
  network: IC3Network,
  member: IC3NetworkUnit,
): IC3NetworkUnit | undefined {
  if (network.type !== 'master-slave') return undefined;
  return member.masterId !== undefined
    ? network.members.find((m) => m.entityId === member.masterId)
    : member.role === 'slave'
      ? network.members.find((m) => m.role === 'master')
      : undefined;
}

/** The unit heading the company, or undefined if the network is not one. */
export function c3CompanyHead(network: IC3Network): string | undefined {
  if (!network.members.some((m) => m.masterId !== undefined)) return undefined;
  return network.members.find(
    (m) => m.role === 'master' && m.masterId === undefined,
  )?.entityId;
}

/**
 * Update a unit's ECM disruption status.
 * Called after resolving ECM via {@link isECMDisrupted}.
 */
export function updateC3UnitECMStatus(
  state: IC3NetworkState,
  entityId: string,
  ecmDisrupted: boolean,
): IC3NetworkState {
  return {
    networks: state.networks.map((network) => ({
      ...network,
      members: network.members.map((m) =>
        m.entityId === entityId ? { ...m, ecmDisrupted } : m,
      ),
    })),
  };
}

/**
 * A unit on its way out stays linked until it has left: MegaMek asks only for
 * working gear, power, stealth and ECM (Entity.java:7961-8010).
 */
export function isC3UnitActive(
  unit: IUnitGameState | undefined,
): unit is IUnitGameState {
  return (
    unit !== undefined &&
    !unit.destroyed &&
    !unit.hasEjected &&
    !unit.hasRetreated &&
    unit.shutdown !== true
  );
}
