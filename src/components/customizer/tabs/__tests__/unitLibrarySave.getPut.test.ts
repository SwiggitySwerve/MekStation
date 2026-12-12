/**
 * Row 2.2.35 (W2.2-savedocumentlosses): a catalog BattleMech saved without an
 * edit keeps its stored era, rules level, armor type and Patchwork armor types
 * (the GetPut lens law), through the save dialog's own writer.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { findEra } from '@/services/units/EnumParserRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { getUnitLibraryFingerprint } from '@/stores/unit/unitEditSnapshot';
import {
  clearAllStores,
  createUnitFromFullState,
} from '@/stores/unitStoreRegistry';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { Era } from '@/types/temporal/Era';

import { serializeCustomLibraryState } from '../unitLibrarySave';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => clearAllStores());

const ATLAS = '3-succession-wars/advanced/Atlas AS7-K';
const AKUMA = '5-civil-war/standard/Akuma AKU-2XC';
const COPPER = '2-star-league/advanced/Copper CPK-19 SecurityMech';
const ZEUS = '4-clan-invasion/standard/Zeus-X ZEU-X';
// The last SUCCESSION_WARS year in Early Succession Wars, and the first in Late.
const ZEUS_6S = '3-succession-wars/standard/Zeus ZEU-6S';
const ORION = '3-succession-wars/standard/Orion ON1-VA';

function catalog(file: string): IRawSerializedUnit {
  return JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
      'utf8',
    ),
  );
}

function open(source: IRawSerializedUnit) {
  return createUnitFromFullState(
    new UnitLoaderService().mapToUnitState(parseUnit(source), true),
  );
}

type Saved = {
  era: string;
  rulesLevel: string;
  armor: { type: string; typeByLocation?: Record<string, number> };
};

function save(store: ReturnType<typeof open>): Saved {
  return JSON.parse(
    JSON.stringify(serializeCustomLibraryState(store.getState())),
  );
}

/** put(get(d1), d1): reopen a saved document and save it again unedited. */
function resave(saved: Saved): Saved {
  return save(open(saved as unknown as IRawSerializedUnit));
}

describe('an unedited save keeps the stored document', () => {
  it.each([
    // SUCCESSION_WARS is not an Era key: its year picks Early (to 2900) or
    // Late. Year 3049 alone is the Renaissance.
    [ATLAS, 'atlas-as7-k', 'SUCCESSION_WARS', Era.LATE_SUCCESSION_WARS],
    [ZEUS_6S, 'zeus-zeu-6s', 'SUCCESSION_WARS', Era.EARLY_SUCCESSION_WARS],
    [ORION, 'orion-on1-va', 'SUCCESSION_WARS', Era.LATE_SUCCESSION_WARS],
    // CIVIL_WAR is the catalog's era; year 3077 alone is the Jihad.
    [AKUMA, 'akuma-aku-2xc', 'CIVIL_WAR', Era.CIVIL_WAR],
  ])('keeps the stored era of %s', (file, id, stored, era) => {
    const source = catalog(file);
    expect([source.id, source.era]).toEqual([id, stored]);
    expect(findEra(stored, source.year)).toBe(era);
    const saved = save(open(source));
    expect(saved.era).toBe(era);
    expect(resave(saved).era).toBe(era);
  });

  it('reads only SUCCESSION_WARS by year', () => {
    expect(findEra('SUCCESSION_WARS', 2900)).toBe(Era.EARLY_SUCCESSION_WARS);
    expect(findEra('SUCCESSION_WARS', 2901)).toBe(Era.LATE_SUCCESSION_WARS);
    expect(findEra('SUCCESSION_WARS')).toBe(Era.LATE_SUCCESSION_WARS);
    expect(findEra('STAR_LEAGUE', 2850)).toBe(Era.STAR_LEAGUE);
    expect(findEra(Era.LATE_SUCCESSION_WARS, 2850)).toBe(
      Era.LATE_SUCCESSION_WARS,
    );
  });

  it('keeps the UNOFFICIAL rules level the editor shows as Standard', () => {
    const source = catalog(AKUMA);
    expect(source.rulesLevel).toBe('UNOFFICIAL');
    const store = open(source);
    expect(store.getState().rulesLevel).toBe(RulesLevel.STANDARD);
    const saved = save(store);
    expect(saved.rulesLevel).toBe('UNOFFICIAL');
    expect(resave(saved).rulesLevel).toBe('UNOFFICIAL');
  });

  it('keeps a native-only armor type the editor shows as Standard', () => {
    const source = catalog(COPPER);
    expect(source.armor?.type).toBe('HEAVY_INDUSTRIAL');
    const store = open(source);
    expect(store.getState().armorType).toBe(ArmorTypeEnum.STANDARD);
    const saved = save(store);
    expect(saved.armor.type).toBe('HEAVY_INDUSTRIAL');
    expect(resave(saved).armor.type).toBe('HEAVY_INDUSTRIAL');
  });

  it('keeps Patchwork and its per-location armor types', () => {
    const source = catalog(ZEUS);
    expect(source.armor?.type).toBe('PATCHWORK');
    expect(Object.keys(source.armor?.typeByLocation ?? {})).toHaveLength(8);
    const saved = save(open(source));
    expect(saved.armor.type).toBe('PATCHWORK');
    expect(saved.armor.typeByLocation).toEqual(source.armor?.typeByLocation);
    expect(resave(saved).armor).toMatchObject({
      type: 'PATCHWORK',
      typeByLocation: source.armor?.typeByLocation,
    });
  });

  it('fingerprints the library copy with the same era the save writes', () => {
    const store = open(catalog(AKUMA));
    expect(JSON.parse(getUnitLibraryFingerprint(store.getState())).era).toBe(
      Era.CIVIL_WAR,
    );
  });
});

describe('an edit writes the edited value', () => {
  it('recomputes the era from an edited year, and keeps it when the year returns', () => {
    const store = open(catalog(ATLAS));
    store.getState().setYear(3060);
    expect(save(store).era).toBe(Era.CLAN_INVASION);
    expect(JSON.parse(getUnitLibraryFingerprint(store.getState())).era).toBe(
      Era.CLAN_INVASION,
    );
    store.getState().setYear(3049);
    expect(save(store).era).toBe(Era.LATE_SUCCESSION_WARS);
  });

  it('keeps an Early Succession Wars era only while the year is unedited', () => {
    const store = open(catalog(ZEUS_6S));
    store.getState().setYear(2950);
    expect(save(store).era).toBe(Era.LATE_SUCCESSION_WARS);
    store.getState().setYear(2898);
    expect(save(store).era).toBe(Era.EARLY_SUCCESSION_WARS);
  });

  it('writes an edited rules level', () => {
    const store = open(catalog(AKUMA));
    store.getState().setRulesLevel(RulesLevel.ADVANCED);
    expect(save(store).rulesLevel).toBe('ADVANCED');
  });

  it('writes an edited armor type without the source Patchwork locations', () => {
    const store = open(catalog(ZEUS));
    store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    const saved = save(store);
    expect(saved.armor.type).toBe('FERRO_FIBROUS');
    expect(saved.armor).not.toHaveProperty('typeByLocation');
  });
});

describe('the saved detail page agrees with the compendium page', () => {
  // compendium/units/[id].tsx renders the catalog's era, rulesLevel and armor;
  // pages/units/[id].tsx renders the era column UnitRepository copies from the
  // saved document (UnitRepository.ts create), and its parsed data.
  it.each([
    ['era', AKUMA],
    ['era', ZEUS_6S],
    ['era', ORION],
    ['rulesLevel', AKUMA],
    ['armor.type', COPPER],
    ['armor.typeByLocation', ZEUS],
  ])('%s of a saved catalog unit', (field, file) => {
    const source = catalog(file);
    const saved = save(open(source));
    const read = (unit: object) =>
      field
        .split('.')
        .reduce<unknown>(
          (value, key) => (value as Record<string, unknown>)?.[key],
          unit,
        );
    if (field === 'era')
      expect(findEra(read(saved) as string, source.year)).toBe(
        findEra(read(source) as string, source.year),
      );
    else expect(read(saved)).toEqual(read(source));
  });
});
