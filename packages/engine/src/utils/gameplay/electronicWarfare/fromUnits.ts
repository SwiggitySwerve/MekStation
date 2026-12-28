import type { IUnitGameState } from '@/types/gameplay';

import type {
  IActiveProbe,
  IActiveProbeMount,
  IECMSuite,
  IECMSuiteMount,
  IElectronicWarfareState,
  ECMMode,
} from './types';

import { isRepresentedAerospaceAirborne } from '../combatAirborne';
import { isImpEcmAffected } from '../damage/improvedMagneticPulse';
import {
  isActiveProbeCriticalComponent,
  isECMCriticalComponent,
  isGenericActiveProbeCriticalComponent,
  isGenericECMCriticalComponent,
  normalizeEquipmentText,
} from '../gameState/criticalHitPayloadPredicates';
import { infantryKind } from '../infantry/identity';
import { getUnitOperability } from '../unitOperability';
import { EW_EQUIPMENT_ECM_RADIUS, SQUAD_ANGEL_ECM_RADIUS } from './constants';
import { negateECMAtSource } from './countering';

const EW_EQUIPMENT = /(?:ew|electronicwarfare)equipment/;

/**
 * The electronic warfare on the board as the units stand: each working ECM
 * suite and active probe at its carrier's present hex and side. Nothing is
 * stored, so a suite moves with its carrier and goes when the carrier or the
 * equipment does. A field silenced by ECCM over its carrier is left out, with
 * the ECCM it used up.
 */
export function electronicWarfareFromUnits(
  units: Readonly<Record<string, IUnitGameState>>,
): IElectronicWarfareState {
  const ecmSuites: IECMSuite[] = [];
  const activeProbes: IActiveProbe[] = [];

  for (const unit of Object.values(units)) {
    // A unit under Improved Magnetic Pulse is jammed in its own hex by a
    // field no side owns (ComputeECM.java:508-514).
    if (!unit.destroyed && isImpEcmAffected(unit))
      ecmSuites.push({
        type: 'guardian',
        mode: 'ecm',
        operational: true,
        teamId: 'imp-pulse',
        position: unit.position,
        range: 0,
        entityId: `imp:${unit.id}`,
      });
    if (!unit.ecmSuites && !unit.activeProbes) continue;
    if (!canRunElectronics(unit)) continue;
    const lost = lostEquipment(unit);
    const stealthOn = isStealthArmorSwitchedOn(unit);
    const at = { teamId: unit.side, position: unit.position };

    unit.ecmSuites?.forEach((mount, index) => {
      // A unit with its stealth armor on covers nobody (ComputeECM.java:608).
      if (stealthOn || isECMSuiteLost(mount, lost)) return;
      const mode = ecmSuiteMode(unit, mount);
      const suite = {
        ...at,
        type: mount.type,
        mode,
        operational: true,
        ...shortReach(unit, mount),
        // Readers match a unit's own suites on the `unitId:` prefix.
        entityId: `${unit.id}:${mount.sourceEquipmentId}:${index}`,
      };
      if (mode === 'ghost') return;
      // ComputeECM.java:645 and 724-727: one standard field.
      if (mode === 'ecm-ghost' || mode === 'eccm-ghost') {
        ecmSuites.push({
          ...suite,
          type: 'guardian',
          mode: mode === 'ecm-ghost' ? 'ecm' : 'eccm',
        });
        return;
      }
      if (mode !== 'ecm-eccm') {
        ecmSuites.push(suite);
        return;
      }
      // An Angel suite on both works as one standard ECM and one standard
      // ECCM (ComputeECM.java:655-658 and 724-727, MegaMek 48fcb2f64a1b).
      ecmSuites.push(
        { ...suite, type: 'guardian', mode: 'ecm' },
        {
          ...suite,
          type: 'guardian',
          mode: 'eccm',
          entityId: `${suite.entityId}:eccm`,
        },
      );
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

  return { ecmSuites: negateECMAtSource(ecmSuites), activeProbes };
}

/**
 * The reach of a suite whose field is smaller than the usual one. A squad's
 * suite covers its own hex, an Angel suite two; Electronic Warfare equipment
 * three (Entity.java:6823-6833, MegaMek 48fcb2f64a1b).
 */
function shortReach(
  unit: IUnitGameState,
  mount: IECMSuiteMount,
): Pick<IECMSuite, 'range'> {
  if (unit.combatState?.kind === 'squad')
    return { range: mount.type === 'angel' ? SQUAD_ANGEL_ECM_RADIUS : 0 };
  return EW_EQUIPMENT.test(normalizeEquipmentText(mount.sourceEquipmentId))
    ? { range: EW_EQUIPMENT_ECM_RADIUS }
    : {};
}

/**
 * MegaMek 48fcb2f64a1b ComputeECM.java:607-627: nothing from a unit that is
 * shut down, carried or airborne, nor from one no longer on the board.
 */
function canRunElectronics(unit: IUnitGameState): boolean {
  return (
    getUnitOperability(unit).onField &&
    unit.shutdown !== true &&
    unit.isAirborne !== true &&
    isRepresentedAerospaceAirborne(unit) !== true
  );
}

/** Entity.java:6668-6695 at 48fcb2f64a1b, `hasActiveECM`. */
export function hasWorkingECM(unit: IUnitGameState): boolean {
  if (unit.destroyed || unit.shutdown === true || !unit.ecmSuites) return false;
  const lost = lostEquipment(unit);
  return unit.ecmSuites.some((mount) => {
    const mode = ecmSuiteMode(unit, mount);
    return (
      (mode === 'ecm' || mode === 'ecm-eccm' || mode === 'ecm-ghost') &&
      !isECMSuiteLost(mount, lost)
    );
  });
}

/** The mode the unit was switched to, else the unit file's, else ECM. */
export function ecmSuiteMode(
  unit: IUnitGameState,
  mount: IECMSuiteMount,
): ECMMode {
  return unit.ecmMode ?? mount.mode ?? 'ecm';
}

/** The unit's ECM suites that are still there, whatever their mode. */
export function intactECMSuites(
  unit: IUnitGameState,
): readonly IECMSuiteMount[] {
  if (!unit.ecmSuites?.length) return [];
  const lost = lostEquipment(unit);
  return unit.ecmSuites.filter((mount) => !isECMSuiteLost(mount, lost));
}

/** The unit's active probes that are still there. */
export function workingActiveProbes(
  unit: IUnitGameState,
): readonly IActiveProbeMount[] {
  if (!unit.activeProbes?.length) return [];
  const lost = lostEquipment(unit);
  return unit.activeProbes.filter((mount) => !isActiveProbeLost(mount, lost));
}

/** A 'Mech, vehicle or fighter; battle armor's stealth is a different rule. */
export function hasSwitchableStealthArmor(unit: IUnitGameState): boolean {
  return (
    unit.hasStealthArmor === true &&
    !infantryKind({
      unitType: unit.unitType,
      combatStateKind: unit.combatState?.kind,
    })
  );
}

/**
 * Switched on, working or not (Mek.java:4278-4293, Tank.java:2563-2578, MegaMek
 * 48fcb2f64a1b). It starts on, unlike MegaMek (ArmorType.java:964). Losing the
 * ECM suite switches it off (TWGameManager.java:20933-20945), and so does a
 * shutdown here, where a shut-down unit takes no orders.
 */
export function isStealthArmorSwitchedOn(unit: IUnitGameState): boolean {
  return (
    hasSwitchableStealthArmor(unit) &&
    unit.stealthArmorOn !== false &&
    unit.shutdown !== true &&
    hasECMSuiteForStealth(unit)
  );
}

/**
 * On and supported by the unit's own working ECM (Mek.java:4251-4266). Then
 * attackers get a penalty (`calculateStealthArmorModifier`), and its Artemis
 * and C3 stop working (Entity.java:7970-7975).
 */
export function isStealthArmorActive(unit: IUnitGameState): boolean {
  return isStealthArmorSwitchedOn(unit) && hasWorkingECM(unit);
}

/**
 * Whether an ECM suite is left that stealth armor can run on
 * (EquipmentActivation.java `hasEcmAvailableForStealth`).
 */
export function hasECMSuiteForStealth(unit: IUnitGameState): boolean {
  return intactECMSuites(unit).some(
    (mount) => ecmSuiteMode(unit, mount) !== 'off',
  );
}

/**
 * Once a unit has fired at one target, none with its stealth armor on may be
 * another (MegaMek 48fcb2f64a1b Compute.java:2734-2739; Total Warfare p. 142).
 */
export function stealthSecondaryTargetBlockedReason(
  target: IUnitGameState | undefined,
  isSecondary: boolean,
): string | undefined {
  return isSecondary && target && isStealthArmorActive(target)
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
