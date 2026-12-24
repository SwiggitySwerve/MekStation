/**
 * A player's choice of who a unit links with (MegaMek 48fcb2f64a1b): a slave
 * picks a master (C3Util.java:505-597), C3i and Nova CEWS units pick a network
 * of their own kind (C3Util.java:386-460), and leaving a master releases its
 * slaves (C3Util.java:293-355). A master runs one lance of three, a C3i network
 * holds six units and a Nova CEWS network three (Entity.java:7686-7760).
 * Company networks of several masters are not modelled here.
 */
import type { IUnitGameState } from '@/types/gameplay';

import type {
  C3UnitRole,
  IC3Network,
  IC3NetworkState,
  IC3NetworkUnit,
} from './types';

import { buildC3Member, c3RolesForUnit } from './automaticFormation';
import { getUnitNetwork } from './state';
import {
  C3I_MAX_UNITS,
  C3_MASTER_SLAVE_MAX_UNITS,
  C3_NOVA_MAX_UNITS,
} from './types';

export type C3Assignment =
  | { readonly state: IC3NetworkState }
  | { readonly refusal: string };

/** The network of each kind: its size limit and the stem of its id. */
const KINDS = {
  'master-slave': { max: C3_MASTER_SLAVE_MAX_UNITS, stem: 'c3-master-slave' },
  improved: { max: C3I_MAX_UNITS, stem: 'c3i' },
  nova: { max: C3_NOVA_MAX_UNITS, stem: 'nova-cews' },
} as const;

/** How the two units would link: the network kind and each one's role. */
function linkBetween(
  unit: IUnitGameState,
  peer: IUnitGameState,
):
  | {
      readonly type: IC3Network['type'];
      readonly role: C3UnitRole;
      readonly peerRole: C3UnitRole;
    }
  | undefined {
  const own = c3RolesForUnit(unit);
  const other = c3RolesForUnit(peer);
  if (own.includes('slave') && other.includes('master'))
    return { type: 'master-slave', role: 'slave', peerRole: 'master' };
  if (own.includes('c3i') && other.includes('c3i'))
    return { type: 'improved', role: 'c3i', peerRole: 'c3i' };
  if (own.includes('nova') && other.includes('nova'))
    return { type: 'nova', role: 'nova', peerRole: 'nova' };
  return undefined;
}

/**
 * The networks without this unit. A master takes its whole network with it,
 * and a network left with one unit is gone.
 */
function without(
  networks: readonly IC3Network[],
  unitId: string,
): readonly IC3Network[] {
  return networks.flatMap((network) => {
    const leaving = network.members.find((m) => m.entityId === unitId);
    if (!leaving) return [network];
    const members = network.members.filter((m) => m !== leaving);
    return leaving.role === 'master' || members.length < 2
      ? []
      : [{ ...network, members }];
  });
}

/** The first id of this side and kind that no network holds. */
function freeNetworkId(networks: readonly IC3Network[], stem: string): string {
  let n = 1;
  while (networks.some((network) => network.networkId === `${stem}-${n}`))
    n += 1;
  return `${stem}-${n}`;
}

/**
 * The networks after `unitId` joins `peerId`'s, or leaves its own when
 * `peerId` is null; or why that is refused. Pure.
 */
export function assignC3Network(
  units: Readonly<Record<string, IUnitGameState>>,
  state: IC3NetworkState | undefined,
  unitId: string,
  peerId: string | null,
): C3Assignment {
  const networks = state?.networks ?? [];
  const unit = units[unitId];
  if (!unit || c3RolesForUnit(unit).length === 0)
    return { refusal: 'This unit has no C3 equipment.' };
  const current = getUnitNetwork({ networks }, unitId);
  if (peerId === null)
    return current
      ? { state: { networks: without(networks, unitId) } }
      : { refusal: 'This unit is on no network.' };
  const peer = units[peerId];
  if (!peer || peerId === unitId || peer.side !== unit.side)
    return { refusal: 'A unit links only with another unit of its side.' };
  if (current?.members.some((m) => m.entityId === peerId))
    return { refusal: 'These units are already on one network.' };
  const link = linkBetween(unit, peer);
  if (!link)
    return {
      refusal:
        'A C3 slave links with a master; C3i and Nova CEWS link with their own kind.',
    };

  const rest = without(networks, unitId);
  const joined = getUnitNetwork({ networks: rest }, peerId);
  if (
    joined &&
    (joined.type !== link.type ||
      (link.role === 'slave' &&
        !joined.members.some(
          (m) => m.entityId === peerId && m.role === 'master',
        )))
  )
    return { refusal: 'That unit is on another network.' };
  const { max, stem } = KINDS[link.type];
  const members: readonly IC3NetworkUnit[] = [
    ...(joined?.members ?? [buildC3Member(peerId, peer, link.peerRole)]),
    buildC3Member(unitId, unit, link.role),
  ];
  if (members.length > max)
    return { refusal: `That network already holds ${max} units.` };
  const network: IC3Network = {
    networkId: joined?.networkId ?? freeNetworkId(rest, `${unit.side}-${stem}`),
    type: link.type,
    teamId: unit.side,
    members,
  };
  return {
    state: {
      networks: joined
        ? rest.map((each) => (each === joined ? network : each))
        : [...rest, network],
    },
  };
}
