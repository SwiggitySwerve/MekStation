/**
 * Input to token tables for the MTF mapping helpers: MTF text in, the
 * canonical `ISerializedUnit` identifier out.
 */

import { normalizeLocation } from '../MTFLocations';
import {
  generateUnitId,
  mapArmorType,
  mapEngineType,
  mapEraFromYear,
  mapStructureType,
  mapTechBase,
} from '../MTFParser.mapping';

describe('MTFParser.mapping', () => {
  describe('mapEraFromYear()', () => {
    it.each([
      [1900, 'EARLY_SPACEFLIGHT'],
      [2004, 'EARLY_SPACEFLIGHT'],
      [2005, 'AGE_OF_WAR'],
      [2569, 'AGE_OF_WAR'],
      [2570, 'STAR_LEAGUE'],
      [2780, 'STAR_LEAGUE'],
      [2781, 'EARLY_SUCCESSION_WARS'],
      [2900, 'EARLY_SUCCESSION_WARS'],
      [2901, 'LATE_SUCCESSION_WARS'],
      [3019, 'LATE_SUCCESSION_WARS'],
      [3020, 'RENAISSANCE'],
      [3049, 'RENAISSANCE'],
      [3050, 'CLAN_INVASION'],
      [3060, 'CLAN_INVASION'],
      [3061, 'CIVIL_WAR'],
      [3067, 'CIVIL_WAR'],
      [3068, 'JIHAD'],
      [3080, 'JIHAD'],
      [3081, 'DARK_AGE'],
      [3150, 'DARK_AGE'],
      [3151, 'IL_CLAN'],
      [3200, 'IL_CLAN'],
    ])('year %i maps to era %s', (year, expected) => {
      expect(mapEraFromYear(year)).toBe(expected);
    });
  });

  describe('mapTechBase()', () => {
    it.each([
      ['Inner Sphere', 'INNER_SPHERE'],
      ['Clan', 'CLAN'],
      ['CLAN', 'CLAN'],
      ['clan', 'CLAN'],
      ['Mixed (IS Chassis)', 'MIXED'],
      ['Mixed (Clan Chassis)', 'MIXED'],
      ['Primitive', 'INNER_SPHERE'],
    ])('maps "%s" to %s', (source, expected) => {
      expect(mapTechBase(source)).toBe(expected);
    });
  });

  // A bare XL takes its side from the word Clan; XXL is a name of its own.
  describe('mapEngineType()', () => {
    it.each([
      ['300 XXL Fusion Engine', 'XXL'],
      ['XXL Engine (Clan)', 'XXL'],
      ['300 XL (Clan) Fusion Engine', 'CLAN_XL'],
      ['300 XL Fusion Engine', 'XL'],
      ['Light Fusion Engine', 'LIGHT'],
      ['Compact Fusion Engine', 'COMPACT'],
      ['I.C.E. Engine', 'ICE'],
      ['Fuel Cell Engine', 'FUEL_CELL'],
      ['Fuel-Cell Engine', 'FUEL_CELL'],
      ['Fission Engine', 'FISSION'],
      ['Fusion Engine', 'FUSION'],
      ['Standard', 'FUSION'],
    ])('maps "%s" to %s', (source, expected) => {
      expect(mapEngineType(source)).toBe(expected);
    });
  });

  // Order matters: Endo-Composite beats Endo and Composite.
  describe('mapStructureType()', () => {
    it.each([
      ['Endo-Composite', 'ENDO_COMPOSITE'],
      ['Clan Endo Steel', 'ENDO_STEEL_CLAN'],
      ['IS Endo Steel', 'ENDO_STEEL'],
      ['Reinforced', 'REINFORCED'],
      ['Composite', 'COMPOSITE'],
      ['Industrial', 'INDUSTRIAL'],
      ['IS Standard', 'STANDARD'],
      ['', 'STANDARD'],
    ])('maps "%s" to %s', (source, expected) => {
      expect(mapStructureType(source)).toBe(expected);
    });
  });

  describe('mapArmorType()', () => {
    it.each([
      ['Stealth', 'STEALTH'],
      ['Reactive', 'REACTIVE'],
      ['Reflective', 'REFLECTIVE'],
      ['Hardened', 'HARDENED'],
      ['Heavy Ferro-Fibrous', 'HEAVY_FERRO_FIBROUS'],
      ['Light Ferro-Fibrous', 'LIGHT_FERRO_FIBROUS'],
      ['Clan Ferro-Fibrous', 'FERRO_FIBROUS_CLAN'],
      ['Ferro-Fibrous', 'FERRO_FIBROUS'],
      ['Standard(Inner Sphere)', 'STANDARD'],
      ['', 'STANDARD'],
    ])('maps "%s" to %s', (source, expected) => {
      expect(mapArmorType(source)).toBe(expected);
    });
  });

  describe('normalizeLocation()', () => {
    it.each([
      ['Left Arm', 'LEFT_ARM'],
      ['Right Arm', 'RIGHT_ARM'],
      ['Left Torso', 'LEFT_TORSO'],
      ['Right Torso', 'RIGHT_TORSO'],
      ['Center Torso', 'CENTER_TORSO'],
      ['Head', 'HEAD'],
      ['Left Leg', 'LEFT_LEG'],
      ['Right Leg', 'RIGHT_LEG'],
      ['Front Left Leg', 'FRONT_LEFT_LEG'],
      ['Front Right Leg', 'FRONT_RIGHT_LEG'],
      ['Rear Left Leg', 'REAR_LEFT_LEG'],
      ['Rear Right Leg', 'REAR_RIGHT_LEG'],
    ])('"%s" maps to %s', (input, expected) => {
      expect(normalizeLocation(input)).toBe(expected);
    });

    it('falls back to upper-snake-case for unknown locations', () => {
      expect(normalizeLocation('Center Leg')).toBe('CENTER_LEG');
      expect(normalizeLocation('Some Other Slot')).toBe('SOME_OTHER_SLOT');
    });
  });

  describe('generateUnitId()', () => {
    it('joins chassis and model with hyphen and lowercases', () => {
      expect(generateUnitId('Atlas', 'AS7-D')).toBe('atlas-as7-d');
    });

    it('strips parentheses', () => {
      expect(generateUnitId('Marauder II', 'MAD-4A (Bounty Hunter)')).toBe(
        'marauder-ii-mad-4a-bounty-hunter',
      );
    });

    it('replaces slashes with hyphens', () => {
      expect(generateUnitId('Some Mech', 'X/Y')).toBe('some-mech-x-y');
    });

    it('replaces spaces with hyphens', () => {
      expect(generateUnitId('King Crab', 'KGC-000')).toBe('king-crab-kgc-000');
    });
  });
});
