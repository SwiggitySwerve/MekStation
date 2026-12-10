/**
 * The BattleMech record-sheet preview and printed sheet carry no C-bill figure,
 * and CalculationService exposes no unported calculateCost method.
 *
 * The retired mech cost formula did not match MegaMek (Atlas AS7-D 2.55M vs
 * 9.63M: no equipment cost, flat 1.25 multiplier, simplified engine/gyro terms),
 * so the sheet must carry no cost (absent = not calculated) until the MegaMek
 * cost calculators are ported.
 *
 * @spec openspec/specs/record-sheet-export/spec.md
 * @spec openspec/specs/construction-services/spec.md
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getCalculationService } from '@/services/construction/CalculationService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getRecordSheetService } from '@/services/printing/RecordSheetService';
import { UnitLoaderService } from '@/services/units/unitLoaderService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';

import {
  buildBattleMechPreviewProjection,
  type PreviewUnitState,
} from '../recordSheetPreview.logic';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

jest.mock('jspdf', () => ({ jsPDF: jest.fn() }));

// What the retired unported formula returned for the Atlas AS7-D (~4x below MegaMek's 9.63M).
const RETIRED_ATLAS_COST = 2_545_000;

const loadAtlas = (): PreviewUnitState =>
  new UnitLoaderService().mapToUnitState(
    parseUnit(
      JSON.parse(
        readFileSync(
          join(
            process.cwd(),
            'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
          ),
          'utf8',
        ),
      ),
    ),
    true,
  ) as unknown as PreviewUnitState;

describe('BattleMech record-sheet preview: unit C-Bill cost is retired', () => {
  beforeAll(async () => {
    await getEquipmentLookupService().initialize();
    await getEquipmentRegistry().initialize();
  });

  it('does not expose calculateCost on CalculationService', () => {
    expect('calculateCost' in getCalculationService()).toBe(false);
  });

  it('projects no cost into the preview or its unit config', () => {
    const projection = buildBattleMechPreviewProjection(loadAtlas());
    expect(projection).not.toHaveProperty('cost');
    expect(projection.unitConfig.cost).toBeUndefined();
    expect(JSON.stringify(projection.unitConfig)).not.toContain(
      String(RETIRED_ATLAS_COST),
    );
    // Sanity: the rest of the projection is intact (BV is still computed).
    expect(projection.battleValue).toBeGreaterThan(0);
    expect(projection.unitConfig.battleValue).toBe(projection.battleValue);
  });

  it('prints no cost: sheet data omits header.cost instead of coercing to 0', () => {
    const { unitConfig } = buildBattleMechPreviewProjection(loadAtlas());
    const data = getRecordSheetService().extractData(unitConfig);
    expect(data.header).not.toHaveProperty('cost');
    expect(data.header.cost).toBeUndefined();
    expect(JSON.stringify(data)).not.toContain(String(RETIRED_ATLAS_COST));
    expect(data.header.battleValue).toBe(unitConfig.battleValue);
  });
});
