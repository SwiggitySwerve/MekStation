import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';
import { loadUnitDefinition } from '../loadUnitDefinition';

/** Historical converter output for the five sources (fluff removed). */
export const fixtures = {
  units: [
    {
      armor: {
        byArc: {
          AFT: 21,
          LEFT_WING: 28,
          NOSE: 30,
          RIGHT_WING: 28,
        },
        type: 'STANDARD',
      },
      bombCapacity: 0,
      chassis: 'Sabre',
      cockpit: 'STANDARD',
      engine: {
        type: 'XL',
      },
      equipment: [
        {
          id: 'clermediumlaserprototype',
          location: 'LEFT_WING',
          name: 'CLERMediumLaserPrototype',
        },
        {
          id: 'clermediumlaserprototype',
          location: 'LEFT_WING',
          name: 'CLERMediumLaserPrototype',
        },
        {
          id: 'clermediumlaserprototype',
          location: 'RIGHT_WING',
          name: 'CLERMediumLaserPrototype',
        },
        {
          id: 'clermediumlaserprototype',
          location: 'RIGHT_WING',
          name: 'CLERMediumLaserPrototype',
        },
      ],
      era: 'SUCCESSION_WARS',
      fuel: 400,
      hasBombBay: false,
      heatSinks: {
        count: 10,
        type: 'DOUBLE',
      },
      id: 'sabre-sb-27b-ec',
      model: 'SB-27b-EC',
      motionType: 'AERODYNE',
      movement: {
        maxThrust: 17,
        safeThrust: 11,
      },
      mulId: 7687,
      role: 'Interceptor',
      rulesLevel: 'STANDARD',
      source: 'TR:GC',
      structuralIntegrity: 11,
      subType: 'AerospaceFighter',
      techBase: 'INNER_SPHERE',
      tonnage: 25,
      unitType: 'Aerospace',
      weightClass: 'LIGHT',
      year: 2819,
    },
    {
      armor: {
        byArc: {
          AFT: 3,
          LEFT_WING: 3,
          NOSE: 7,
          RIGHT_WING: 3,
        },
        type: 'STANDARD',
      },
      bombCapacity: 0,
      chassis: 'Boeing Jump Bomber',
      cockpit: 'STANDARD',
      engine: {
        type: 'ICE',
      },
      equipment: [],
      era: 'SUCCESSION_WARS',
      fuel: 320,
      hasBombBay: false,
      heatSinks: {
        count: 10,
        type: 'SINGLE',
      },
      id: 'boeing-jump-bomber',
      model: '',
      motionType: 'AERODYNE',
      movement: {
        maxThrust: 14,
        safeThrust: 9,
      },
      mulId: 409,
      role: 'None',
      rulesLevel: 'INTRODUCTORY',
      source: 'TR:3039',
      structuralIntegrity: 9,
      subType: 'ConventionalFighter',
      techBase: 'INNER_SPHERE',
      tonnage: 20,
      unitType: 'Conventional Fighter',
      weightClass: 'LIGHT',
      year: 3037,
    },
    {
      armor: {
        barRating: 10,
        byArc: {
          AFT: 10,
          LEFT_WING: 15,
          NOSE: 15,
          RIGHT_WING: 15,
        },
        type: 'BAR',
      },
      bombCapacity: 0,
      chassis: 'Vendetta Medium Fighter',
      cockpit: 'STANDARD',
      engine: {
        type: 'FUSION',
      },
      equipment: [
        {
          id: 'large-laser',
          location: 'NOSE',
          name: 'Large Laser',
        },
        {
          id: 'small-laser',
          location: 'NOSE',
          name: 'Small Laser',
        },
        {
          id: 'medium-laser',
          location: 'LEFT_WING',
          name: 'Medium Laser',
        },
        {
          id: 'medium-laser',
          location: 'RIGHT_WING',
          name: 'Medium Laser',
        },
        {
          id: 'armored-chassis',
          location: 'FUSELAGE',
          name: 'Armored Chassis',
        },
        {
          id: 'advanced-fire-control',
          location: 'FUSELAGE',
          name: 'Advanced Fire Control',
        },
        {
          id: 'external-stores-hardpoint',
          location: 'FUSELAGE',
          name: 'External Stores Hardpoint',
        },
        {
          id: 'external-stores-hardpoint',
          location: 'FUSELAGE',
          name: 'External Stores Hardpoint',
        },
        {
          id: 'external-stores-hardpoint',
          location: 'FUSELAGE',
          name: 'External Stores Hardpoint',
        },
        {
          id: 'external-stores-hardpoint',
          location: 'FUSELAGE',
          name: 'External Stores Hardpoint',
        },
        {
          id: 'external-stores-hardpoint',
          location: 'FUSELAGE',
          name: 'External Stores Hardpoint',
        },
        {
          id: 'external-stores-hardpoint',
          location: 'FUSELAGE',
          name: 'External Stores Hardpoint',
        },
      ],
      era: 'AGE_OF_WAR',
      fuel: 250,
      hasBombBay: false,
      heatSinks: {
        count: 0,
        type: 'SINGLE',
      },
      id: 'vendetta-medium-fighter',
      model: '',
      motionType: 'AERODYNE',
      movement: {
        maxThrust: 8,
        safeThrust: 5,
      },
      mulId: 5625,
      quirks: [
        'cramped_cockpit',
        'difficult_eject',
        'atmo_flyer',
        'obsolete:2580',
        'weak_undercarriage',
        'variable_range_targeting',
      ],
      role: 'Attack Fighter',
      rulesLevel: 'EXPERIMENTAL',
      source: 'XTR:Primitives III',
      structuralIntegrity: 5,
      subType: 'FixedWingSupport',
      techBase: 'INNER_SPHERE',
      tonnage: 60,
      transporters: ['standardseats:3.0:0:-1::-1:0'],
      unitType: 'Conventional Fighter',
      weightClass: 'HEAVY',
      year: 2328,
    },
    {
      armor: {
        byArc: {
          AFT: 85,
          LEFT_WING: 86,
          NOSE: 119,
          RIGHT_WING: 86,
        },
        type: 'STANDARD',
      },
      bombCapacity: 0,
      chassis: 'Lucifer III',
      cockpit: 'STANDARD',
      engine: {
        type: 'XL',
      },
      equipment: [
        {
          id: 'bombast-laser',
          location: 'NOSE',
          name: 'Bombast Laser',
        },
        {
          id: 'extended-lrm-10',
          location: 'LEFT_WING',
          name: 'Extended LRM 10',
        },
        {
          id: 'extended-lrm-10',
          location: 'RIGHT_WING',
          name: 'Extended LRM 10',
        },
        {
          id: 'ismediumxpulselaser',
          location: 'AFT',
          name: 'ISMediumXPulseLaser',
        },
        {
          id: 'is-ammo-extended-lrm-10',
          location: 'FUSELAGE',
          name: 'IS Ammo Extended LRM-10',
        },
        {
          id: 'is-ammo-extended-lrm-10',
          location: 'FUSELAGE',
          name: 'IS Ammo Extended LRM-10',
        },
        {
          id: 'is-ammo-extended-lrm-10',
          location: 'FUSELAGE',
          name: 'IS Ammo Extended LRM-10',
        },
        {
          id: 'is-ammo-extended-lrm-10',
          location: 'FUSELAGE',
          name: 'IS Ammo Extended LRM-10',
        },
      ],
      era: 'DARK_AGE',
      fuel: 400,
      hasBombBay: true,
      heatSinks: {
        count: 13,
        type: 'DOUBLE',
      },
      id: 'lucifer-iii-lcr-3',
      model: 'LCR-3',
      motionType: 'AERODYNE',
      movement: {
        maxThrust: 8,
        safeThrust: 5,
      },
      mulId: 4541,
      quirks: ['difficult_eject', 'easy_pilot'],
      role: 'Attack Fighter',
      rulesLevel: 'EXPERIMENTAL',
      source: 'TR:Proto',
      structuralIntegrity: 6,
      subType: 'AerospaceFighter',
      techBase: 'INNER_SPHERE',
      tonnage: 65,
      unitType: 'Aerospace',
      weightClass: 'HEAVY',
      year: 3086,
    },
    {
      armor: {
        byArc: {
          AFT: 5,
          LEFT_WING: 8,
          NOSE: 11,
          RIGHT_WING: 8,
        },
        type: 'STANDARD',
      },
      bombCapacity: 0,
      chassis: 'Thrush',
      cockpit: 'STANDARD',
      engine: {
        type: 'XL',
      },
      equipment: [
        {
          id: 'isermediumlaser',
          location: 'NOSE',
          name: 'ISERMediumLaser',
        },
      ],
      era: 'CLAN_INVASION',
      fuel: 480,
      hasBombBay: false,
      heatSinks: {
        count: 10,
        type: 'SINGLE',
      },
      id: 'thrush-maximilianc-1247',
      model: "(Maximilian)'C-1247'",
      motionType: 'AERODYNE',
      movement: {
        maxThrust: 23,
        safeThrust: 15,
      },
      mulId: 3200,
      role: 'Interceptor',
      rulesLevel: 'STANDARD',
      structuralIntegrity: 15,
      subType: 'AerospaceFighter',
      techBase: 'INNER_SPHERE',
      tonnage: 25,
      transporters: ['cargobay:1.0:0:1::-1:0'],
      unitType: 'Aerospace',
      weightClass: 'LIGHT',
      year: 3067,
    },
  ],
};

export const session = { id: 'ul-12a', createdAt: 1 };

/** `load` and `mapped` over one set of stored definitions and one session. */
export function definitionLoaders(
  payloads: readonly { readonly id: string }[],
  loadSession: typeof session,
) {
  async function load(id: string): Promise<AerospaceDefinition> {
    const payload = payloads.find((unit) => unit.id === id);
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
  async function mapped(id: string) {
    return mapAerospaceDefinitionToState(await load(id), loadSession);
  }
  return { load, mapped };
}

export const { load, mapped } = definitionLoaders(fixtures.units, session);
