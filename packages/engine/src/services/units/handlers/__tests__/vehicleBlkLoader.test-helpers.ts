import { BlkParserService } from '@/services/conversion/BlkParserService';

import type { VehicleUnitHandler } from '../VehicleUnitHandler';

export function parseBlk(content: string) {
  const parsed = new BlkParserService().parse(content);
  if (!parsed.success) throw Error(JSON.stringify(parsed.error));
  return parsed.data.document;
}

export function vehicleLoader(handler: VehicleUnitHandler) {
  return (content: string) => {
    const document = parseBlk(content);
    const result = handler.parse(document);
    if (!result.success) throw Error(JSON.stringify(result.error));
    return { document, unit: result.data.unit };
  };
}
