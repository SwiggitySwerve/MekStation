/**
 * Server enrollment accepts every wizard stock card exactly as RosterStep
 * submits it (name, tonnage and unitRef from WIZARD_REPRESENTATIVE_UNITS).
 *
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { SoloEnrollment } from '@/types/campaign/SoloEnrollment';

import { buildSoloEnrollment } from '@/lib/campaign/authority/soloEnrollment';
import { CANONICAL_LIBRARY_SOURCE_VERSION } from '@/lib/kernelPlugin/mekstation/mekstationGamePlugin';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetPilotRepository } from '@/services/pilots/PilotRepository';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

import { WIZARD_REPRESENTATIVE_UNITS } from '../representativeUnits';

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'mekstation-wizard-stock-'));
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

function stockUnit(unitRef: string, id: string) {
  const unit = WIZARD_REPRESENTATIVE_UNITS.find((u) => u.unitRef === unitRef);
  if (!unit) throw new Error(`no wizard stock card for ${unitRef}`);
  // Mirrors RosterStep's onAddTemplateUnit(name, tonnage, unitRef, ...).
  return {
    id,
    name: unit.unitName,
    tonnage: unit.tonnage,
    unitRef: unit.unitRef,
    unitSource: 'canonical' as const,
    sourceVersion: CANONICAL_LIBRARY_SOURCE_VERSION,
  };
}

function enrollment(unitRefs: readonly string[]): SoloEnrollment {
  const selectedUnits = unitRefs.map((ref, i) => stockUnit(ref, `unit-${i}`));
  return {
    name: 'Wizard Stock',
    description: '',
    campaignType: CampaignType.MERCENARY,
    selectedPreset: CampaignPreset.STANDARD,
    selectedUnits,
    selectedPilots: [1, 2, 3, 4].map((n) => ({
      id: `pilot-${n}`,
      name: `MechWarrior ${n}`,
    })),
    pilotAssignments: Object.fromEntries(
      selectedUnits.slice(0, 4).map((unit, i) => [unit.id, `pilot-${i + 1}`]),
    ),
    selection: { baseId: 'mekstation', baseVersion: 1, overrides: {} },
  } as SoloEnrollment;
}

function enroll(input: SoloEnrollment) {
  const db = getSQLiteService().getDatabase();
  return db
    .transaction(() => buildSoloEnrollment('solo-wizard-stock', input))
    .immediate();
}

describe('wizard stock cards enroll against the canonical catalog', () => {
  it('accepts the reported Marauder, Hunchback and Locust roster', () => {
    const input = enrollment([
      'marauder-mad-3r',
      'hunchback-hbk-4g',
      'locust-lct-1v',
    ]);
    const roster = enroll(input).body.rosterProjection!;
    expect(roster.units).toMatchObject([
      { unitRef: 'marauder-mad-3r', tonnage: 75, pilotId: expect.any(String) },
      { unitRef: 'hunchback-hbk-4g', tonnage: 50, pilotId: expect.any(String) },
      { unitRef: 'locust-lct-1v', tonnage: 20, pilotId: expect.any(String) },
    ]);
  });

  it('accepts all four stock cards', () => {
    const refs = WIZARD_REPRESENTATIVE_UNITS.map((unit) => unit.unitRef);
    const roster = enroll(enrollment(refs)).body.rosterProjection!;
    expect(roster.units).toMatchObject(
      WIZARD_REPRESENTATIVE_UNITS.map(({ unitRef, tonnage }) => ({
        unitRef,
        tonnage,
      })),
    );
  });
});
