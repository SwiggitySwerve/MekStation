import type { IMechRecordSheetData } from '@/types/printing';

import { buildSPASection } from '@/services/printing/recordsheet/spaSection';

/** A Weapon Specialist (PPC) entry and a 'Mech sheet with nothing mounted. */
export const specialist = buildSPASection([
  {
    abilityId: 'weapon_specialist',
    acquiredDate: '2026-01-01',
    designation: {
      kind: 'weapon_type',
      weaponTypeId: 'ppc',
      displayLabel: 'PPC',
    },
  },
]).entries;
export const emptyMechSheet: IMechRecordSheetData = {
  unitType: 'mech',
  mechType: 'biped',
  header: {
    unitName: 'Atlas AS7-D',
    chassis: 'Atlas',
    model: 'AS7-D',
    tonnage: 100,
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: '3025',
    battleValue: 1897,
    cost: 9626000,
  },
  movement: {
    walkMP: 3,
    runMP: 5,
    jumpMP: 0,
    hasMASC: false,
    hasTSM: false,
    hasSupercharger: false,
  },
  armor: { type: 'Standard', totalPoints: 0, locations: [] },
  structure: { type: 'Standard', totalPoints: 0, locations: [] },
  heatSinks: {
    type: 'Single',
    count: 20,
    capacity: 20,
    integrated: 10,
    external: 10,
  },
  equipment: [],
  criticals: [],
  specialAbilities: specialist,
};
