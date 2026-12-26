/**
 * Piloting quirk modifiers.
 */

import {
  hasActiveDNI,
  type IActiveDNIOptions,
} from '@/lib/spa/neuralInterface';
import { PSRTrigger } from '@/types/gameplay/PSRTriggerCodes';

import { findQuirk, UNIT_QUIRK_IDS, hasQuirk } from './catalog';

const SMALL_PILOT_ABILITY_ID = 'small_pilot';

type PilotingQuirkPSRReason = PSRTrigger | string | undefined;

/**
 * Kick, push and trip checks. A trip check has no reason code, so it arrives
 * as its trigger source.
 */
function isStablePSR(reasonCode: PilotingQuirkPSRReason): boolean {
  return (
    reasonCode === PSRTrigger.Kicked ||
    reasonCode === PSRTrigger.Pushed ||
    reasonCode === 'trip'
  );
}

function isEasyToPilotPSR(
  isTerrainPSR: boolean,
  reasonCode: PilotingQuirkPSRReason,
): boolean {
  return isTerrainPSR || reasonCode === PSRTrigger.PhaseDamage20Plus;
}

function isStandingUpPSR(reasonCode: PilotingQuirkPSRReason): boolean {
  return reasonCode === PSRTrigger.StandingUp;
}

/**
 * Each piloting quirk that changes a PSR, by name, with what it adds.
 * @param unitQuirks - Unit's quirk identifiers
 * @param isTerrainPSR - Whether this PSR was triggered by terrain
 * @param reasonCode - Canonical PSR reason/trigger for source-scoped quirks
 * @param basePilotingSkill - Unmodified piloting skill before PSR modifiers
 * @param pilotAbilities - Pilot ability identifiers that can gate quirk behavior
 * @param nativeDNI - Native game mode and verified DNI cockpit hardware
 */
export function pilotingQuirkPSRModifiers(
  unitQuirks: readonly string[],
  isTerrainPSR: boolean,
  reasonCode?: PilotingQuirkPSRReason,
  basePilotingSkill?: number,
  pilotAbilities: readonly string[] = [],
  nativeDNI: IActiveDNIOptions = {},
): readonly { readonly name: string; readonly value: number }[] {
  const modifiers: { name: string; value: number }[] = [];
  const add = (quirk: string, value: number) =>
    modifiers.push({ name: findQuirk(quirk)?.name ?? quirk, value });

  // Stable: -1 to kick, push and trip PSRs only, MegaMek 48fcb2f64
  // TWGameManager.java:17293, called from 12876, 14849 and 15005.
  if (hasQuirk(unitQuirks, UNIT_QUIRK_IDS.STABLE) && isStablePSR(reasonCode)) {
    add(UNIT_QUIRK_IDS.STABLE, -1);
  }

  // MegaMek 48fcb2f64 Entity.java:8939-8946: active native DNI suppresses HTP.
  if (
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.HARD_TO_PILOT) &&
    !hasActiveDNI(pilotAbilities, nativeDNI)
  ) {
    add(UNIT_QUIRK_IDS.HARD_TO_PILOT, 1);
  }

  // Cramped Cockpit: MegaMek suppresses this penalty for Small Pilot.
  if (
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.CRAMPED_COCKPIT) &&
    !pilotAbilities.includes(SMALL_PILOT_ABILITY_ID)
  ) {
    add(UNIT_QUIRK_IDS.CRAMPED_COCKPIT, 1);
  }

  // Easy to Pilot: MegaMek gates relief to pilots worse than 3.
  if (
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.EASY_TO_PILOT) &&
    basePilotingSkill !== undefined &&
    basePilotingSkill > 3 &&
    isEasyToPilotPSR(isTerrainPSR, reasonCode)
  ) {
    add(UNIT_QUIRK_IDS.EASY_TO_PILOT, -1);
  }

  // No/Minimal Arms: MegaMek applies +2 only to stand-up PSRs.
  if (
    hasQuirk(unitQuirks, UNIT_QUIRK_IDS.NO_ARMS) &&
    isStandingUpPSR(reasonCode)
  ) {
    add(UNIT_QUIRK_IDS.NO_ARMS, 2);
  }

  // Unbalanced: +1 to terrain PSRs only
  if (isTerrainPSR && hasQuirk(unitQuirks, UNIT_QUIRK_IDS.UNBALANCED)) {
    add(UNIT_QUIRK_IDS.UNBALANCED, 1);
  }

  return modifiers;
}

/** What {@link pilotingQuirkPSRModifiers} add to the target number together. */
export function calculatePilotingQuirkPSRModifier(
  ...check: Parameters<typeof pilotingQuirkPSRModifiers>
): number {
  return pilotingQuirkPSRModifiers(...check).reduce(
    (sum, { value }) => sum + value,
    0,
  );
}

/** Quirks on an aircraft's control roll (MegaMek 48fcb2f64 Aero.java:1585). */
export function calculateControlRollQuirkModifier(
  unitQuirks: readonly string[] = [],
  pilotAbilities: readonly string[] = [],
): number {
  return (
    (hasQuirk(unitQuirks, UNIT_QUIRK_IDS.ATMOSPHERIC_FLYER) ? -1 : 0) +
    (hasQuirk(unitQuirks, UNIT_QUIRK_IDS.ATMOSPHERIC_INSTABILITY) ? 1 : 0) +
    (hasQuirk(unitQuirks, UNIT_QUIRK_IDS.CRAMPED_COCKPIT) &&
    !pilotAbilities.includes(SMALL_PILOT_ABILITY_ID)
      ? 1
      : 0)
  );
}
