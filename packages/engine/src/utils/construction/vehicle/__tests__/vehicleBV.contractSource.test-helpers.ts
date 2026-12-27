import type { UnitContract } from '@/types/contracts';

import type { IContractBVSource } from '../../contractBVUnitAdapter';

/** Narrows a vehicle contract to the facts the BV adapter requires. */
export function toVehicleSource(
  contract: ReturnType<typeof UnitContract.parse>,
): IContractBVSource {
  if (contract.tonnage === undefined || !contract.movement || !contract.armor) {
    throw new Error(`Missing construction facts for ${contract.id}`);
  }
  return {
    ...contract,
    tonnage: contract.tonnage,
    movement: contract.movement as IContractBVSource['movement'],
    armor: contract.armor,
  };
}
