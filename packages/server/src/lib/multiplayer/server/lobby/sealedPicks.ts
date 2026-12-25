/**
 * The units of a match with hidden information. Each player chooses their own
 * in the lobby. The server keeps the choice in `sealedPicks` and tells it to
 * nobody but the player who made it, not even to a host, until the launch
 * turns the choices into the units of the battle.
 */
import { randomInt } from 'node:crypto';

import type {
  IMatchMeta,
  IMatchUnitBootstrapEntry,
  ISealedPick,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { IIntent, IOwnPicks } from '@/types/multiplayer/Protocol';
import type { IUnitPick } from '@/types/multiplayer/UnitPick';

import { buildRosterSeatRows } from '@/lib/multiplayer/matchRoster';
import { calculateUnitStats } from '@/services/forces/ForceRepository.helpers';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { isCustomCombatReference } from '@/types/contracts/CustomCombatSnapshot';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';
import { nowIso } from '@/types/multiplayer/Protocol';
import {
  formatUnitReference,
  parseUnitReference,
  type UnitFamily,
} from '@/types/unit/UnitIndex';
import { logger } from '@/utils/logger';

import { concealedRoster } from '../concealedRoster';
import { admitMatchUnits, MatchUnitsRefusedError } from '../matchUnitAdmission';
import { awaitsLaunch } from './lobbyPresence';
import { LobbyRefusal } from './lobbyRefusal';

/** How many stock 'Mechs of about the wanted Battle Value a draw is from. */
const DRAWN_FROM = 20;

interface IValuedUnit {
  readonly unitRef: string;
  readonly family: UnitFamily;
  readonly bv: number;
}

/**
 * Whether the players choose their units in this lobby. One stored before they
 * did has its units already and keeps them.
 */
export function picksUnitsInLobby(meta: IMatchMeta): boolean {
  return (
    meta.config.fogOfWar === true &&
    meta.unitBootstrap === undefined &&
    awaitsLaunch(meta)
  );
}

/** Whether the host plays no side, and so may choose for the computer. */
const hostLeads = ({ seats = [], hostPlayerId }: IMatchMeta): boolean =>
  !seats.some(
    (seat) => isPlayingSeat(seat) && seat.occupant?.playerId === hostPlayerId,
  );

/**
 * The choice that counts for a seat as it is taken now: its player's own, or
 * for a computer seat the host's, as long as the host plays no side.
 */
function pickOf(meta: IMatchMeta, seat: IMatchSeat): IUnitPick | undefined {
  const { sealedPicks = [], hostPlayerId } = meta;
  if (seat.kind === 'ai')
    return hostLeads(meta)
      ? sealedPicks.find(
          ({ playerId, slotId }) =>
            slotId === seat.slotId && playerId === hostPlayerId,
        )?.unit
      : undefined;
  return sealedPicks.find(
    ({ playerId, slotId }) =>
      slotId === undefined && playerId === seat.occupant?.playerId,
  )?.unit;
}

/** The seats that have a unit. This much every member may know. */
export function pickedSlots(meta: IMatchMeta): string[] {
  return (meta.seats ?? [])
    .filter((seat) => pickOf(meta, seat) !== undefined)
    .map(({ slotId }) => slotId);
}

/** What `playerId` chose, for their connections alone. */
export function ownPicks(meta: IMatchMeta, playerId: string): IOwnPicks {
  const mine = (meta.sealedPicks ?? []).filter(
    (pick) => pick.playerId === playerId,
  );
  return {
    kind: 'OwnPicks',
    matchId: meta.matchId,
    ts: nowIso(),
    own: mine.find(({ slotId }) => slotId === undefined)?.unit,
    computers: Object.fromEntries(
      mine.flatMap(({ slotId, unit }) => (slotId ? [[slotId, unit]] : [])),
    ),
  };
}

/** Refuses Ready for a seat without a unit. */
export function assertUnitPicked(meta: IMatchMeta, slotId: string): void {
  if (picksUnitsInLobby(meta) && !pickedSlots(meta).includes(slotId))
    throw new LobbyRefusal('Choose your unit first.');
}

/** The stored choices with this one in place of the seat's earlier one. */
export function withPick(
  meta: IMatchMeta,
  playerId: string,
  { slotId, unit }: Extract<IIntent['intent'], { kind: 'PickUnit' }>,
): readonly ISealedPick[] {
  const seat = meta.seats?.find((each) => each.slotId === slotId);
  const isOwn = seat?.kind === 'human' && seat.occupant?.playerId === playerId;
  const isComputers =
    seat?.kind === 'ai' && playerId === meta.hostPlayerId && hostLeads(meta);
  if (!picksUnitsInLobby(meta) || (!isOwn && !isComputers))
    throw new LobbyRefusal('You cannot choose the unit of this seat.');
  const pick: ISealedPick = isOwn
    ? { playerId, unit }
    : { playerId, slotId, unit };
  const others = (meta.sealedPicks ?? []).filter(
    (each) => each.playerId !== playerId || each.slotId !== pick.slotId,
  );
  return [...others, pick];
}

/** Refuses a unit this battle cannot take, in words for its player. */
export async function assertPickAdmitted(
  { config }: IMatchMeta,
  { unitRef }: IUnitPick,
): Promise<void> {
  const { temperature, atmosphere } = config.environmentalConditions ?? {};
  try {
    await admitMatchUnits(
      [{ unitId: unitRef, unitRef, side: 'player' }],
      temperature,
      atmosphere,
    );
  } catch (error) {
    if (!(error instanceof MatchUnitsRefusedError)) throw error;
    throw new LobbyRefusal(error.message);
  }
}

/** Every stock unit with a Battle Value, in the families of `unitRefs`. */
async function stockUnits(
  unitRefs: readonly string[],
): Promise<readonly IValuedUnit[]> {
  const families = new Set(
    unitRefs.map((unitRef) => parseUnitReference(unitRef).family),
  ).add('battlemechs');
  const indexes = await Promise.all(
    Array.from(families, (family) =>
      getNodeCanonicalUnitService().getIndexWithBV({ family }),
    ),
  );
  return indexes
    .flat()
    .flatMap(({ id, family = 'battlemechs', bv }) =>
      bv === undefined
        ? []
        : [{ unitRef: formatUnitReference(id, family), family, bv }],
    );
}

/** The Battle Value of a saved design; none when it cannot be worked out. */
function savedDesignValue(unitRef: string): readonly number[] {
  try {
    const stats = calculateUnitStats(unitRef);
    return 'missingUnit' in stats ? [] : [stats.bv];
  } catch (error) {
    logger.warn(`[sealedPicks] '${unitRef}' has no Battle Value`, error);
    return [];
  }
}

/**
 * A stock 'Mech for a computer seat. Nobody chose it, so nobody knows it. It
 * is about as strong as the units it is measured by.
 */
function drawnUnit(
  units: readonly IValuedUnit[],
  measure: readonly string[],
): string {
  const values = [
    ...units
      .filter(({ unitRef }) => measure.includes(unitRef))
      .map(({ bv }) => bv),
    ...Array.from(new Set(measure))
      .filter(isCustomCombatReference)
      .flatMap(savedDesignValue),
  ];
  const wanted = values.reduce((sum, value) => sum + value, 0) / values.length;
  const miss = ({ bv }: IValuedUnit) => Math.abs(bv - wanted);
  const stock = units.filter(({ family }) => family === 'battlemechs');
  const near = values.length
    ? stock.sort((a, b) => miss(a) - miss(b)).slice(0, DRAWN_FROM)
    : stock;
  const drawn = near[randomInt(near.length)];
  if (!drawn) throw new Error('The unit catalog is empty');
  return drawn.unitRef;
}

/**
 * The units of the battle, one for each seat in seat order. A computer seat
 * nobody chose for is measured by its own teammates, so that its strength
 * tells their enemy nothing; alone on its side, by the other side.
 */
export async function launchedUnits(
  meta: IMatchMeta,
): Promise<readonly IMatchUnitBootstrapEntry[]> {
  const { layout = '1v1', seats = [], config } = meta;
  const rows = buildRosterSeatRows(layout).map((row) => {
    const seat = seats.find(({ slotId }) => slotId === row.slotId);
    return {
      row,
      isComputer: seat?.kind === 'ai',
      pick: seat && pickOf(meta, seat),
    };
  });
  const missing = rows.find(({ isComputer, pick }) => !isComputer && !pick);
  if (missing)
    throw new LobbyRefusal(
      `${missing.row.sideLabel} ${missing.row.seatNumber} has no unit yet.`,
    );
  const chosenOn = (isMeasured: (side: string) => boolean) =>
    rows.flatMap(({ row, pick }) =>
      pick && isMeasured(row.side) ? [pick.unitRef] : [],
    );
  const units = rows.some(({ pick }) => !pick)
    ? await stockUnits(chosenOn(() => true))
    : [];
  const entries = rows.map(({ row, pick }): IMatchUnitBootstrapEntry => {
    const mates = chosenOn((side) => side === row.side);
    return {
      unitId: row.slotId,
      side: row.side,
      pilotRef: row.pilotName,
      gunnery: row.gunnery,
      piloting: row.piloting,
      ...(pick ?? {
        unitRef: drawnUnit(
          units,
          mates.length > 0 ? mates : chosenOn(() => true),
        ),
      }),
    };
  });
  const { temperature, atmosphere } = config.environmentalConditions ?? {};
  try {
    return concealedRoster(
      await admitMatchUnits(entries, temperature, atmosphere),
    );
  } catch (error) {
    if (!(error instanceof MatchUnitsRefusedError)) throw error;
    // A saved design was changed or deleted since. Everybody may learn whose
    // seat it is, and nothing of the design.
    const refused = rows.find(
      ({ row }) => row.slotId === error.units[0]?.unitId,
    );
    throw new LobbyRefusal(
      `The unit of ${refused?.row.sideLabel} ${refused?.row.seatNumber} can no longer be used. That player must choose another one.`,
    );
  }
}
