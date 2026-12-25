/**
 * Native BLK identity mappings for live-editor aerospace mass projection.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `EquipmentType.java:85-136` (`T_ARMOR_*` fighter, small-craft, BAR codes)
 * - `TechConstants.java:55-75` (`T_IS_TW_NON_BOX = 1`, `T_CLAN_TW = 2`)
 * - `Aero.java:106-109,147` (cockpit codes `0..3`, fighter location names)
 * - `BLKSmallCraftFile.java:154-166` (small-craft armor code rules)
 */

import type { EngineType } from '@/types/construction/EngineType';
import type { ISmallCraftCrew } from '@/types/unit/AerospaceInterfaces';
import type { ITransportBay } from '@/types/unit/CapitalShipInterfaces';

import { parseCapitalTransporterString } from '@/services/units/handlers/transportBayParsing';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import {
  AerospaceCockpitType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { itemAt } from '@/utils/indexed';

import type {
  AerospaceEditorMassGap,
  AerospaceEditorMassState,
  AerospaceEditorSourceOnlyFacts,
  AerospaceEditorVerifier,
} from './editorMassTypes';

import { resolveAerospaceActiveEngineType } from './engineRating';
import { isSmallCraftZeroQuartersProven } from './smallCraftQuarters';

export {
  resolveFighterArmor,
  resolveSmallCraftArmor,
  resolveSmallCraftArmorTag,
} from './aerospaceArmorIdentity';

// Aero.java:106-109 (48fcb2f64)
export const COCKPIT_CODE_BY_TYPE: Readonly<
  Record<AerospaceCockpitType, number>
> = {
  [AerospaceCockpitType.STANDARD]: 0,
  [AerospaceCockpitType.SMALL]: 1,
  [AerospaceCockpitType.COMMAND_CONSOLE]: 2,
  [AerospaceCockpitType.PRIMITIVE]: 3,
};

// blk-aerospace-armor.json fighter arc tags -> BLK patchwork tag labels (Aero.java:147)
export const PATCHWORK_TAG_BY_ARC: readonly (readonly [string, string])[] = [
  ['NOSE', 'Nose'],
  ['RIGHT_WING', 'Right Wing'],
  ['LEFT_WING', 'Left Wing'],
  ['AFT', 'Aft'],
];

export function getAerospaceEditorVerifier(
  state: Pick<
    AerospaceEditorMassState,
    'aerospaceSubType' | 'isFixedWingSupport'
  >,
): AerospaceEditorVerifier {
  if (state.isFixedWingSupport === true) return 'TestSupportVehicle';
  if (state.aerospaceSubType === AerospaceSubType.SMALL_CRAFT) {
    return 'TestSmallCraft';
  }
  return 'TestAero';
}

export function resolveActiveEngineType(
  state: Pick<AerospaceEditorMassState, 'engineType' | 'aerospaceEngineType'>,
  isClanChassis: boolean,
): EngineType {
  return resolveAerospaceActiveEngineType(state, isClanChassis);
}

/** True when a raw BLK `<transporters>` line declares crew/passenger quarters. */
export function isQuartersTransporterLine(line: string): boolean {
  return itemAt(line.split(':'), 0).trim().toLowerCase().includes('quarters');
}

/**
 * Parse non-quarters BLK transporter lines into editor `ITransportBay` entries.
 * Single owner shared by definition mapping, editor mass, and BLK export.
 */
export function mapAerospaceTransporterBays(
  transporters: readonly string[] = [],
): ITransportBay[] {
  return transporters
    .filter((line) => !isQuartersTransporterLine(line))
    .flatMap(
      (line, index) => parseCapitalTransporterString(line, index + 1) ?? [],
    );
}

/** Bays that older versions read, and saved, as plain cargo. */
const ONCE_SAVED_AS_CARGO: ReadonlySet<BayType> = new Set([
  BayType.MECH,
  BayType.LIQUID_CARGO,
  BayType.LIVESTOCK,
]);

/**
 * True when live editor `bays` still match the non-quarters bay lines derived
 * from raw BLK `transporters` (no bay added, removed, or edited). A bay an older
 * version saved as cargo is no edit.
 */
export function baysMatchRawTransporters(
  bays: readonly ITransportBay[],
  rawBayLines: readonly string[],
): boolean {
  const expected = mapAerospaceTransporterBays(rawBayLines);
  if (bays.length !== expected.length) return false;
  return bays.every((bay, index) => {
    const ref = itemAt(expected, index);
    const doorsMatch =
      Number.isNaN(bay.doors) && Number.isNaN(ref.doors)
        ? true
        : bay.doors === ref.doors;
    const typesMatch =
      bay.type === ref.type ||
      (bay.type === BayType.CARGO && ONCE_SAVED_AS_CARGO.has(ref.type));
    return typesMatch && bay.capacity === ref.capacity && doorsMatch;
  });
}

function mapEquipmentLocation(
  location: AerospaceLocation,
  kind: 'fighter' | 'smallCraft' | 'fws',
): string {
  if (kind === 'smallCraft') {
    if (location === AerospaceLocation.LEFT_WING) return 'Left Side';
    if (location === AerospaceLocation.RIGHT_WING) return 'Right Side';
    if (location === AerospaceLocation.FUSELAGE) return 'Hull';
  }
  if (kind === 'fws' && location === AerospaceLocation.FUSELAGE) {
    return 'Body';
  }
  return location;
}

export function buildEquipmentByLocation(
  equipment: AerospaceEditorMassState['equipment'],
  kind: 'fighter' | 'smallCraft' | 'fws',
): Record<string, string[]> {
  const byLocation: Record<string, string[]> = {};
  for (const mount of equipment) {
    const loc = mapEquipmentLocation(mount.location, kind);
    const baseToken = mount.equipmentId.trim() || mount.name.trim();
    const token =
      mount.isRearMounted && !/^\(R\)\s+/i.test(baseToken)
        ? `(R) ${baseToken}`
        : baseToken;
    (byLocation[loc] ??= []).push(token);
  }
  return byLocation;
}

function crewMatchesBaseline(
  crew: ISmallCraftCrew | null,
  baseline: AerospaceEditorSourceOnlyFacts['baselineCrew'],
): boolean {
  if (baseline === undefined) return true;
  if (baseline === null) return crew === null;
  if (crew === null) return false;
  return (
    crew.crew === baseline.crew &&
    crew.passengers === baseline.passengers &&
    crew.marines === baseline.marines
  );
}

export function isValidTechRating(value: number | undefined): value is number {
  return (
    value !== undefined && Number.isInteger(value) && value >= 0 && value <= 5
  );
}

/**
 * Resolve effective raw BLK `<transporters>` lines for live editor mass
 * projection, honoring typed `state.transporters`, excluding stale raw bay
 * lines after bay edits, and recording honest gaps for lossy bays or missing
 * Small Craft quarters.
 */
export function resolveEditorTransporters(
  state: Pick<
    AerospaceEditorMassState,
    'bays' | 'crew' | 'tonnage' | 'transporters'
  >,
  verifier: AerospaceEditorVerifier,
  sourceOnly: AerospaceEditorSourceOnlyFacts | undefined,
  gaps: AerospaceEditorMassGap[],
): string[] {
  const bayCount = state.bays?.length ?? 0;
  const hasLiveTransporters = state.transporters !== undefined;
  const canUseSourceTransporters =
    !hasLiveTransporters &&
    sourceOnly?.transporters !== undefined &&
    crewMatchesBaseline(state.crew, sourceOnly.baselineCrew) &&
    (sourceOnly.baselineBayCount === undefined ||
      bayCount === sourceOnly.baselineBayCount);

  const candidateTransporters = hasLiveTransporters
    ? state.transporters
    : canUseSourceTransporters
      ? sourceOnly.transporters
      : undefined;

  const transporters: string[] = [];
  let hasExactQuarters = false;
  let hasExactBays = false;

  if (candidateTransporters !== undefined) {
    const rawQuartersLines = candidateTransporters.filter(
      isQuartersTransporterLine,
    );
    const rawBayLines = candidateTransporters.filter(
      (line) => !isQuartersTransporterLine(line),
    );
    const quartersAllowed = crewMatchesBaseline(
      state.crew,
      sourceOnly?.baselineCrew,
    );
    const baysUnchanged =
      state.bays === undefined ||
      baysMatchRawTransporters(state.bays, rawBayLines);
    const hasQuarters =
      rawQuartersLines.length > 0 ||
      (verifier === 'TestSmallCraft' &&
        isSmallCraftZeroQuartersProven(
          state.tonnage,
          rawQuartersLines.length,
          quartersAllowed,
        ));

    if (quartersAllowed && baysUnchanged) {
      transporters.push(...candidateTransporters);
      hasExactQuarters = hasQuarters;
      hasExactBays = true;
    } else {
      if (quartersAllowed && hasQuarters) {
        transporters.push(...rawQuartersLines);
        hasExactQuarters = true;
      }
      if (baysUnchanged) {
        transporters.push(...rawBayLines);
        hasExactBays = true;
      }
    }
  }

  if (!hasExactBays && bayCount > 0) {
    gaps.push({
      code: 'lossy-transport-bays',
      field: 'bays',
      message:
        'Editor transport bays do not retain exact BLK transporter kinds (cargo subtype, seats, troopspace, platoon type, or vehicle bay class)',
    });
  }
  if (
    verifier === 'TestSmallCraft' &&
    !hasExactQuarters &&
    state.crew !== null &&
    state.crew.crew + state.crew.passengers + state.crew.marines > 0
  ) {
    gaps.push({
      code: 'missing-small-craft-quarters',
      field: 'crew',
      message:
        'Small Craft quarters classes (1st/2nd class, crew, steerage) are not represented in current editor state',
    });
  }

  return transporters;
}
