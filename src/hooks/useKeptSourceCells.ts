import { useMemo } from 'react';

import { keptSourceCells } from '@/services/construction/editableMechProjection';
import { useUnitStore } from '@/stores/useUnitStore';

/** The open unit's source cells that a save writes back and nothing may take. */
export function useKeptSourceCells(): ReturnType<typeof keptSourceCells> {
  const bvContext = useUnitStore((state) => state.bvContext);
  const armorType = useUnitStore((state) => state.armorType);
  const internalStructureType = useUnitStore(
    (state) => state.internalStructureType,
  );
  const frankenStructure = useUnitStore((state) => state.frankenStructure);
  return useMemo(
    () =>
      keptSourceCells({
        bvContext,
        armorType,
        internalStructureType,
        frankenStructure,
      }),
    [bvContext, armorType, internalStructureType, frankenStructure],
  );
}
