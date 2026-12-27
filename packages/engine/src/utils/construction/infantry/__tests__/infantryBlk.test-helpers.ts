/**
 * BLK text to loaded infantry unit and BV breakdown, shared by the BV suites.
 */

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { InfantryUnitHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';

export const parser = new BlkParserService();
export const handler = new InfantryUnitHandler();

export function load(text: string) {
  const parsed = parser.parse(text);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  const loaded = handler.parse(parsed.data.document);
  if (!loaded.success) throw new Error(JSON.stringify(loaded.error));
  return loaded.data.unit;
}

/** At the default 4/5 skills the handler must report the same final BV. */
export function calculate(text: string, gunnery?: number, piloting?: number) {
  const unit = load(text);
  const result = calculateBattleValueForUnit(unit, { gunnery, piloting });
  if (result?.kind !== 'infantry') throw new Error('Missing infantry dispatch');
  if ((gunnery ?? 4) === 4 && (piloting ?? 5) === 5)
    expect(handler.calculateBV(unit)).toBe(result.breakdown.final);
  return result.breakdown;
}
