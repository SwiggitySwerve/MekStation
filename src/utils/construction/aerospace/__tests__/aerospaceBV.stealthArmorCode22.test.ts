import { decodeBlkArmorType } from '@/services/conversion/BlkArmorCodes';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { initializeUnitTypeHandlers } from '@/services/units/handlers/initializeHandlers';
import { getUnitTypeRegistry } from '@/services/units/UnitTypeRegistry';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';

import { resolveAerospaceArmorTypeKey } from '../aerospaceBVUnitAdapter';
import sources from './fixtures/stealthArmorCode22Sources.json';

/**
 * Every fighters/ and convfighter/ BLK in mm-data 50f7efef whose numeric
 * armor_type is 22 (EquipmentType.T_ARMOR_STEALTH_VEHICLE). Pinned BV from the
 * MegaMek 48fcb2f64 P1 reference; prose tags are omitted from the source text.
 *
 * @spec openspec/changes/establish-all-unit-data-parity/specs/battle-value-system/spec.md
 */
beforeAll(() => initializeUnitTypeHandlers());

it('covers all twelve code-22 aircraft', () => {
  expect(sources).toHaveLength(12);
});

it.each(sources)(
  '$path: raw BLK dispatch reaches pinned Java BV $java',
  (row) => {
    const parsed = new BlkParserService().parse(row.text);
    if (!parsed.success) throw new Error('Expected native BLK: ' + row.path);
    const handler = getUnitTypeRegistry().getHandlerForDocument(
      parsed.data.document,
    );
    const loaded = handler?.parse(parsed.data.document);
    if (!loaded?.success) throw new Error('Expected native unit: ' + row.path);
    const unit = loaded.data.unit;
    expect((unit as { readonly armorType?: number }).armorType).toBe(22);
    const result = calculateBattleValueForUnit(unit);
    if (result?.kind !== 'aerospace') throw new Error('Expected family BV');
    expect(result.breakdown.final).toBe(row.java);
  },
);

it('names code 22 as the stealth armor the BLK code table decodes', () => {
  // AeroBVCalculator.java:126-129 and Entity.java:16132-16136 (48fcb2f64).
  expect(resolveAerospaceArmorTypeKey(22)).toBe('stealth');
  expect(resolveAerospaceArmorTypeKey(22)).toBe(
    decodeBlkArmorType(22, false)?.toLowerCase(),
  );
});
