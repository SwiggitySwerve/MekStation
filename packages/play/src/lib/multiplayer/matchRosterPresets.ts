import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';
import type { TeamLayout } from '@/types/multiplayer/Lobby';
import type { IPilot } from '@/types/pilot';

import { buildSlotId, seatLayoutSpec } from '@/types/multiplayer/Lobby';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';

export type MatchRosterPresetId =
  | 'assault-vs-heavy'
  | 'atlas-mirror'
  | 'marauder-mirror';

export interface IMatchRosterPreset {
  readonly id: MatchRosterPresetId;
  readonly label: string;
  readonly playerUnitRef: string;
  readonly opponentUnitRef: string;
}

type BootstrapSide = IMatchUnitBootstrapEntry['side'];

export const DEFAULT_MATCH_ROSTER_PRESET_ID: MatchRosterPresetId =
  'assault-vs-heavy';

export const MATCH_ROSTER_PRESETS: readonly [
  IMatchRosterPreset,
  ...IMatchRosterPreset[],
] = [
  {
    id: 'assault-vs-heavy',
    label: 'Atlas vs Marauder',
    playerUnitRef: 'atlas-as7-d',
    opponentUnitRef: 'marauder-mad-3r',
  },
  {
    id: 'atlas-mirror',
    label: 'Atlas Mirror',
    playerUnitRef: 'atlas-as7-d',
    opponentUnitRef: 'atlas-as7-d',
  },
  {
    id: 'marauder-mirror',
    label: 'Marauder Mirror',
    playerUnitRef: 'marauder-mad-3r',
    opponentUnitRef: 'marauder-mad-3r',
  },
];

export interface IMatchRosterUnitOption {
  readonly unitRef: string;
  readonly unitName: string;
}

export const MATCH_ROSTER_UNIT_OPTIONS: readonly [
  IMatchRosterUnitOption,
  ...IMatchRosterUnitOption[],
] = [
  { unitRef: 'atlas-as7-d', unitName: 'Atlas AS7-D' },
  { unitRef: 'marauder-mad-3r', unitName: 'Marauder MAD-3R' },
  { unitRef: 'awesome-aws-8q', unitName: 'Awesome AWS-8Q' },
  { unitRef: 'catapult-cplt-c1', unitName: 'Catapult CPLT-C1' },
  { unitRef: 'hunchback-hbk-4g', unitName: 'Hunchback HBK-4G' },
  { unitRef: 'locust-lct-1v', unitName: 'Locust LCT-1V' },
];

export interface IMatchCustomRosterSeatInput {
  readonly slotId: string;
  readonly unitRef: string;
  readonly pilotName: string;
  readonly gunnery: number;
  readonly piloting: number;
  /** A saved pilot; replaces the typed name and skills while set. */
  readonly savedPilot?: IPilot;
}

export interface IMatchCustomRosterSeatRow extends IMatchCustomRosterSeatInput {
  readonly side: BootstrapSide;
  readonly sideLabel: string;
  readonly seatNumber: number;
  readonly sideSeatIndex: number;
  readonly unitName: string;
}

function matchRosterPresetById(id: MatchRosterPresetId): IMatchRosterPreset {
  return (
    MATCH_ROSTER_PRESETS.find((preset) => preset.id === id) ??
    MATCH_ROSTER_PRESETS[0]
  );
}

function sideForSeatSide(sideIndex: number): BootstrapSide {
  return sideIndex === 0 ? 'player' : 'opponent';
}

function sideSlug(side: BootstrapSide): string {
  return side === 'player' ? 'player' : 'opponent';
}

function unitRefForSide(
  preset: IMatchRosterPreset,
  side: BootstrapSide,
): string {
  return side === 'player' ? preset.playerUnitRef : preset.opponentUnitRef;
}

function defaultUnitRefForSide(side: BootstrapSide): string {
  return side === 'player' ? 'atlas-as7-d' : 'marauder-mad-3r';
}

/** What the battle calls a unit the form offers, without a number. */
export function rosterUnitName(unitRef: string): string {
  return unitOptionByRef(unitRef).unitName;
}

/** Names every unit; a number follows only when its side has that design twice. */
function named(
  entries: readonly IMatchUnitBootstrapEntry[],
): readonly IMatchUnitBootstrapEntry[] {
  return entries.map((entry, index) => {
    const alike = (other: IMatchUnitBootstrapEntry): boolean =>
      other.side === entry.side && other.unitRef === entry.unitRef;
    const name = rosterUnitName(entry.unitRef);
    const number = entries.slice(0, index + 1).filter(alike).length;
    return {
      ...entry,
      name: entries.filter(alike).length > 1 ? `${name} ${number}` : name,
    };
  });
}

function unitOptionByRef(unitRef: string): IMatchRosterUnitOption {
  return (
    MATCH_ROSTER_UNIT_OPTIONS.find((option) => option.unitRef === unitRef) ??
    MATCH_ROSTER_UNIT_OPTIONS[0]
  );
}

function startHexFor(
  side: BootstrapSide,
  sideSeatIndex: number,
  mapRadius: number,
): { readonly q: number; readonly r: number } {
  const qOffset = Math.max(0, Math.min(2, mapRadius - 1));
  const q = side === 'player' ? -qOffset : qOffset;
  const desiredR = side === 'player' ? sideSeatIndex - 1 : 1 - sideSeatIndex;
  const minR = Math.max(-mapRadius, -q - mapRadius);
  const maxR = Math.min(mapRadius, -q + mapRadius);
  return {
    q,
    r: Math.max(minR, Math.min(maxR, desiredR)),
  };
}

export function buildMatchUnitBootstrapForPreset(
  layout: TeamLayout,
  presetId: MatchRosterPresetId,
  mapRadius: number,
): readonly IMatchUnitBootstrapEntry[] {
  const preset = matchRosterPresetById(presetId);
  const spec = seatLayoutSpec(layout);
  const sideCounts = new Map<BootstrapSide, number>();
  const entries: IMatchUnitBootstrapEntry[] = [];

  spec.sides.forEach((_seatSide, sideIndex) => {
    const side = sideForSeatSide(sideIndex);
    for (let seat = 1; seat <= spec.seatsPerSide; seat += 1) {
      const sideSeatIndex = (sideCounts.get(side) ?? 0) + 1;
      sideCounts.set(side, sideSeatIndex);
      const unitRef = unitRefForSide(preset, side);
      const slug = sideSlug(side);
      entries.push({
        unitId: `${slug}-${sideSeatIndex}-${unitRef}`,
        unitRef,
        side,
        pilotRef: `${slug}-${sideSeatIndex}-pilot`,
        gunnery: 4,
        piloting: 5,
        startHex: startHexFor(side, sideSeatIndex, mapRadius),
      });
    }
  });

  return named(entries);
}

export function buildCustomRosterSeatRows(
  layout: TeamLayout,
  inputs: Readonly<Record<string, Partial<IMatchCustomRosterSeatInput>>> = {},
): readonly IMatchCustomRosterSeatRow[] {
  const spec = seatLayoutSpec(layout);
  const sideCounts = new Map<BootstrapSide, number>();
  const rows: IMatchCustomRosterSeatRow[] = [];

  spec.sides.forEach((sideLabel, sideIndex) => {
    const side = sideForSeatSide(sideIndex);
    for (let seatNumber = 1; seatNumber <= spec.seatsPerSide; seatNumber += 1) {
      const sideSeatIndex = (sideCounts.get(side) ?? 0) + 1;
      sideCounts.set(side, sideSeatIndex);
      const slotId = buildSlotId(sideLabel, seatNumber);
      const input = inputs[slotId] ?? {};
      const unitRef = input.unitRef ?? defaultUnitRefForSide(side);
      const unitOption = unitOptionByRef(unitRef);
      const savedPilot = input.savedPilot;
      rows.push({
        slotId,
        side,
        sideLabel,
        seatNumber,
        sideSeatIndex,
        unitRef: unitOption.unitRef,
        unitName: unitOption.unitName,
        savedPilot,
        pilotName:
          savedPilot?.name ??
          input.pilotName ??
          `${sideLabel} ${seatNumber} ${side === 'player' ? 'Pilot' : 'OPFOR'}`,
        gunnery: savedPilot?.skills.gunnery ?? input.gunnery ?? 4,
        piloting: savedPilot?.skills.piloting ?? input.piloting ?? 5,
      });
    }
  });

  return rows;
}

/**
 * A saved pilot's abilities and choices as a create request carries them: the
 * same projection encounters use, without the Edge count, which the request
 * refuses and the server works out from the abilities.
 */
function savedPilotAbilities(
  pilot: IPilot | undefined,
): Omit<
  ReturnType<typeof projectAssignedPilotAbilities>,
  'edgePointsRemaining'
> {
  const { edgePointsRemaining: _edge, ...abilities } =
    projectAssignedPilotAbilities(pilot);
  return abilities;
}

/**
 * The name sent as `pilotRef`, cut to the request's 128-character limit. A
 * saved pilot with a blank name sends its id; a blank typed name, a seat id.
 */
function seatPilotRef(row: IMatchCustomRosterSeatRow): string {
  return (
    row.pilotName.trim().slice(0, 128) ||
    (row.savedPilot?.id ?? `${row.slotId}-pilot`)
  );
}

export function buildMatchUnitBootstrapForCustomRoster(
  layout: TeamLayout,
  inputs: Readonly<Record<string, Partial<IMatchCustomRosterSeatInput>>>,
  mapRadius: number,
): readonly IMatchUnitBootstrapEntry[] {
  const entries = buildCustomRosterSeatRows(layout, inputs).map((row) => ({
    unitId: `${row.slotId}-${row.unitRef}`,
    unitRef: row.unitRef,
    side: row.side,
    pilotRef: seatPilotRef(row),
    gunnery: row.gunnery,
    piloting: row.piloting,
    ...savedPilotAbilities(row.savedPilot),
    startHex: startHexFor(row.side, row.sideSeatIndex, mapRadius),
  }));
  return named(entries);
}
