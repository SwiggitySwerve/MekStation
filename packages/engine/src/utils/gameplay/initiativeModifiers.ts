import type {
  GameSide,
  IGameState,
  IInitiativeEquipmentProfile,
} from '@/types/gameplay';

import { hasActiveCommander, hasActiveTechOfficer } from './crewSeats';
import {
  resolveECMStatus,
  electronicWarfareFromUnits,
  hasWorkingECM,
} from './electronicWarfare';
import { calculateInitiativeQuirkModifier } from './quirkModifiers';
import { hasSPA, unitAbilityIds } from './spaModifiers/canonicalize';

function isActiveInitiativeUnit(
  unit: IGameState['units'][string],
  side: GameSide,
): boolean {
  return (
    unit.side === side &&
    !unit.destroyed &&
    !unit.hasRetreated &&
    !unit.hasEjected &&
    unit.pilotConscious
  );
}

function normalizeInitiativeGate(value: string | undefined): string {
  return value?.toLowerCase().replace(/[^a-z0-9]+/g, '') ?? '';
}

function isDefaultCommunicationsMode(
  profile: IInitiativeEquipmentProfile | undefined,
): boolean {
  return normalizeInitiativeGate(profile?.communicationsMode) === 'default';
}

function calculateHQEquipmentInitiativeBonus(
  profile: IInitiativeEquipmentProfile | undefined,
): number {
  const tonnage = profile?.workingCommunicationsTonnage;
  if (tonnage === undefined || !Number.isFinite(tonnage)) return 0;
  if (!isDefaultCommunicationsMode(profile)) return 0;
  if (tonnage >= 7) return 2;
  if (tonnage >= 3) return 1;
  return 0;
}

function isCommandConsole(profile: IInitiativeEquipmentProfile | undefined) {
  return normalizeInitiativeGate(profile?.cockpitType) === 'commandconsole';
}

function isIndustrialMek(profile: IInitiativeEquipmentProfile | undefined) {
  return normalizeInitiativeGate(profile?.unitType) === 'industrialmech';
}

function isHeavyOrLarger(profile: IInitiativeEquipmentProfile | undefined) {
  if (profile?.tonnage !== undefined) return profile.tonnage >= 60;

  switch (normalizeInitiativeGate(profile?.weightClass)) {
    case 'heavy':
    case 'assault':
    case 'superheavy':
      return true;
    default:
      return false;
  }
}

export function calculateCommandConsoleInitiativeBonus(
  profile: IInitiativeEquipmentProfile | undefined,
): number {
  if (!isCommandConsole(profile)) return 0;
  if (profile?.commandConsoleCrewActive !== true) return 0;
  if (!isHeavyOrLarger(profile)) return 0;
  if (isIndustrialMek(profile) && profile.hasAdvancedFireControl !== true) {
    return 0;
  }

  return 2;
}

/**
 * The command console's bonus, for as long as both of its crew are awake
 * (MegaMek 48fcb2f64 Mek.java:5909-5916). A battle recorded without the crew
 * goes by the cockpit critical, which kills one of the two.
 */
function unitCommandConsoleBonus(unit: IGameState['units'][string]): number {
  const commands = unit.crewType
    ? hasActiveCommander(unit)
    : !unit.componentDamage?.cockpitHit;
  return !commands
    ? 0
    : calculateCommandConsoleInitiativeBonus(unit.initiativeEquipment);
}

function isBattleMechTcpInitiativeUnit(
  unit: IGameState['units'][string],
): boolean {
  const normalized = normalizeInitiativeGate(unit.unitType);
  return (
    normalized === '' ||
    normalized === 'battlemech' ||
    normalized === 'omnimech' ||
    normalized === 'industrialmech'
  );
}

function hasTcpCommandEquipment(unit: IGameState['units'][string]): boolean {
  const communicationsTonnage =
    unit.initiativeEquipment?.workingCommunicationsTonnage;

  return (
    unitCommandConsoleBonus(unit) > 0 ||
    (communicationsTonnage !== undefined &&
      Number.isFinite(communicationsTonnage) &&
      communicationsTonnage > 3) ||
    (unit.c3Equipment?.length ?? 0) > 0
  );
}

function hasTcpEcmPenalty(
  unit: IGameState['units'][string],
  state: IGameState,
): boolean {
  const ew = electronicWarfareFromUnits(state.units);
  const status = resolveECMStatus(unit.position, unit.side, unit.id, ew);

  return status.ecmDisrupted && !hasWorkingECM(unit);
}

export function calculateTripleCoreProcessorInitiativeBonus(
  unit: IGameState['units'][string],
  state?: IGameState,
): number {
  if (!isBattleMechTcpInitiativeUnit(unit)) return 0;
  if (unit.neuralInterfaceActive === false) return 0;

  const abilities = unitAbilityIds(unit);
  if (!hasSPA(abilities, 'triple_core_processor')) return 0;
  if (!hasSPA(abilities, 'vdni') && !hasSPA(abilities, 'bvdni')) return 0;

  let bonus = 2;
  if (hasTcpCommandEquipment(unit)) bonus += 1;
  if (unit.shutdown) bonus -= 1;
  if (state && hasTcpEcmPenalty(unit, state)) bonus -= 1;
  if (state?.electromagneticInterference === true) bonus -= 1;

  return bonus;
}

export function calculateSideInitiativeModifier(
  state: IGameState,
  side: GameSide,
): number {
  const activeUnits = Object.values(state.units).filter((unit) =>
    isActiveInitiativeUnit(unit, side),
  );
  const forceQuirks = activeUnits.map((unit) => unit.unitQuirks ?? []);
  const quirkBonus = calculateInitiativeQuirkModifier(forceQuirks);
  const hqBonus = Math.max(
    0,
    ...activeUnits.map((unit) => unit.initiativeHQBonus ?? 0),
    // Making ghost targets instead, they command nobody (Entity.java:15167-15183).
    ...activeUnits.map((unit) =>
      unit.ghostTargetSwitches?.comms
        ? 0
        : calculateHQEquipmentInitiativeBonus(unit.initiativeEquipment),
    ),
  );
  const commandBonus = Math.max(
    0,
    ...activeUnits.map((unit) => unit.initiativeCommandBonus ?? 0),
    ...activeUnits.map((unit) => unitCommandConsoleBonus(unit)),
    // Player.java:836-841.
    ...activeUnits.map((unit) => (hasActiveTechOfficer(unit) ? 2 : 0)),
  );
  const tcpBonus = Math.max(
    0,
    ...activeUnits.map((unit) =>
      calculateTripleCoreProcessorInitiativeBonus(unit, state),
    ),
  );

  return Math.max(quirkBonus, hqBonus, commandBonus, tcpBonus);
}

/**
 * How a side rolls because of the pilot who commands it: Combat Sense keeps
 * the best two of three dice, Combat Paralysis the worst two. Only a commander
 * still fighting and awake counts, and Combat Sense goes first (MegaMek
 * 48fcb2f64a1b Game.java:844-890, 2643-2662).
 */
export function sideInitiativeAptitude(
  state: IGameState,
  side: GameSide,
): 'best' | 'worst' | undefined {
  const abilities = Object.values(state.units)
    .filter((unit) => unit.commandsForce && isActiveInitiativeUnit(unit, side))
    .map(unitAbilityIds);
  if (abilities.some((ids) => hasSPA(ids, 'atow_combat_sense'))) return 'best';
  return abilities.some((ids) => hasSPA(ids, 'atow_combat_paralysis'))
    ? 'worst'
    : undefined;
}

export function hasSideTacticalGeniusInitiativeReroll(
  state: IGameState,
  side: GameSide,
): boolean {
  return Object.values(state.units).some(
    (unit) =>
      isActiveInitiativeUnit(unit, side) &&
      hasSPA(unitAbilityIds(unit), 'tactical_genius'),
  );
}
