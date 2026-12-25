/** Native multi-crew identity; MM 48fcb2f64 CrewType.java:51-55,79-81. */
export const MECH_CREW_TYPES = Object.freeze([
  'TRIPOD',
  'SUPERHEAVY_TRIPOD',
  'QUADVEE',
  'DUAL',
  'COMMAND_CONSOLE',
] as const);
export type MechCrewType = (typeof MECH_CREW_TYPES)[number];
export const MECH_CREW_ROLES = Object.freeze({
  Pilot: 'Pilot',
  Gunner: 'Gunner',
  TechOfficer: 'Tech Officer',
  Commander: 'Commander',
} as const);
/** One value for each seat of a crew, in the order of `getMechCrewRoles`. */
export type PerCrewSeat<T> = readonly T[];
/** What a seat's occupant can do in a battle. */
export type CrewSeatStatus = 'active' | 'unconscious' | 'dead';
/** The skills of a seat's occupant. */
export interface ICrewSeatSkills {
  readonly gunnery: number;
  readonly piloting: number;
}
export type MechCrewRole =
  (typeof MECH_CREW_ROLES)[keyof typeof MECH_CREW_ROLES];

const { Pilot, Gunner, TechOfficer, Commander } = MECH_CREW_ROLES;
const roles: Readonly<Record<MechCrewType, readonly MechCrewRole[]>> = {
  TRIPOD: Object.freeze([Pilot, Gunner]),
  SUPERHEAVY_TRIPOD: Object.freeze([Pilot, Gunner, TechOfficer]),
  QUADVEE: Object.freeze([Pilot, Gunner]),
  DUAL: Object.freeze([Pilot, Gunner]),
  COMMAND_CONSOLE: Object.freeze([Pilot, Commander]),
};

/** Ordered native slots; no person assignment or cockpit/tonnage inference. */
export function getMechCrewRoles(type: MechCrewType): readonly MechCrewRole[] {
  return roles[type];
}
