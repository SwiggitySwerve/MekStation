import type { IUnitGameState } from '@/types/gameplay';

import type {
  IActiveProbe,
  IActiveProbeMount,
  IECMSuite,
  IECMSuiteMount,
  IElectronicWarfareState,
} from './types';

import { isRepresentedAerospaceAirborne } from '../combatAirborne';
import {
  isActiveProbeCriticalComponent,
  isECMCriticalComponent,
  isGenericActiveProbeCriticalComponent,
  isGenericECMCriticalComponent,
  normalizeEquipmentText,
} from '../gameState/criticalHitPayloadPredicates';
import { EW_EQUIPMENT_ECM_RADIUS } from './constants';

const EW_EQUIPMENT = /(?:ew|electronicwarfare)equipment/;

/**
 * The electronic warfare on the board as the units stand: each working ECM
 * suite and active probe at its carrier's present hex and side. Nothing is
 * stored, so a suite moves with its carrier and goes when the carrier or the
 * equipment does. A suite with no stated mode is on ECM.
 */
export function electronicWarfareFromUnits(
  units: Readonly<Record<string, IUnitGameState>>,
): IElectronicWarfareState {
  const ecmSuites: IECMSuite[] = [];
  const activeProbes: IActiveProbe[] = [];

  for (const unit of Object.values(units)) {
    if (!unit.ecmSuites && !unit.activeProbes) continue;
    if (!canRunElectronics(unit)) continue;
    const lost = lostEquipment(unit);
    const at = { teamId: unit.side, position: unit.position };

    unit.ecmSuites?.forEach((mount, index) => {
      if (isECMSuiteLost(mount, lost)) return;
      ecmSuites.push({
        ...at,
        type: mount.type,
        mode: mount.mode ?? 'ecm',
        operational: true,
        // CoreRulesEquipment.java:138, MegaMek 48fcb2f64a1b.
        ...(EW_EQUIPMENT.test(normalizeEquipmentText(mount.sourceEquipmentId))
          ? { range: EW_EQUIPMENT_ECM_RADIUS }
          : {}),
        // Readers match a unit's own suites on the `unitId:` prefix.
        entityId: `${unit.id}:${mount.sourceEquipmentId}:${index}`,
      });
    });

    unit.activeProbes?.forEach((mount) => {
      if (isActiveProbeLost(mount, lost)) return;
      activeProbes.push({
        ...at,
        type: mount.type,
        operational: true,
        entityId: unit.id,
      });
    });
  }

  return { ecmSuites, activeProbes };
}

/**
 * MegaMek 48fcb2f64a1b ComputeECM.java:607-627: nothing from a unit that is
 * shut down, carried or airborne, nor from one no longer on the board.
 */
function canRunElectronics(unit: IUnitGameState): boolean {
  return (
    !unit.destroyed &&
    !unit.hasEjected &&
    !unit.hasRetreated &&
    unit.shutdown !== true &&
    unit.isPassenger !== true &&
    unit.isAirborne !== true &&
    isRepresentedAerospaceAirborne(unit) !== true
  );
}

interface ILostEquipment {
  /** Names of equipment hit, marked gone in the slots, or both. */
  readonly names: readonly string[];
  readonly locations: ReadonlySet<string>;
}

function lostEquipment(unit: IUnitGameState): ILostEquipment {
  const slotNames = Object.values(unit.criticalSlotManifest ?? {}).flatMap(
    (slots) =>
      slots
        .filter(
          (slot) =>
            slot.componentType === 'equipment' &&
            (slot.destroyed || slot.missing || slot.breached),
        )
        .map((slot) => slot.componentName),
  );
  const vehicleLocations =
    unit.combatState?.kind === 'vehicle'
      ? unit.combatState.state.destroyedLocations
      : [];
  return {
    names: [...unit.destroyedEquipment, ...slotNames],
    locations: new Set(
      [...unit.destroyedLocations, ...vehicleLocations].map(
        normalizeEquipmentText,
      ),
    ),
  };
}

/** The same item, whatever mounting note ("(OMNIPOD)") either name carries. */
function itemKey(name: string): string {
  return normalizeEquipmentText(name.replace(/\([^)]*\)|:omni$/gi, ''));
}

function isMountLost(
  mount: IECMSuiteMount | IActiveProbeMount,
  lost: ILostEquipment,
  hits: (componentName: string) => boolean,
): boolean {
  if (
    mount.sourceLocation !== undefined &&
    lost.locations.has(normalizeEquipmentText(mount.sourceLocation))
  ) {
    return true;
  }
  return lost.names.some(
    (name) => itemKey(name) === itemKey(mount.sourceEquipmentId) || hits(name),
  );
}

function isECMSuiteLost(mount: IECMSuiteMount, lost: ILostEquipment): boolean {
  return isMountLost(mount, lost, (name) => {
    const component = normalizeEquipmentText(name);
    return (
      isECMCriticalComponent(name) &&
      (normalizeEquipmentText(mount.sourceEquipmentId).includes(component) ||
        component.includes(mount.type) ||
        isGenericECMCriticalComponent(component))
    );
  });
}

function isActiveProbeLost(
  mount: IActiveProbeMount,
  lost: ILostEquipment,
): boolean {
  return isMountLost(mount, lost, (name) => {
    const component = normalizeEquipmentText(name);
    return (
      isActiveProbeCriticalComponent(name) &&
      (normalizeEquipmentText(mount.sourceEquipmentId).includes(component) ||
        component.includes(normalizeEquipmentText(mount.type)) ||
        isGenericActiveProbeCriticalComponent(component))
    );
  });
}
