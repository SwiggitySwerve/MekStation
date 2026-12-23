import { BlkParserService } from '@/services/conversion/BlkParserService';

import { ProtoMechUnitHandler } from '../ProtoMechUnitHandler';

export const parser = new BlkParserService();
export const handler = new ProtoMechUnitHandler();
export const id = '8f145cc5-d4b3-493b-bfbb-ea8d8d10b3b6';
export function document(
  equipment: Record<string, string>,
  spelling = 'ProtoMek',
) {
  const text = Object.entries({
    UnitType: spelling,
    Name: 'Syntax probe',
    Model: 'A',
    year: '3060',
    type: 'Clan Level 3',
    tonnage: '5',
    motion_type: 'Biped',
    cruiseMP: '6',
    armor: '3\n7\n2\n4\n5\n0',
    ...equipment,
  })
    .map(([key, value]) => `<${key}>\n${value}\n</${key}>`)
    .join('\n');
  const parsed = parser.parse(text);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  return parsed.data.document;
}
export function load(equipment: Record<string, string>, spelling = 'ProtoMek') {
  const result = handler.parse(document(equipment, spelling));
  if (!result.success) throw new Error(result.error.errors.join('; '));
  return result.data.unit;
}
