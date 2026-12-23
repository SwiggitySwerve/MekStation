import type { IGameState } from '@/types/gameplay';

import type { CriticalSlotManifest } from '../criticalHitResolution/types';
import type { IC3NetworkUnit, IC3NetworkState } from './types';

import {
  resolveC3ECMDisruption,
  electronicWarfareFromUnits,
  isStealthArmorActive,
} from '../electronicWarfare';
import { hasUsableC3EquipmentForRole } from './equipment';
import {
  updateC3UnitECMStatus,
  updateC3UnitOperationalStatus,
  updateC3UnitPosition,
} from './state';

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

export function hydrateC3NetworkStateFromGameState(
  state: IGameState,
  manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>,
): IC3NetworkState | undefined {
  const c3State = state.c3Network;
  if (!c3State) return undefined;

  const members = c3State.networks.flatMap((network) =>
    network.members.map((member) => {
      const unit = state.units[member.entityId];

      return {
        entityId: member.entityId,
        teamId: member.teamId,
        position: unit?.position ?? member.position,
        // The simulation can hold a newer private manifest. Otherwise read
        // the slots folded from GameCreated and CriticalHitResolved.
        // Entity.java:7970-7975: active stealth armor leaves the network.
        operational:
          canUnitParticipateInC3(
            unit,
            member.role,
            manifestsByUnit?.get(member.entityId) ?? unit?.criticalSlotManifest,
          ) && !isStealthArmorActive(unit),
        iNarcPods: unit?.iNarcPods,
      };
    }),
  );
  const disruptions = resolveC3ECMDisruption(
    members,
    electronicWarfareFromUnits(state.units),
  );

  const hydratedState = members.reduce((hydrated, member) => {
    const positioned = updateC3UnitPosition(
      hydrated,
      member.entityId,
      member.position,
    );
    const operational = updateC3UnitOperationalStatus(
      positioned,
      member.entityId,
      member.operational,
    );

    return updateC3UnitECMStatus(
      operational,
      member.entityId,
      disruptions.get(member.entityId) ?? false,
    );
  }, c3State);

  return pruneInactiveC3Networks(hydratedState);
}
