import type { IGameState } from '@/types/gameplay';

import type { CriticalSlotManifest } from '../criticalHitResolution/types';
import type { IElectronicWarfareState } from '../electronicWarfare';
import type { IC3Network, IC3NetworkUnit, IC3NetworkState } from './types';

import {
  resolveC3ECMDisruption,
  electronicWarfareFromUnits,
  isStealthArmorActive,
  isLineUnderECM,
} from '../electronicWarfare';
import { c3MasterComputers, hasUsableC3EquipmentForRole } from './equipment';
import { c3MasterOf } from './state';

/**
 * A unit on its way out stays linked until it has left: MegaMek asks only for
 * working gear, power, stealth and ECM (Entity.java:7961-8010).
 */
function isC3UnitActive(
  unit: IGameState['units'][string] | undefined,
): unit is IGameState['units'][string] {
  return (
    unit !== undefined &&
    !unit.destroyed &&
    !unit.hasEjected &&
    !unit.hasRetreated &&
    unit.shutdown !== true &&
    unit.isPassenger !== true
  );
}

export function canUnitParticipateInC3(
  unit: IGameState['units'][string] | undefined,
  role: IC3NetworkUnit['role'],
  manifest: CriticalSlotManifest | undefined,
): boolean {
  return (
    isC3UnitActive(unit) && hasUsableC3EquipmentForRole(unit, role, manifest)
  );
}

export function pruneInactiveC3Networks(
  state: IC3NetworkState,
): IC3NetworkState {
  return {
    networks: state.networks.filter((network) => {
      const activeMemberCount = network.members.filter(
        (member) => member.operational,
      ).length;
      if (activeMemberCount < 2) return false;

      if (network.type === 'master-slave') {
        return network.members.some(
          (member) => member.role === 'master' && member.operational,
        );
      }

      return true;
    }),
  };
}

/**
 * The ECM that stops this member's C3: only Angel ECM stops a boosted system
 * and only a Nova's ECM, which no suite here has, a Nova
 * (MegaMek 48fcb2f64a1b ComputeC3Spotter.java:287-309).
 */
function ecmAgainst(
  ew: IElectronicWarfareState,
  member: Pick<IC3NetworkUnit, 'role'>,
  unit: IGameState['units'][string] | undefined,
): IElectronicWarfareState {
  const boosted = unit?.c3Equipment?.some((mount) => mount.boosted) === true;
  if (!boosted && member.role !== 'nova') return ew;
  return {
    ...ew,
    ecmSuites: ew.ecmSuites.filter(
      ({ mode, type }) =>
        mode !== 'ecm' || (type === 'angel' && member.role !== 'nova'),
    ),
  };
}

/**
 * Cuts apart the members that no longer share a top master. A unit reaches its
 * master only while the master works and no ECM takes the link; each unit that
 * does not is the top of what is left under it, so a lost company head leaves
 * the lances working, and a lost lance master leaves its slaves alone
 * (MegaMek 48fcb2f64 Entity.java:7748-7860 and 8033-8038). A head with two
 * computers links other masters with the second and its own slaves with another
 * (Entity.java:7314-7372).
 */
function cutByLostLinks(
  network: IC3Network,
  computersOf: (entityId: string) => readonly boolean[],
): IC3Network {
  if (network.type !== 'master-slave') return network;
  const top = (member: IC3NetworkUnit): string => {
    const master = c3MasterOf(network, member);
    if (
      !master?.operational ||
      member.ecmDisrupted ||
      master.ecmDisrupted ||
      member.cutFrom?.includes(master.entityId)
    )
      return member.entityId;
    const head =
      master.masterId === undefined &&
      network.members.some(
        (m) => m.role === 'master' && m.masterId === master.entityId,
      );
    const computers = head ? computersOf(master.entityId) : [];
    const linked =
      computers.length < 2 ||
      (member.role === 'master'
        ? computers[1]
        : computers.some((works, index) => works && index !== 1));
    return linked ? top(master) : member.entityId;
  };
  const tops = new Map(network.members.map((m) => [m.entityId, top(m)]));
  return {
    ...network,
    members: network.members.map((member) => {
      const cutFrom = network.members
        .filter(
          ({ entityId }) =>
            member.cutFrom?.includes(entityId) ||
            tops.get(entityId) !== tops.get(member.entityId),
        )
        .map((other) => other.entityId);
      return cutFrom.length > 0 ? { ...member, cutFrom } : member;
    }),
  };
}

export function hydrateC3NetworkStateFromGameState(
  state: IGameState,
  manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>,
): IC3NetworkState | undefined {
  if (!state.c3Network) return undefined;
  const ew = electronicWarfareFromUnits(state.units);
  const networks = networksUnder(state, ew, manifestsByUnit);
  return {
    networks,
    ...(state.coreC3UnderEcm && {
      withoutEcm: networksUnder(state, undefined, manifestsByUnit),
    }),
  };
}

/** The networks that work under this ECM; under none at all without it. */
function networksUnder(
  state: IGameState,
  ew: IElectronicWarfareState | undefined,
  manifestsByUnit: ReadonlyMap<string, CriticalSlotManifest> | undefined,
): readonly IC3Network[] {
  const manifestOf = (entityId: string) =>
    manifestsByUnit?.get(entityId) ??
    state.units[entityId]?.criticalSlotManifest;
  const computersOf = (entityId: string) =>
    c3MasterComputers(state.units[entityId]!, manifestOf(entityId));
  const hydrated = (state.c3Network?.networks ?? []).map(
    (network): IC3Network => ({
      ...network,
      members: network.members.map((member): IC3NetworkUnit => {
        const unit = state.units[member.entityId];
        const position = unit?.position ?? member.position;
        const against = ew && ecmAgainst(ew, member, unit);
        const current = { ...member, position, iNarcPods: unit?.iNarcPods };
        const cutFrom = network.members
          .filter((other) => {
            const end = state.units[other.entityId]?.position ?? other.position;
            return (
              against &&
              other !== member &&
              isLineUnderECM(
                position,
                member.teamId,
                end,
                against,
                state.ecmLineEndsOnly,
              )
            );
          })
          .map((other) => other.entityId);
        return {
          ...member,
          position,
          // The simulation can hold a newer private manifest. Otherwise read
          // the slots folded from GameCreated and CriticalHitResolved.
          // Entity.java:7970-7975: active stealth armor leaves the network.
          operational:
            unit !== undefined &&
            canUnitParticipateInC3(
              unit,
              member.role,
              manifestOf(member.entityId),
            ) &&
            !isStealthArmorActive(unit),
          ecmDisrupted:
            (against &&
              resolveC3ECMDisruption([current], against).get(
                member.entityId,
              )) ??
            false,
          ...(cutFrom.length > 0 && { cutFrom }),
        };
      }),
    }),
  );

  return pruneInactiveC3Networks({
    networks: hydrated.map((network) => cutByLostLinks(network, computersOf)),
  }).networks;
}
