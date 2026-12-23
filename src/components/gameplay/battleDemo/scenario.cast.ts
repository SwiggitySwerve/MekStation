/**
 * Switchback Pass cast: original callsigns, mech profiles and the handful of
 * weapon systems the scripted demo fires. Names identify the catalog entries for this
 * lesson. The cast and starting state never feed live combat.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import { WeightClass } from '@/types/enums/WeightClass';
import {
  GameSide,
  type ChassisArchetype,
  type IHexCoordinate,
} from '@/types/gameplay';

/** Front-facing locations the demo tracks; rear arcs are never scripted. */
export const DEMO_LOCATIONS = [
  'head',
  'center_torso',
  'left_torso',
  'right_torso',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
] as const;
export type DemoLocation = (typeof DEMO_LOCATIONS)[number];
export type DemoLocationValues = Readonly<Record<DemoLocation, number>>;

export enum DemoWeapon {
  SmallLaser = 'Small Laser',
  MediumLaser = 'Medium Laser',
  LargeLaser = 'Large Laser',
  PPC = 'PPC',
  MachineGun = 'Machine Gun',
  AC5 = 'AC/5',
  AC10 = 'AC/10',
  AC20 = 'AC/20',
  LRM10 = 'LRM 10',
  LRM15 = 'LRM 15',
  SRM4 = 'SRM 4',
}

export interface IDemoWeaponSpec {
  readonly name: DemoWeapon;
  /** Damage per hit, or per missile for racks. */
  readonly damage: number;
  readonly heat: number;
  /** Missile rack size; absent for single-shot weapons. */
  readonly rack?: number;
  readonly usesAmmo: boolean;
  /** Range brackets in hexes from the equipment catalog. Minimum range only
   * adds to the target number, which the script supplies. */
  readonly range: {
    readonly minimum: number;
    readonly short: number;
    readonly medium: number;
    readonly long: number;
  };
}

export interface IDemoProfile {
  readonly id: string;
  /** Gallery stand-in for this fictional unit. Never used for identity or combat. */
  readonly boardReference: string;
  readonly callsign: string;
  readonly designation: string;
  readonly side: GameSide;
  readonly weightClass: WeightClass;
  readonly archetype: ChassisArchetype;
  readonly heatSinks: number;
  readonly tonnage: number;
  readonly pilotSpas?: readonly string[];
  readonly jumpJets: boolean;
  readonly weapons: readonly DemoWeapon[];
  readonly armor: DemoLocationValues;
  readonly structure: DemoLocationValues;
  readonly start: IHexCoordinate;
}

function values(
  head: number,
  ct: number,
  side: number,
  arm: number,
  leg: number,
): DemoLocationValues {
  return {
    head,
    center_torso: ct,
    left_torso: side,
    right_torso: side,
    left_arm: arm,
    right_arm: arm,
    left_leg: leg,
    right_leg: leg,
  };
}

// Friendly lance (Player side, west bank).

/** 50 t jump-capable skirmisher: the lesson's lead. */
export const LANTERN: IDemoProfile = {
  id: 'demo-lantern',
  boardReference: 'uziel-uzl-2s',
  callsign: 'Lantern',
  tonnage: 50,
  designation: 'LN-5',
  side: GameSide.Player,
  weightClass: WeightClass.MEDIUM,
  archetype: 'humanoid',
  heatSinks: 10,
  jumpJets: true,
  weapons: [DemoWeapon.MediumLaser, DemoWeapon.PPC],
  armor: values(9, 22, 16, 14, 18),
  structure: values(3, 16, 12, 8, 12),
  start: { q: -4, r: 2 },
};

/** 25 t quad scout running the creek bank. */
export const WICKER: IDemoProfile = {
  id: 'demo-wicker',
  boardReference: 'bishamon-bsn-3k',
  callsign: 'Wicker',
  tonnage: 25,
  designation: 'WK-2',
  side: GameSide.Player,
  weightClass: WeightClass.LIGHT,
  archetype: 'quad',
  heatSinks: 10,
  jumpJets: false,
  weapons: [DemoWeapon.MediumLaser, DemoWeapon.MachineGun],
  armor: values(6, 10, 8, 8, 8),
  structure: values(3, 8, 6, 6, 6),
  start: { q: -4, r: 4 },
};

/** 65 t missile boat holding the west woods. */
export const CINDER: IDemoProfile = {
  id: 'demo-cinder',
  boardReference: 'catapult-cplt-c1',
  callsign: 'Cinder',
  tonnage: 65,
  designation: 'CN-6',
  side: GameSide.Player,
  weightClass: WeightClass.HEAVY,
  archetype: 'humanoid',
  heatSinks: 12,
  jumpJets: false,
  weapons: [DemoWeapon.LRM15, DemoWeapon.LargeLaser],
  armor: values(9, 30, 22, 20, 28),
  structure: values(3, 21, 15, 10, 15),
  start: { q: -5, r: 0 },
};

/** 55 t land-air frame climbing the switchback road. */
export const HALYARD: IDemoProfile = {
  id: 'demo-halyard',
  boardReference: 'cyllaros-unknown',
  callsign: 'Halyard',
  tonnage: 55,
  designation: 'HY-3',
  side: GameSide.Player,
  weightClass: WeightClass.MEDIUM,
  archetype: 'lam',
  heatSinks: 10,
  jumpJets: true,
  weapons: [DemoWeapon.AC10, DemoWeapon.SmallLaser],
  armor: values(9, 24, 18, 16, 20),
  structure: values(3, 18, 13, 9, 13),
  start: { q: -2, r: -3 },
};

// Opposing lance (Opponent side, east bank).

/** 30 t raider with an autocannon and a missile rack. */
export const BRAMBLE: IDemoProfile = {
  id: 'demo-bramble',
  boardReference: 'urbanmech-um-r60',
  callsign: 'Bramble',
  tonnage: 30,
  pilotSpas: ['street_fighter'],
  designation: 'BR-1',
  side: GameSide.Opponent,
  weightClass: WeightClass.LIGHT,
  archetype: 'humanoid',
  heatSinks: 10,
  jumpJets: false,
  weapons: [DemoWeapon.AC5, DemoWeapon.LRM10],
  armor: values(6, 13, 10, 6, 10),
  structure: values(3, 10, 7, 5, 7),
  start: { q: 4, r: -1 },
};

/** 80 t assault anchoring the east knoll. */
export const GRAVEL: IDemoProfile = {
  id: 'demo-gravel',
  boardReference: 'victor-vtr-9b',
  callsign: 'Gravel',
  tonnage: 80,
  designation: 'GV-8',
  side: GameSide.Opponent,
  weightClass: WeightClass.ASSAULT,
  archetype: 'humanoid',
  heatSinks: 14,
  jumpJets: false,
  weapons: [DemoWeapon.AC20, DemoWeapon.SRM4, DemoWeapon.MediumLaser],
  armor: values(9, 36, 26, 26, 34),
  structure: values(3, 25, 17, 13, 17),
  start: { q: 3, r: 0 },
};

/** 45 t line mech holding the ridge crest. */
export const SORREL: IDemoProfile = {
  id: 'demo-sorrel',
  boardReference: 'beowulf-beo-12',
  callsign: 'Sorrel',
  tonnage: 45,
  designation: 'SR-4',
  side: GameSide.Opponent,
  weightClass: WeightClass.MEDIUM,
  archetype: 'humanoid',
  heatSinks: 10,
  jumpJets: false,
  weapons: [DemoWeapon.LargeLaser, DemoWeapon.SRM4],
  armor: values(9, 18, 12, 10, 14),
  structure: values(3, 14, 11, 7, 11),
  start: { q: 3, r: -5 },
};

/** 20 t quad harrier darting through the center lane. */
export const THISTLE: IDemoProfile = {
  id: 'demo-thistle',
  boardReference: 'scorpion-scp-1n',
  callsign: 'Thistle',
  tonnage: 20,
  designation: 'TH-2',
  side: GameSide.Opponent,
  weightClass: WeightClass.LIGHT,
  archetype: 'quad',
  heatSinks: 10,
  jumpJets: false,
  weapons: [DemoWeapon.MachineGun, DemoWeapon.SmallLaser],
  armor: values(6, 8, 6, 6, 6),
  structure: values(3, 6, 5, 4, 4),
  start: { q: 5, r: -3 },
};

/** Friendly first, then opposing, pairing each side's units by slot. */
export function demoCast(teamSize: 1 | 2 | 4): readonly IDemoProfile[] {
  const friendly = [LANTERN, WICKER, CINDER, HALYARD].slice(0, teamSize);
  const opposing = [BRAMBLE, GRAVEL, SORREL, THISTLE].slice(0, teamSize);
  return [...friendly, ...opposing];
}
