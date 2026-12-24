/**
 * Saved design eligibility reads the real combat and Solo enrollment owners,
 * so each verdict is cross-checked here against the combat catalog and an
 * actual Solo enrollment of the same design.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SoloEnrollment } from '@/types/campaign/SoloEnrollment';

import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository } from '@/services/pilots/PilotRepository';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { listServerCustomCombatRefs } from '@/services/units/serverCustomCombatDefinition';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { Era } from '@/types/temporal/Era';
import {
  SavedDesignEligibilityReason,
  savedDesignEligibilitySchema,
} from '@/types/unit/SavedDesignEligibility';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { readSavedDesignEligibility } from '../savedDesignEligibility';

let directory: string;
const database = () => getSQLiteService().getDatabase();

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'mekstation-eligibility-'));
  resetSQLiteService();
  resetPilotRepository();
  resetUnitRepository();
  resetVersionRepository();
  getSQLiteService({ path: join(directory, 'source.db') }).initialize();
});
afterEach(() => {
  resetSQLiteService();
  rmSync(directory, { recursive: true, force: true });
});

function save(
  data: Record<string, unknown>,
  chassis = 'Atlas',
  variant = 'AS7-ELIG',
): string {
  const created = getUnitRepository().create({ chassis, variant, data });
  if (!created.success || !created.data)
    throw new Error(JSON.stringify(created));
  return created.data.id;
}

function savedVehicle(reference = 'vehicles:schrek-ppc-carrier'): string {
  const unit = getNodeCanonicalUnitService().getByIdSync(reference);
  if (!unit) throw new Error('Missing vehicle fixture');
  const data = serializeCustomVehicleState(mapToVehicleState(unit), {
    id: 'custom-vehicle',
    chassis: 'Saved Schrek',
    variant: 'ELIG',
    era: Era.DARK_AGE,
  });
  return save(
    data as unknown as Record<string, unknown>,
    'Saved Schrek',
    'ELIG',
  );
}

/** Enroll the design exactly as the Solo wizard would. */
function enrollsInSolo(designId: string): boolean {
  const record = getUnitRepository().getById(designId)!;
  const input: SoloEnrollment = {
    name: 'Eligibility Check',
    description: '',
    campaignType: CampaignType.HOUSE_COMMAND,
    selectedPreset: CampaignPreset.STANDARD,
    selectedUnits: [
      {
        id: 'unit-a',
        unitRef: record.id,
        unitSource: 'custom',
        sourceVersion: record.currentVersion,
        name: `${record.chassis} ${record.variant}`,
        tonnage: record.tonnage,
      },
    ],
    selectedPilots: [{ id: 'pilot-a', name: 'Pilot A' }],
    pilotAssignments: { 'unit-a': 'pilot-a' },
    selection: { baseId: 'mekstation', baseVersion: 1, overrides: {} },
  };
  try {
    database()
      .transaction(() => buildSoloEnrollment('solo-eligibility-1', input))
      .immediate();
    return true;
  } catch {
    return false;
  }
}

function expectAgreesWithOwners(designId: string): void {
  const result = readSavedDesignEligibility(designId)!;
  expect(result.combat.eligible).toBe(
    listServerCustomCombatRefs().some(
      (ref) => ref === designId || ref.endsWith(`:${designId}`),
    ),
  );
  expect(result.solo.eligible).toBe(enrollsInSolo(designId));
}

describe('readSavedDesignEligibility', () => {
  it('reports a supported biped BattleMech as eligible for combat and Solo', () => {
    const id = save({ ...atlas, id: 'forged-inner-id' });
    const result = readSavedDesignEligibility(id);
    expect(result).toEqual({
      designId: id,
      name: 'Atlas AS7-ELIG',
      unitType: 'BattleMech',
      currentVersion: 1,
      combat: { eligible: true, message: expect.any(String) },
      solo: { eligible: true, message: expect.stringContaining('version 1') },
    });
    // The response is client-safe: no construction or record payload.
    expect(savedDesignEligibilitySchema.strict().parse(result)).toEqual(result);
    expect(JSON.stringify(result)).not.toContain('allocation');
    expectAgreesWithOwners(id);
  });

  it('names the configuration combat refuses and keeps Solo closed', () => {
    const id = save({ ...atlas, configuration: 'Quad' });
    const result = readSavedDesignEligibility(id)!;
    expect(result.combat).toEqual({
      eligible: false,
      reason: SavedDesignEligibilityReason.UNSUPPORTED_CONFIGURATION,
      message: expect.stringContaining('Quad'),
      nextStep: expect.stringContaining('Biped'),
    });
    expect(result.solo).toMatchObject({
      eligible: false,
      reason: SavedDesignEligibilityReason.NOT_COMBAT_ELIGIBLE,
    });
    expectAgreesWithOwners(id);
  });

  it('names a unit type combat does not support', () => {
    const id = save({ ...atlas, unitType: 'ProtoMech' });
    const result = readSavedDesignEligibility(id)!;
    expect(result.combat).toEqual({
      eligible: false,
      reason: SavedDesignEligibilityReason.UNSUPPORTED_UNIT_TYPE,
      message: expect.stringContaining('ProtoMech'),
      nextStep: expect.any(String),
    });
    expect(result.solo).toMatchObject({
      eligible: false,
      reason: SavedDesignEligibilityReason.NOT_COMBAT_ELIGIBLE,
    });
    expectAgreesWithOwners(id);
  });

  it('sends a supported type whose construction fails back to the customizer', () => {
    const { armor: _armor, ...withoutArmor } = atlas;
    const id = save(withoutArmor);
    const result = readSavedDesignEligibility(id)!;
    expect(result.combat).toEqual({
      eligible: false,
      reason: SavedDesignEligibilityReason.INVALID_CONSTRUCTION,
      message: expect.any(String),
      nextStep: expect.stringContaining('customizer'),
    });
    expectAgreesWithOwners(id);
  });

  it('lets a saved vehicle fight but explains Solo enrollment refuses it', () => {
    const id = savedVehicle();
    const result = readSavedDesignEligibility(id)!;
    expect(result.combat).toMatchObject({ eligible: true });
    // Solo still requires saved BattleMechs.
    expect(result.solo.eligible || result.solo.nextStep).not.toMatch(
      /Quick Game/i,
    );
    expect(result.solo).toEqual({
      eligible: false,
      reason: SavedDesignEligibilityReason.FAMILY_NOT_ENROLLABLE,
      message: expect.any(String),
      nextStep: expect.any(String),
    });
    expectAgreesWithOwners(id);
  });

  it('refuses a vehicle with six armor sides, which no battle can use', () => {
    const id = savedVehicle('vehicles:soarece-superheavy-mbt');
    const result = readSavedDesignEligibility(id)!;
    expect(result.combat).toEqual({
      eligible: false,
      reason: SavedDesignEligibilityReason.SIX_ARMOR_SIDES,
      message: expect.stringContaining('six armor sides'),
      nextStep: expect.any(String),
    });
    expect(listServerCustomCombatRefs()).toEqual([]);
    expectAgreesWithOwners(id);
  });

  it('reports the newest saved version', () => {
    const id = save({ ...atlas });
    getUnitRepository().update(id, { data: { ...atlas, variant: 'X' } });
    expect(readSavedDesignEligibility(id)).toMatchObject({
      currentVersion: 2,
      solo: { eligible: true, message: expect.stringContaining('version 2') },
    });
  });

  it.each([
    ['an unknown saved id', 'custom-missing'],
    ['a catalog id', 'atlas-as7-d'],
    ['a family-qualified ref', 'vehicles:custom-missing'],
    ['a malformed ref', 'nope:custom-x'],
  ])('returns null for %s', (_label, id) => {
    expect(readSavedDesignEligibility(id)).toBeNull();
  });
});
