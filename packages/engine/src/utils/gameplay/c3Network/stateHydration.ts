import type { IGameState } from '@/types/gameplay';

import type { CriticalSlotManifest } from '../criticalHitResolution/types';
import type { IElectronicWarfareState } from '../electronicWarfare';
import type { IC3NetworkUnit, IC3NetworkState } from './types';

import {
  resolveC3ECMDisruption,
  resolveECMStatus,
  electronicWarfareFromUnits,
  isStealthArmorActive,
} from '../electronicWarfare';
import { hexLine } from '../hexMath';
import { hasUsableC3EquipmentForRole } from './equipment';

function isC3UnitActive(
  unit: IGameState['units'][string] | undefined,
): unit is IGameState['units'][string] {
  return (
    unit !== undefined &&
    !unit.destroyed &&
    !unit.hasEjected &&
    !unit.hasRetreated &&
    !unit.isWithdrawing &&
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

export function hydrateC3NetworkStateFromGameState(
  state: IGameState,
  manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>,
): IC3NetworkState | undefined {
  const c3State = state.c3Network;
  if (!c3State) return undefined;

  const ew = electronicWarfareFromUnits(state.units);
  const networks = c3State.networks.map((network) => ({
    ...network,
    members: network.members.map((member): IC3NetworkUnit => {
      const unit = state.units[member.entityId];
      const position = unit?.position ?? member.position;
      const against = ecmAgainst(ew, member, unit);
      const current = { ...member, position, iNarcPods: unit?.iNarcPods };
      const cutFrom = network.members
        .filter((other) => {
          const end = state.units[other.entityId]?.position ?? other.position;
          return (
            other !== member &&
            hexLine(position, end).some(
              (hex) =>
                resolveECMStatus(hex, member.teamId, member.entityId, against)
                  .ecmDisrupted,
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
            manifestsByUnit?.get(member.entityId) ?? unit?.criticalSlotManifest,
          ) &&
          !isStealthArmorActive(unit),
        ecmDisrupted:
          resolveC3ECMDisruption([current], against).get(member.entityId) ??
          false,
        ...(cutFrom.length > 0 && { cutFrom }),
      };
    }),
  }));

  return pruneInactiveC3Networks({ networks });
}
