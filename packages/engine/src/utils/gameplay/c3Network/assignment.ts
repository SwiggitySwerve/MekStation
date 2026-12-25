/**
 * A player's choice of who a unit links with (MegaMek 48fcb2f64a1b): a slave
 * picks a master, a master picks another to head its company, and C3i and Nova
 * CEWS units pick a network of their own kind (C3Util.java:386-460 and
 * 505-597). Leaving a unit releases those linked to it (C3Util.java:293-355).
 * A lance is a master and three units, all slaves or all masters acting as
 * slaves; a company holds twelve; a C3i network six and a Nova CEWS network
 * three (Entity.java:7686-7760).
 */
import type { IUnitGameState } from '@/types/gameplay';

import type {
  C3UnitRole,
  IC3Network,
  IC3NetworkState,
  IC3NetworkUnit,
} from './types';

import { buildC3Member, c3RolesForUnit } from './automaticFormation';
import { c3MasterComputers } from './equipment';
import { c3CompanyHead, c3MasterOf, getUnitNetwork } from './state';
import {
  C3I_MAX_UNITS,
  C3_COMPANY_MAX_UNITS,
  C3_LINKS_PER_COMPUTER,
  C3_NOVA_MAX_UNITS,
} from './types';

export type C3Assignment =
  | { readonly state: IC3NetworkState }
  | { readonly refusal: string };

/** The network of each kind: its size limit and the stem of its id. */
const KINDS = {
  'master-slave': { max: C3_COMPANY_MAX_UNITS, stem: 'c3-master-slave' },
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
  if (own.includes('master') && other.includes('master'))
    return { type: 'master-slave', role: 'master', peerRole: 'master' };
  return undefined;
}

/** The members, each naming the unit it links up to, so branches can move. */
function named(network: IC3Network): readonly IC3NetworkUnit[] {
  return network.members.map((member) => {
    const master = c3MasterOf(network, member);
    return master ? { ...member, masterId: master.entityId } : member;
  });
}

/** The unit and everything linked below it. */
function branch(
  members: readonly IC3NetworkUnit[],
  unitId: string,
): readonly IC3NetworkUnit[] {
  return [
    ...members.filter((m) => m.entityId === unitId),
    ...members
      .filter((m) => m.masterId === unitId)
      .flatMap((m) => branch(members, m.entityId)),
  ];
}

/**
 * These members as a network, naming masters only in a company, or nothing if
 * fewer than two remain.
 */
function regrouped(
  network: IC3Network,
  members: readonly IC3NetworkUnit[],
): IC3Network | undefined {
  if (members.length < 2) return undefined;
  const company = members.filter((m) => m.role === 'master').length > 1;
  return {
    ...network,
    members: members.map(({ masterId, ...member }) =>
      company && members.some((m) => m.entityId === masterId)
        ? { ...member, masterId }
        : member,
    ),
  };
}

/** The first id of this side and kind that no network holds. */
function freeNetworkId(networks: readonly IC3Network[], stem: string): string {
  let n = 1;
  while (networks.some((network) => network.networkId === `${stem}-${n}`))
    n += 1;
  return `${stem}-${n}`;
}

/**
 * The networks without this unit. Those linked to it are released, each with
 * its own lance, and a network left with one unit is gone.
 */
function without(
  networks: readonly IC3Network[],
  unitId: string,
): readonly IC3Network[] {
  const network = getUnitNetwork({ networks }, unitId);
  if (!network) return networks;
  const members = named(network);
  const gone = branch(members, unitId);
  const rest = regrouped(
    network,
    members.filter((m) => !gone.includes(m)),
  );
  const result = networks.flatMap((each) =>
    each !== network ? [each] : rest ? [rest] : [],
  );
  for (const freed of members.filter((m) => m.masterId === unitId)) {
    const stem = `${network.teamId}-${KINDS[network.type].stem}`;
    const lance = regrouped(
      { ...network, networkId: freeNetworkId(result, stem) },
      branch(members, freed.entityId),
    );
    if (lance) result.push(lance);
  }
  return result;
}

/** Why these links under their masters break the rules, or undefined. */
function companyRefusal(
  units: Readonly<Record<string, IUnitGameState>>,
  members: readonly IC3NetworkUnit[],
): string | undefined {
  if (members.length > C3_COMPANY_MAX_UNITS)
    return `A company holds at most ${C3_COMPANY_MAX_UNITS} units.`;
  for (const master of members) {
    const below = members.filter((m) => m.masterId === master.entityId);
    const masters = below.filter((m) => m.role === 'master').length;
    const slaves = below.length - masters;
    const above = members.find((m) => m.entityId === master.masterId);
    if (below.length === 0) continue;
    if (above?.masterId) return 'That unit already acts as a slave.';
    if (!above && masters > 0) {
      // The head of a company has three links, shared by the other masters
      // and by its spare computers' own slaves (C3Util.java:556-590).
      const links = C3_LINKS_PER_COMPUTER;
      if (masters + Math.ceil(slaves / links) > links)
        return 'That company head already holds three links.';
      const unit = units[master.entityId]!;
      const spare =
        c3MasterComputers(unit, unit.criticalSlotManifest).filter(Boolean)
          .length - 1;
      if (slaves > links * Math.min(spare, links - masters))
        return 'A company head needs another master computer for its own slaves.';
    } else if (masters > 0 && slaves > 0) {
      return 'A lance is all slaves or all masters.';
    } else if (below.length > C3_LINKS_PER_COMPUTER) {
      return 'That network already holds 4 units.';
    }
  }
  return undefined;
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
  const link = linkBetween(unit, peer);
  if (!link)
    return {
      refusal:
        'A C3 slave links with a master; C3i and Nova CEWS link with their own kind.',
    };

  const tree = link.type === 'master-slave';
  // A master moving within or between C3 trees takes its lance along.
  const own = tree && current?.type === link.type ? named(current) : [];
  const moving = branch(own, unitId);
  const linked = tree
    ? moving[0]?.masterId === peerId
    : current?.members.some((m) => m.entityId === peerId);
  if (linked) return { refusal: 'These units are already on one network.' };
  if (moving.some((m) => m.entityId === peerId))
    return { refusal: 'That unit is linked below this one.' };
  if (tree && current && c3CompanyHead(current) === unitId)
    return { refusal: 'This unit heads a company; leave it first.' };
  if (link.role === 'slave' && moving.length > 1)
    return { refusal: 'Units are linked to this one; leave them first.' };

  const stays = own.filter((m) => !moving.includes(m));
  const rest = moving.length
    ? networks.flatMap((each) => {
        const kept = each === current ? regrouped(each, stays) : each;
        return kept ? [kept] : [];
      })
    : without(networks, unitId);
  const joined = getUnitNetwork({ networks: rest }, peerId);
  if (
    joined &&
    (joined.type !== link.type ||
      (tree &&
        !joined.members.some(
          (m) => m.entityId === peerId && m.role === 'master',
        )))
  )
    return { refusal: 'That unit is on another network.' };
  const { max, stem } = KINDS[link.type];
  const [self = buildC3Member(unitId, unit, link.role), ...followers] = moving;
  const members: readonly IC3NetworkUnit[] = [
    ...(joined ? named(joined) : [buildC3Member(peerId, peer, link.peerRole)]),
    { ...self, role: link.role, ...(tree && { masterId: peerId }) },
    ...followers,
  ];
  const refusal = tree
    ? companyRefusal(units, members)
    : members.length > max
      ? `That network already holds ${max} units.`
      : undefined;
  if (refusal) return { refusal };
  const network = regrouped(
    {
      networkId:
        joined?.networkId ?? freeNetworkId(rest, `${unit.side}-${stem}`),
      type: link.type,
      teamId: unit.side,
      members,
    },
    members,
  )!;
  return {
    state: {
      networks: joined
        ? rest.map((each) => (each === joined ? network : each))
        : [...rest, network],
    },
  };
}
