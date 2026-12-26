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
 * The player's own choices by the seat they count for now: each for the seat
 * it was made for, and one whose seat the player has left for a seat of
 * theirs that has none.
 */
function picksBySeat(
  { seats = [], sealedPicks = [] }: IMatchMeta,
  playerId: string,
): ReadonlyMap<string, ISealedPick> {
  const slots = seats
    .filter(
      ({ kind, occupant }) =>
        kind === 'human' && occupant?.playerId === playerId,
    )
    .map(({ slotId }) => slotId);
  const own = sealedPicks.filter(
    (pick) => pick.playerId === playerId && pick.slotId === undefined,
  );
  const spare = own.filter(
    ({ ownSlotId }) => ownSlotId === undefined || !slots.includes(ownSlotId),
  );
  return new Map(
    slots.flatMap((slotId) => {
      const pick =
        own.find(({ ownSlotId }) => ownSlotId === slotId) ?? spare.shift();
      return pick ? [[slotId, pick] as const] : [];
    }),
  );
}

/**
 * The choice that counts for a seat as it is taken now: its player's own, or
 * for a computer seat the host's, as long as the host plays no side.
 */
function sealedPickOf(
  meta: IMatchMeta,
  { kind, occupant, slotId }: IMatchSeat,
): ISealedPick | undefined {
  if (occupant) return picksBySeat(meta, occupant.playerId).get(slotId);
  return kind === 'ai' && hostLeads(meta)
    ? meta.sealedPicks?.find(
        (pick) => pick.slotId === slotId && pick.playerId === meta.hostPlayerId,
      )
    : undefined;
}

/**
 * The stored choices, each with the seat it counts for now. Stored with every
 * change of the lobby: a choice handed to another seat stays there, so a later
 * change cannot give a seat that is ready another unit.
 */
export function settledPicks(meta: IMatchMeta): IMatchMeta['sealedPicks'] {
  const slotOf = new Map(
    (meta.seats ?? []).flatMap((seat) => {
      const pick = seat.occupant && sealedPickOf(meta, seat);
      return pick ? [[pick, seat.slotId] as const] : [];
    }),
  );
  return meta.sealedPicks?.map((pick) => {
    const ownSlotId = slotOf.get(pick);
    return ownSlotId === undefined ? pick : { ...pick, ownSlotId };
  });
}

/** What `playerId` chose, for their connections alone. */
export function ownPicks(meta: IMatchMeta, playerId: string): IOwnPicks {
  return {
    kind: 'OwnPicks',
    matchId: meta.matchId,
    ts: nowIso(),
    units: Object.fromEntries(
      (meta.seats ?? []).flatMap((seat) => {
        const pick = sealedPickOf(meta, seat);
        return pick?.playerId === playerId ? [[seat.slotId, pick.unit]] : [];
      }),
    ),
  };
}

/** Refuses Ready for a seat without a unit. */
export function assertUnitPicked(meta: IMatchMeta, slotId: string): void {
  const seat = meta.seats?.find((each) => each.slotId === slotId);
  if (picksUnitsInLobby(meta) && !(seat && sealedPickOf(meta, seat)))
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
  if (!seat || !picksUnitsInLobby(meta) || (!isOwn && !isComputers))
    throw new LobbyRefusal('You cannot choose the unit of this seat.');
  const earlier = sealedPickOf(meta, seat);
  return [
    ...(meta.sealedPicks ?? []).filter((each) => each !== earlier),
    { playerId, ...(isOwn ? { ownSlotId: slotId } : { slotId }), unit },
  ];
}

/** Refuses a unit this battle cannot take, in words for its player. */
export async function assertPickAdmitted(
  { config }: IMatchMeta,
  { unitRef }: IUnitPick,
): Promise<void> {
  try {
    await admitMatchUnits(
      [{ unitId: unitRef, unitRef, side: 'player' }],
      config.environmentalConditions,
      { secret: true },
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
  } catch {
    // Not which one: the host may play against it and can read the log.
    logger.warn('[sealedPicks] a saved design has no Battle Value');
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
      pick: seat && sealedPickOf(meta, seat)?.unit,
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
  try {
    return concealedRoster(
      await admitMatchUnits(entries, config.environmentalConditions, {
        secret: true,
      }),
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
