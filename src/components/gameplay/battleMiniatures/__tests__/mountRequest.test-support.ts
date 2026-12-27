import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import type { IBodyRequest } from '../requests';

/** The board's request for a stock 'Mech, with its adapted weapons. */
export function stockRequest(
  service: ReturnType<typeof getNodeCanonicalUnitService>,
  reference: string,
  appearance?: string,
) {
  const options = { family: 'battlemechs' as const, strict: true };
  const stock = service.getByIdSync(reference, options)!;
  return {
    reference,
    appearance,
    tonnage: stock.tonnage,
    weapons: adaptUnitFromData(stock, options).weapons,
  } satisfies IBodyRequest;
}
