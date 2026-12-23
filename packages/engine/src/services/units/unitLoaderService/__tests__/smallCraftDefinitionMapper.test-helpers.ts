import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';
import { loadUnitDefinition } from '../loadUnitDefinition';

const QUARTERS = [
  '2ndclassquarters:0.0:0:-1::-1:0',
  'crewquarters:0.0:0:-1::-1:0',
  '1stclassquarters:0.0:0:-1::-1:0',
];

const fixtures = [
  {
    armor: {
      byArc: { AFT: 56, LEFT_SIDE: 73, NOSE: 86, RIGHT_SIDE: 73 },
      type: 'AEROSPACE',
    },
    cargoCapacity: 4.5,
    chassis: 'Dragonstar Assault Transport',
    cockpit: 'STANDARD',
    crew: 22,
    engine: { type: 'ICE' },
    equipment: [
      { id: 'islargepulselaser', location: 'NOSE', name: 'ISLargePulseLaser' },
      { id: 'isermediumlaser', location: 'NOSE', name: 'ISERMediumLaser' },
      {
        id: 'ismediumpulselaser',
        location: 'LEFT_SIDE',
        name: 'ISMediumPulseLaser',
      },
      {
        id: 'ismediumpulselaser',
        location: 'RIGHT_SIDE',
        name: 'ISMediumPulseLaser',
      },
      { id: 'isermediumlaser', location: 'AFT', name: 'ISERMediumLaser' },
      { id: 'isermediumlaser', location: 'AFT', name: 'ISERMediumLaser' },
    ],
    era: 'CLAN_INVASION',
    escapePods: 0,
    fuel: 480,
    heatSinks: { count: 20, type: 'SINGLE' },
    id: 'dragonstar-assault-transport-3060',
    lifeBoats: 0,
    model: '(3060)',
    motionType: 'SPHEROID',
    movement: { maxThrust: 8, safeThrust: 5 },
    mulId: 7766,
    passengers: 0,
    role: 'None',
    rulesLevel: 'STANDARD',
    source: 'HB:HK',
    structuralIntegrity: 6,
    subType: 'SmallCraft',
    techBase: 'INNER_SPHERE',
    tonnage: 150,
    transporters: [
      'battlearmorbay:3.0:2:1::-1:0',
      ...QUARTERS,
      'steeragequarters:20.0:0:-1::-1:0',
      'cargobay:4.5:0:6::-1:0',
    ],
    unitType: 'Small Craft',
    weightClass: 'SMALL_CRAFT',
    year: 3060,
  },
  {
    armor: {
      byArc: { AFT: 101, LEFT_SIDE: 162, NOSE: 183, RIGHT_SIDE: 162 },
      type: 'AEROSPACE',
    },
    cargoCapacity: 0.0,
    chassis: 'Aquarius Escort',
    cockpit: 'STANDARD',
    crew: 6,
    engine: { type: 'ICE' },
    equipment: [
      { id: 'large-laser', location: 'NOSE', name: 'Large Laser' },
      { id: 'large-laser', location: 'NOSE', name: 'Large Laser' },
      { id: 'lrm-10', location: 'LEFT_SIDE', name: 'LRM 10' },
      { id: 'is-ammo-lrm-10', location: 'LEFT_SIDE', name: 'IS Ammo LRM-10' },
      { id: 'srm-6', location: 'LEFT_SIDE', name: 'SRM 6' },
      { id: 'is-ammo-srm-6', location: 'LEFT_SIDE', name: 'IS Ammo SRM-6' },
      { id: 'r-medium-laser', location: 'LEFT_SIDE', name: '(R) Medium Laser' },
      { id: 'lrm-10', location: 'RIGHT_SIDE', name: 'LRM 10' },
      { id: 'is-ammo-lrm-10', location: 'RIGHT_SIDE', name: 'IS Ammo LRM-10' },
      { id: 'srm-6', location: 'RIGHT_SIDE', name: 'SRM 6' },
      { id: 'is-ammo-srm-6', location: 'RIGHT_SIDE', name: 'IS Ammo SRM-6' },
      {
        id: 'r-medium-laser',
        location: 'RIGHT_SIDE',
        name: '(R) Medium Laser',
      },
      { id: 'medium-laser', location: 'AFT', name: 'Medium Laser' },
      { id: 'medium-laser', location: 'AFT', name: 'Medium Laser' },
    ],
    era: 'AGE_OF_WAR',
    escapePods: 0,
    fuel: 480,
    heatSinks: { count: 32, type: 'SINGLE' },
    id: 'aquarius-escort',
    lifeBoats: 0,
    model: '',
    motionType: 'AERODYNE',
    movement: { maxThrust: 6, safeThrust: 4 },
    mulId: 3709,
    passengers: 0,
    role: 'None',
    rulesLevel: 'STANDARD',
    source: 'TR:3075',
    structuralIntegrity: 8,
    subType: 'SmallCraft',
    techBase: 'INNER_SPHERE',
    tonnage: 200,
    transporters: [...QUARTERS, 'steeragequarters:30.0:0:-1::-1:0'],
    unitType: 'Small Craft',
    weightClass: 'SMALL_CRAFT',
    year: 2515,
  },
  {
    armor: {
      byArc: { AFT: 50, LEFT_SIDE: 42, NOSE: 130, RIGHT_SIDE: 42 },
      type: 'AEROSPACE',
    },
    cargoCapacity: 36.5,
    chassis: 'Ares Assault Craft',
    clanEngine: false,
    cockpit: 'STANDARD',
    crew: 5,
    engine: { type: 'ICE' },
    equipment: [
      {
        id: 'clmediumpulselaser',
        location: 'NOSE',
        name: 'CLMediumPulseLaser',
      },
      {
        id: 'clmediumpulselaser',
        location: 'NOSE',
        name: 'CLMediumPulseLaser',
      },
      {
        id: 'clmediumpulselaser',
        location: 'LEFT_SIDE',
        name: 'CLMediumPulseLaser',
      },
      {
        id: 'clmediumpulselaser',
        location: 'RIGHT_SIDE',
        name: 'CLMediumPulseLaser',
      },
      { id: 'clmediumpulselaser', location: 'AFT', name: 'CLMediumPulseLaser' },
    ],
    era: 'SUCCESSION_WARS',
    escapePods: 0,
    fuel: 800,
    heatSinks: { count: 10, type: 'DOUBLE' },
    id: 'ares-assault-craft-mark-vii-c',
    lifeBoats: 0,
    model: 'Mark VII-C',
    motionType: 'AERODYNE',
    movement: { maxThrust: 6, safeThrust: 4 },
    passengers: 0,
    rulesLevel: 'STANDARD',
    source: 'TR:3057r',
    structuralIntegrity: 6,
    subType: 'SmallCraft',
    techBase: 'CLAN',
    tonnage: 150,
    transporters: [
      ...QUARTERS,
      'steeragequarters:25.0:0:-1::-1:0',
      'cargobay:36.5:1:5::-1:0',
    ],
    unitType: 'Small Craft',
    weightClass: 'SMALL_CRAFT',
    year: 2841,
  },
];

export const session = { id: 'ul-12b', createdAt: 1 };

export async function load(id: string): Promise<AerospaceDefinition> {
  const payload = fixtures.find((unit) => unit.id === id);
  const result = await loadUnitDefinition(
    { read: async () => payload ?? null },
    { source: 'canonical', id, family: 'aerospace' },
  );
  if (!result.success) throw new Error(result.error);
  if (!isDefinitionForFamily('aerospace', result.definition)) {
    throw new Error(`${id} is not an aerospace definition`);
  }
  return result.definition;
}

export async function mapped(id: string) {
  return mapAerospaceDefinitionToState(await load(id), session);
}
