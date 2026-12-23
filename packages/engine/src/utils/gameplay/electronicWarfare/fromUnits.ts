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
import { infantryKind } from '../infantry/identity';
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
    const stealthOn = isStealthArmorActive(unit);
    const at = { teamId: unit.side, position: unit.position };

    unit.ecmSuites?.forEach((mount, index) => {
      // The suite of a unit with its stealth armor on covers nobody else.
      if (stealthOn || isECMSuiteLost(mount, lost)) return;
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

/** Entity.java:6668-6695 at 48fcb2f64a1b, `hasActiveECM`. */
export function hasWorkingECM(unit: IUnitGameState): boolean {
  if (unit.destroyed || unit.shutdown === true || !unit.ecmSuites) return false;
  const lost = lostEquipment(unit);
  return unit.ecmSuites.some(
    (mount) => (mount.mode ?? 'ecm') === 'ecm' && !isECMSuiteLost(mount, lost),
  );
}

/**
 * Whether a 'Mech, vehicle or fighter has its stealth armor on. MegaMek lets
 * the player switch the armor and starts it off (ArmorType.java:964). This
 * game has no switch, so the armor is on while the unit's own ECM suite works
 * and off when it cannot (Mek.java:4251-4266, 48fcb2f64a1b).
 *
 * While it is on, attackers get a penalty (`calculateStealthArmorModifier`),
 * the unit makes 10 heat (`stealthArmorHeat`), its Artemis and C3 stop
 * working and its ECM suite covers no one (Entity.java:6812-6815,7970-7975).
 */
export function isStealthArmorActive(unit: IUnitGameState): boolean {
  return (
    unit.hasStealthArmor === true &&
    !infantryKind({
      unitType: unit.unitType,
      combatStateKind: unit.combatState?.kind,
    }) &&
    hasWorkingECM(unit)
  );
}

/**
 * Once a unit has fired at one target, none with its stealth armor on may be
 * another (MegaMek 48fcb2f64a1b Compute.java:2734-2739; Total Warfare p. 142).
 */
export function stealthSecondaryTargetBlockedReason(
  target: IUnitGameState | undefined,
  targetId: string,
  primaryTargetId: string | null | undefined,
): string | undefined {
  return primaryTargetId &&
    primaryTargetId !== targetId &&
    target &&
    isStealthArmorActive(target)
    ? 'A unit with active stealth armor cannot be a secondary target'
    : undefined;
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
