/**
 * What units sent to a battle are worth: a saved design counts, and a unit
 * nobody can measure is never a silent nothing.
 */
import { rm } from 'node:fs/promises';
import path from 'node:path';

import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { makeTempFolder } from '@/test-utils/tempFolders';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { fieldedBattleValue } from '../ForceRepository.helpers.server';

const CAMPAIGN = 'campaign-1';
/** The Battle Value of an Atlas AS7-D. */
const ATLAS = 1897;

let folder: string;
let design: string;

/** The Atlas with fewer points on its left arm. */
const withLeftArm = (points: number) => ({
  ...atlas,
  variant: 'Workshop',
  armor: {
    ...atlas.armor,
    allocation: { ...atlas.armor.allocation, LEFT_ARM: points },
  },
});

function edit(points: number): void {
  const saved = getUnitRepository().update(design, {
    data: withLeftArm(points),
  });
  if (!saved.success) throw new Error('not saved');
}

beforeEach(() => {
  folder = makeTempFolder('fielded-battle-value-');
  resetSQLiteService();
  resetUnitRepository();
  resetVersionRepository();
  getSQLiteService({ path: path.join(folder, 'library.db') }).initialize();
  const saved = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'Workshop',
    data: { ...atlas, variant: 'Workshop' },
  });
  if (!saved.success || !saved.data) throw new Error('not saved');
  design = saved.data.id;
});

afterEach(async () => {
  resetVersionRepository();
  resetUnitRepository();
  resetSQLiteService();
  await rm(folder, { recursive: true, force: true });
});

it('counts a saved design that no campaign holds', () => {
  expect(fieldedBattleValue(CAMPAIGN, [{ unitRef: design }])).toBe(ATLAS);
  expect(
    fieldedBattleValue(CAMPAIGN, [
      { unitRef: design, rosterUnitId: 'unit-old' },
      { unitRef: 'atlas-as7-d' },
    ]),
  ).toBe(2 * ATLAS);
});

it('counts the version a unit goes to battle with, not the last one saved', () => {
  edit(0);
  const now = fieldedBattleValue(CAMPAIGN, [{ unitRef: design }]);
  expect(now).toBeLessThan(ATLAS);
  expect(
    fieldedBattleValue(CAMPAIGN, [{ unitRef: design, libraryVersion: 1 }]),
  ).toBe(ATLAS);
});

it('counts a campaign unit as the campaign holds it', () => {
  writeCampaignUnitConstruction(getSQLiteService().getDatabase(), {
    campaignId: CAMPAIGN,
    unitId: 'unit-1',
    unitRef: design,
    unitSource: 'custom',
    sourceVersion: 1,
    data: JSON.stringify({ ...withLeftArm(34), id: design }),
  });
  const launchedAs = readServerCustomCombatDefinition(design);
  getUnitRepository().delete(design);
  expect(
    fieldedBattleValue(CAMPAIGN, [
      { unitRef: design, rosterUnitId: 'unit-1', launchedAs },
    ]),
  ).toBe(ATLAS);
});

it('refuses a unit it cannot find or measure instead of counting nothing', () => {
  expect(() =>
    fieldedBattleValue(CAMPAIGN, [
      { unitRef: 'atlas-as7-d' },
      { unitRef: 'custom-gone' },
    ]),
  ).toThrow('custom-gone');
  expect(() =>
    fieldedBattleValue(CAMPAIGN, [{ unitRef: design, libraryVersion: 9 }]),
  ).toThrow(design);
});

it('refuses a saved design that is no longer the one that fought', () => {
  const launchedAs = readServerCustomCombatDefinition(design);
  const fought = [{ unitRef: design, launchedAs }];
  expect(fieldedBattleValue(CAMPAIGN, fought)).toBe(ATLAS);
  edit(0);
  expect(() => fieldedBattleValue(CAMPAIGN, fought)).toThrow(design);
});
