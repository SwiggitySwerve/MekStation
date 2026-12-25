/**
 * Which trade a unit needs, and whether a person has it: their first or
 * second role, as in MekHQ (`Person.canDrive` and `canGun`,
 * campaign/personnel/Person.java:7103-7201 at e7adc2c). Skills are not
 * checked, because this campaign keeps one gunnery and one piloting value for
 * every trade. Every seat of a unit asks for the same trade, except in a small
 * craft (`seatTrade` in `vehicleCrew.ts`). A larger vessel has one seat, its
 * pilot's.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import {
  CampaignPersonnelRole as Role,
  isCombatRole,
} from '@/types/campaign/enums/CampaignPersonnelRole';

/** Saves older than roles have neither. */
type Trades = Partial<
  Pick<ICampaignRosterEntry, 'primaryRole' | 'secondaryRole'>
>;

/** What a seat asks for: one trade, or any of several. */
export type SeatTrade = Role | readonly Role[];

const tradeList = (trade: SeatTrade): readonly Role[] =>
  typeof trade === 'string' ? [trade] : trade;

/** "Vessel Pilot or Vessel Gunner". */
export const tradeWords = (trade: SeatTrade): string =>
  tradeList(trade).join(' or ');

const letters = (value: unknown): string =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** Trades that follow from the unit type alone; spellings of files and saves. */
const TRADE_OF_KIND: Readonly<Record<string, Role>> = {
  battlemech: Role.PILOT,
  omnimech: Role.PILOT,
  industrialmech: Role.PILOT,
  mech: Role.PILOT,
  vtol: Role.VEHICLE_CREW_VTOL,
  infantry: Role.SOLDIER,
  battlearmor: Role.BATTLE_ARMOUR,
  protomech: Role.PROTOMEK_PILOT,
  aerospace: Role.AEROSPACE_PILOT,
  aerospacefighter: Role.AEROSPACE_PILOT,
  conventionalfighter: Role.CONVENTIONAL_AIRCRAFT_PILOT,
  smallcraft: Role.VESSEL_PILOT,
  dropship: Role.VESSEL_PILOT,
  jumpship: Role.VESSEL_PILOT,
  warship: Role.VESSEL_PILOT,
  spacestation: Role.VESSEL_PILOT,
};

/** Vehicles that are not driven on the ground. */
const TRADE_OF_MOTION: Readonly<Record<string, Role>> = {
  vtol: Role.VEHICLE_CREW_VTOL,
  naval: Role.VEHICLE_CREW_NAVAL,
  hydrofoil: Role.VEHICLE_CREW_NAVAL,
  submarine: Role.VEHICLE_CREW_NAVAL,
  // A fixed-wing support vehicle is a ConvFighter (MegaMek FixedWingSupport).
  aerodyne: Role.CONVENTIONAL_AIRCRAFT_PILOT,
};

/** The trade a unit file or saved design asks for; undefined when unknown. */
export function crewTradeOf(design: unknown): Role | undefined {
  if (!design || typeof design !== 'object') return undefined;
  const { unitType, type, configuration, motionType } = design as Readonly<
    Record<string, unknown>
  >;
  const kind = letters(unitType ?? type);
  if (kind === 'vehicle' || kind === 'supportvehicle')
    return TRADE_OF_MOTION[letters(motionType)] ?? Role.VEHICLE_DRIVER;
  const trade = TRADE_OF_KIND[kind];
  return trade === Role.PILOT && letters(configuration) === 'lam'
    ? Role.LAM_PILOT
    : trade;
}

/** People of saves older than roles are 'Mech pilots. */
const primaryTrade = ({ primaryRole }: Trades): Role =>
  primaryRole ?? Role.PILOT;

/**
 * Whether the person may take a seat that asks for `trade`. A unit whose
 * trade is not known takes anyone of a combat trade.
 */
export function hasCrewTrade(
  person: Trades,
  trade: SeatTrade | undefined,
): boolean {
  const own = [primaryTrade(person), person.secondaryRole];
  return own.some((role) =>
    role !== undefined && trade
      ? tradeList(trade).includes(role)
      : role !== undefined && isCombatRole(role),
  );
}

/**
 * Campaigns made before trades were checked called every crew a "Pilot". Such
 * a person gets the trade of the seat they hold when neither role fits it.
 * A seat stands for the whole crew, so this is the trade of its first member.
 * The same list comes back when nobody changes.
 */
export function withSeatTrades<
  U extends { readonly unitId: string; readonly pilotId?: string },
  P extends Trades & { readonly pilotId: string },
>(
  units: readonly U[],
  pilots: readonly P[],
  tradeOf: (unit: U) => Role | undefined,
): readonly P[] {
  const next = pilots.map((pilot) => {
    if (primaryTrade(pilot) !== Role.PILOT) return pilot;
    const unit = units.find((entry) => entry.pilotId === pilot.pilotId);
    const trade = unit && tradeOf(unit);
    return trade && !hasCrewTrade(pilot, trade)
      ? { ...pilot, primaryRole: trade }
      : pilot;
  });
  return next.some((pilot, index) => pilot !== pilots[index]) ? next : pilots;
}

/** Why the person cannot take the unit, or null when their trade fits. */
export function crewTradeRefusal(
  person: Trades & { readonly pilotName: string },
  unitName: string,
  trade: SeatTrade | undefined,
): string | null {
  if (hasCrewTrade(person, trade)) return null;
  const needs = trade
    ? `the trade ${tradeWords(trade)}`
    : 'someone of a combat trade';
  return `${person.pilotName}'s trade is ${primaryTrade(person)}. ${unitName} needs ${needs}.`;
}

/** One line for the units a person cannot take, or null when there are none. */
export function otherUnitsNote(
  person: Trades & { readonly pilotName: string },
  units: readonly { readonly unitName: string; readonly trade?: SeatTrade }[],
): string | null {
  const others = units
    .filter(({ trade }) => !hasCrewTrade(person, trade))
    .map(
      ({ unitName, trade }) =>
        `${unitName} (${trade ? tradeWords(trade) : 'a combat trade'})`,
    );
  return others.length > 0
    ? `${person.pilotName}'s trade is ${primaryTrade(person)}. Units that need another trade: ${others.join(', ')}.`
    : null;
}

/**
 * One line for the free people a unit's seat list leaves out, or null when
 * there are none. Doctors, technicians and the like are not mentioned.
 */
export function otherTradesNote(
  people: readonly (Trades & { readonly pilotName: string })[],
  unitName: string,
  trade: SeatTrade | undefined,
): string | null {
  const others = people
    .filter((p) => !hasCrewTrade(p, trade) && hasCrewTrade(p, undefined))
    .map((p) => `${p.pilotName} (${primaryTrade(p)})`);
  return trade && others.length > 0
    ? `${unitName} needs the trade ${tradeWords(trade)}. Free, but of another trade: ${others.join(', ')}.`
    : null;
}
