import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';
import type { TeamLayout } from '@/types/multiplayer/Lobby';
import type { IPilot } from '@/types/pilot';

import { buildSlotId, seatLayoutSpec } from '@/types/multiplayer/Lobby';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';

type BootstrapSide = IMatchUnitBootstrapEntry['side'];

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
  {
    unitRef: 'battlearmor:elemental-battle-armor-fire-[flamer]sqd5',
    unitName: 'Elemental Battle Armor (Fire) [Flamer](Sqd5)',
  },
  { unitRef: 'infantry:foot-platoon-rifle', unitName: 'Foot Platoon (Rifle)' },
];

export interface IMatchRosterSeatInput {
  readonly slotId: string;
  readonly unitRef: string;
  readonly pilotName: string;
  readonly gunnery: number;
  readonly piloting: number;
  /** A saved pilot; replaces the typed name and skills while set. */
  readonly savedPilot?: IPilot;
}

export interface IMatchRosterSeatRow extends IMatchRosterSeatInput {
  readonly side: BootstrapSide;
  readonly sideLabel: string;
  readonly seatNumber: number;
  readonly sideSeatIndex: number;
  readonly unitName: string;
  /** The pilot of this seat without the saved one. */
  readonly typed: Pick<
    IMatchRosterSeatInput,
    'pilotName' | 'gunnery' | 'piloting'
  >;
}

function sideForSeatSide(sideIndex: number): BootstrapSide {
  return sideIndex === 0 ? 'player' : 'opponent';
}

function defaultUnitRefForSide(side: BootstrapSide): string {
  return side === 'player' ? 'atlas-as7-d' : 'marauder-mad-3r';
}

/** Names every unit; a number follows only when its side has that design twice. */
function named(
  entries: readonly IMatchUnitBootstrapEntry[],
): readonly IMatchUnitBootstrapEntry[] {
  return entries.map((entry, index) => {
    const alike = (other: IMatchUnitBootstrapEntry): boolean =>
      other.side === entry.side && other.unitRef === entry.unitRef;
    const name = unitOptionByRef(entry.unitRef).unitName;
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

/** Every seat of the layout with its 'Mech and pilot; a seat without input gets the defaults. */
export function buildRosterSeatRows(
  layout: TeamLayout,
  inputs: Readonly<Record<string, Partial<IMatchRosterSeatInput>>> = {},
): readonly IMatchRosterSeatRow[] {
  const spec = seatLayoutSpec(layout);
  const sideCounts = new Map<BootstrapSide, number>();
  const rows: IMatchRosterSeatRow[] = [];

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
      const typed = {
        pilotName: input.pilotName ?? `${sideLabel} ${seatNumber} Pilot`,
        gunnery: input.gunnery ?? 4,
        piloting: input.piloting ?? 5,
      };
      rows.push({
        slotId,
        side,
        sideLabel,
        seatNumber,
        sideSeatIndex,
        unitRef: unitOption.unitRef,
        unitName: unitOption.unitName,
        savedPilot,
        typed,
        pilotName: savedPilot?.name ?? typed.pilotName,
        gunnery: savedPilot?.skills.gunnery ?? typed.gunnery,
        piloting: savedPilot?.skills.piloting ?? typed.piloting,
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
function seatPilotRef(row: IMatchRosterSeatRow): string {
  return (
    row.pilotName.trim().slice(0, 128) ||
    (row.savedPilot?.id ?? `${row.slotId}-pilot`)
  );
}

/** One unit per playing seat, as a create request and the server's default carry them. */
export function buildMatchRoster(
  layout: TeamLayout,
  inputs: Readonly<Record<string, Partial<IMatchRosterSeatInput>>>,
  mapRadius: number,
): readonly IMatchUnitBootstrapEntry[] {
  const entries = buildRosterSeatRows(layout, inputs).map((row) => ({
    unitId: `${row.side}-${row.sideSeatIndex}-${row.unitRef}`,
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
