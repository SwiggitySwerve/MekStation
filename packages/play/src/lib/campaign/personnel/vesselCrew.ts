/**
 * The seats of a small craft: three pilots, a gunner for every six weapons,
 * and crew for some equipment. Each asks for its own trade, as in MekHQ
 * (`Person.canDrive` and `canGun`, Person.java:7103-7201 at e7adc2c), so the
 * trade says where somebody sits and their place in the list does not.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IVesselCrew } from '@/types/campaign/UnitCombatState';

import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

export type CrewTrades = Partial<
  Pick<ICampaignRosterEntry, 'primaryRole' | 'secondaryRole' | 'tradeSkills'>
>;

const SEAT_NAMES: Partial<Record<Role, string>> = {
  [Role.VESSEL_PILOT]: 'Pilot',
  [Role.VESSEL_GUNNER]: 'Gunner',
  [Role.VESSEL_CREW]: 'Crew',
};

/** The trade of every seat, the pilots' first. */
export const vesselSeats = ({ pilots, gunners, crew }: IVesselCrew): Role[] => [
  ...Array<Role>(pilots).fill(Role.VESSEL_PILOT),
  ...Array<Role>(gunners).fill(Role.VESSEL_GUNNER),
  ...Array<Role>(crew).fill(Role.VESSEL_CREW),
];

export const vesselSeatName = (trade: Role | undefined): string =>
  (trade && SEAT_NAMES[trade]) ?? 'Crew';

/**
 * Whom each of these people sits as, in their order: a free seat of their first
 * role, else of their second; undefined without one. Whoever leads the list
 * flies when no seat fits, as in saves older than trades. `free` is what is
 * left, pilots first.
 */
export function seatVessel(
  needs: IVesselCrew,
  people: readonly CrewTrades[],
): { readonly seats: readonly (Role | undefined)[]; readonly free: Role[] } {
  const free = vesselSeats(needs);
  const take = (trade: Role | undefined): Role | undefined => {
    const index = trade === undefined ? -1 : free.indexOf(trade);
    return index < 0 ? undefined : free.splice(index, 1)[0];
  };
  const seats = people.map(
    ({ primaryRole, secondaryRole }, place) =>
      take(primaryRole) ??
      take(secondaryRole) ??
      (place === 0 ? take(Role.VESSEL_PILOT) : undefined),
  );
  return { seats, free };
}
