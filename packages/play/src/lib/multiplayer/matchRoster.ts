import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import type { TeamLayout } from '@/types/multiplayer/Lobby';
import type { IUnitPick } from '@/types/multiplayer/UnitPick';
import type { IPilot } from '@/types/pilot';

import { buildSlotId, seatLayoutSpec } from '@/types/multiplayer/Lobby';
import { ALL_GAME_SIDES, isFreeForAll } from '@/utils/gameplay/battleSides';
import { freeForAllPlacements } from '@/utils/gameplay/freeForAllPlacement';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';
import { itemAt } from '@/utils/indexed';

type BootstrapSide = IMatchUnitBootstrapEntry['side'];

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
  /** The pilot of this seat without the saved one. */
  readonly typed: Pick<
    IMatchRosterSeatInput,
    'pilotName' | 'gunnery' | 'piloting'
  >;
}

function sideForSeatSide(sideIndex: number): BootstrapSide {
  return itemAt(ALL_GAME_SIDES, sideIndex);
}

function defaultUnitRefForSide(side: BootstrapSide): string {
  return side === 'player' ? 'atlas-as7-d' : 'marauder-mad-3r';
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

/** The pilot of a seat, with the seat's own name and skills where none are given. */
export function seatPilot(
  sideLabel: string,
  seatNumber: number,
  given: Partial<IMatchRosterSeatRow['typed']>,
): IMatchRosterSeatRow['typed'] {
  return {
    pilotName: given.pilotName ?? `${sideLabel} ${seatNumber} Pilot`,
    gunnery: given.gunnery ?? 4,
    piloting: given.piloting ?? 5,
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
    const seats = itemAt(spec.seats, sideIndex);
    for (let seatNumber = 1; seatNumber <= seats; seatNumber += 1) {
      const sideSeatIndex = (sideCounts.get(side) ?? 0) + 1;
      sideCounts.set(side, sideSeatIndex);
      const slotId = buildSlotId(sideLabel, seatNumber);
      const input = inputs[slotId] ?? {};
      const savedPilot = input.savedPilot;
      const typed = seatPilot(sideLabel, seatNumber, input);
      rows.push({
        slotId,
        side,
        sideLabel,
        seatNumber,
        sideSeatIndex,
        unitRef: input.unitRef ?? defaultUnitRefForSide(side),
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
 * saved pilot with a blank name sends its id.
 */
const pilotRefOf = (
  name: string,
  savedPilot: IPilot | undefined,
): string | undefined => name.trim().slice(0, 128) || savedPilot?.id;

/**
 * A unit and its pilot as a player asks for them in the lobby. A target the
 * pilot has sworn to hunt is left out: nobody knows the enemy yet.
 */
export function unitPick(
  unitRef: string,
  typed: IMatchRosterSeatRow['typed'],
  savedPilot?: IPilot,
): IUnitPick {
  const { designatedTargetId: _target, ...abilities } =
    savedPilotAbilities(savedPilot);
  return {
    unitRef,
    pilotRef: pilotRefOf(savedPilot?.name ?? typed.pilotName, savedPilot),
    gunnery: savedPilot?.skills.gunnery ?? typed.gunnery,
    piloting: savedPilot?.skills.piloting ?? typed.piloting,
    ...abilities,
  };
}

/**
 * One unit per playing seat, as a create request and the server's default
 * carry them. The server names them.
 */
export function buildMatchRoster(
  layout: TeamLayout,
  inputs: Readonly<Record<string, Partial<IMatchRosterSeatInput>>>,
  mapRadius: number,
): readonly IMatchUnitBootstrapEntry[] {
  const rows = buildRosterSeatRows(layout, inputs);
  const sides = rows.map(({ side }) => ({ side: side as GameSide }));
  // Three sides or more stand on a ring; two face each other.
  const ring = isFreeForAll(sides.map(({ side }) => side))
    ? freeForAllPlacements(sides, mapRadius)
    : null;
  return rows.map((row, index) => ({
    unitId: `${row.side}-${row.sideSeatIndex}-${row.unitRef}`,
    unitRef: row.unitRef,
    side: row.side,
    // A blank typed name sends the seat instead.
    pilotRef:
      pilotRefOf(row.pilotName, row.savedPilot) ?? `${row.slotId}-pilot`,
    gunnery: row.gunnery,
    piloting: row.piloting,
    ...savedPilotAbilities(row.savedPilot),
    startHex:
      ring?.[index]?.position ??
      startHexFor(row.side, row.sideSeatIndex, mapRadius),
  }));
}
