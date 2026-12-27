/** One record sheet input for each of the six families. */

import type { IAerospaceRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';
import type { IBattleArmorRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';
import type { IInfantryRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';
import type { IProtoMechRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';
import type { IVehicleRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';

const commonUnit = {
  id: 'fixture',
  name: 'Fixture Unit',
  chassis: 'Fixture',
  model: 'FX-1',
  tonnage: 50,
  techBase: 'Inner Sphere',
  rulesLevel: 'Standard',
  era: '3025',
  battleValue: 1000,
  cost: 2500000,
};

export const mechUnit = {
  ...commonUnit,
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  model: 'AS7-D',
  tonnage: 100,
  configuration: 'Biped',
  engine: {
    type: 'Fusion',
    rating: 300,
  },
  gyro: {
    type: 'Standard',
  },
  structure: {
    type: 'Standard',
  },
  armor: {
    type: 'Standard',
    allocation: {
      head: 9,
      centerTorso: 32,
      centerTorsoRear: 14,
      leftTorso: 32,
      leftTorsoRear: 10,
      rightTorso: 32,
      rightTorsoRear: 10,
      leftArm: 34,
      rightArm: 34,
      leftLeg: 41,
      rightLeg: 41,
    },
  },
  heatSinks: {
    type: 'Single',
    count: 20,
  },
  movement: {
    walkMP: 3,
    runMP: 5,
    jumpMP: 0,
  },
  equipment: [],
  battleValue: 1897,
  cost: 9626000,
};

export const vehicleUnit = {
  ...commonUnit,
  type: 'vehicle',
  chassis: 'Vedette',
  model: 'Medium Tank',
  motionType: 'Tracked',
  turretConfig: 'Single',
  cruiseMP: 4,
  flankMP: 6,
  armorType: 'Standard',
  armorAllocation: {
    Front: { current: 40, maximum: 40 },
    'Left Side': { current: 30, maximum: 30 },
    'Right Side': { current: 30, maximum: 30 },
    Rear: { current: 24, maximum: 24 },
    Turret: { current: 36, maximum: 36 },
  },
  crew: [
    { role: 'driver', gunnery: 5, piloting: 4 },
    { role: 'gunner', gunnery: 4, piloting: 5 },
    { role: 'commander', gunnery: 4, piloting: 4 },
  ],
  equipment: [
    {
      id: 'ac5',
      name: 'AC/5',
      location: 'Turret',
      heat: 1,
      damage: 5,
      ranges: { minimum: 0, short: 6, medium: 12, long: 18 },
      isWeapon: true,
    },
    {
      id: 'mg',
      name: 'Machine Gun',
      location: 'Front',
      heat: 0,
      damage: 2,
      ranges: { minimum: 0, short: 1, medium: 2, long: 3 },
      isWeapon: true,
    },
  ],
  barRating: 8,
} satisfies IVehicleRecordSheetUnitInput;

export const aerospaceUnit = {
  ...commonUnit,
  type: 'aerospace',
  chassis: 'Shilone',
  model: 'SL-17',
  structuralIntegrity: 8,
  fuelPoints: 400,
  safeThrust: 6,
  maxThrust: 9,
  heatSinks: { type: 'Double', count: 10 },
  armorType: 'Ferro-Aluminum',
  armorArcs: {
    Nose: { current: 30, maximum: 30 },
    'Left Wing': { current: 24, maximum: 24 },
    'Right Wing': { current: 24, maximum: 24 },
    Aft: { current: 18, maximum: 18 },
  },
  equipment: [
    {
      id: 'large-laser',
      name: 'Large Laser',
      location: 'Nose',
      heat: 8,
      damage: 8,
      ranges: { minimum: 0, short: 5, medium: 10, long: 15 },
      isWeapon: true,
    },
  ],
  bombBaySlots: 2,
  pilot: { name: 'Lt. Rios', gunnery: 3, piloting: 4, wounds: 0, edge: 1 },
} satisfies IAerospaceRecordSheetUnitInput;

export const battleArmorUnit = {
  ...commonUnit,
  type: 'battlearmor',
  chassis: 'Elemental',
  model: 'Point',
  squadSize: 5,
  troopers: Array.from({ length: 5 }, (_, index) => ({
    index: index + 1,
    armorPips: 10,
    maximumArmorPips: 10,
    modularWeapon: 'Small Laser',
    apWeapon: 'SMG',
    gunnery: 4,
    antiMech: 5,
  })),
  manipulators: { left: 'Battle Claw', right: 'Manipulator' },
  walkMP: 1,
  jumpMP: 3,
  umuMP: 0,
  vtolMP: 0,
} satisfies IBattleArmorRecordSheetUnitInput;

export const infantryUnit = {
  ...commonUnit,
  type: 'infantry',
  chassis: 'Rifle Platoon',
  model: 'Marine Jump',
  platoonComposition: { squads: 7, troopersPerSquad: 4 },
  infantryMotive: 'Jump',
  armorKit: 'Flak',
  primaryWeaponId: 'inf-rifle',
  secondaryWeaponId: 'inf-srm2',
  secondaryWeaponCount: 7,
  fieldGun: {
    weaponId: 'ac5',
    ammoRounds: 20,
    crewCount: 3,
  },
  hasAntiMechTraining: true,
  specialization: 'marine',
  gunnery: 4,
  antiMech: 5,
} satisfies IInfantryRecordSheetUnitInput;

function protoArmor(current: number, maximum: number) {
  return {
    Head: { current, maximum },
    Torso: { current, maximum },
    'Left Arm': { current, maximum },
    'Right Arm': { current, maximum },
    Legs: { current, maximum },
    'Main Gun': { current, maximum },
  };
}

export const protoMechUnit = {
  ...commonUnit,
  type: 'protomech',
  chassis: 'Roc',
  model: 'Point',
  pointSize: 5,
  protos: Array.from({ length: 5 }, (_, index) => ({
    index: index + 1,
    armorByLocation: protoArmor(6, 6),
  })),
  mainGun: 'ER Medium Laser',
  mainGunAmmo: 12,
  hasUMU: true,
  isGlider: false,
  walkMP: 5,
  jumpMP: 0,
  equipment: [
    {
      id: 'er-ml',
      name: 'ER Medium Laser',
      location: 'Main Gun',
      heat: 5,
      damage: 7,
      ranges: { minimum: 0, short: 5, medium: 10, long: 15 },
      isWeapon: true,
    },
  ],
  pilot: { name: 'Point Commander', gunnery: 4, piloting: 5, wounds: 0 },
} satisfies IProtoMechRecordSheetUnitInput;
