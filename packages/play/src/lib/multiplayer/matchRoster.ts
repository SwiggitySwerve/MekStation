import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';
import type { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import type { TeamLayout } from '@/types/multiplayer/Lobby';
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
 * saved pilot with a blank name sends its id; a blank typed name, a seat id.
 */
function seatPilotRef(row: IMatchRosterSeatRow): string {
  return (
    row.pilotName.trim().slice(0, 128) ||
    (row.savedPilot?.id ?? `${row.slotId}-pilot`)
  );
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
    pilotRef: seatPilotRef(row),
    gunnery: row.gunnery,
    piloting: row.piloting,
    ...savedPilotAbilities(row.savedPilot),
    startHex:
      ring?.[index]?.position ??
      startHexFor(row.side, row.sideSeatIndex, mapRadius),
  }));
}
